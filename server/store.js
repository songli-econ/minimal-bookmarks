import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Firestore, Timestamp } from '@google-cloud/firestore';
import { ValidationError, buildFaviconUrl, extractDomain, sanitizeBookmarkInput } from './validation.js';

function toIsoString(val) {
  if (!val) return new Date().toISOString();
  if (typeof val === 'string') return val;
  if (typeof val.toDate === 'function') return val.toDate().toISOString();
  if (val instanceof Date) return val.toISOString();
  return new Date().toISOString();
}

function serializeBookmark(id, data) {
  const url = data.url || '';
  return {
    id,
    url,
    title: data.title || extractDomain(url) || url,
    note: data.note || '',
    tags: Array.isArray(data.tags) ? data.tags : [],
    domain: data.domain || extractDomain(url),
    favicon: data.favicon || buildFaviconUrl(url),
    pinned: Boolean(data.pinned),
    archived: Boolean(data.archived),
    createdAt: toIsoString(data.createdAt),
    updatedAt: toIsoString(data.updatedAt),
  };
}

function applyQuery(items, { status = 'active', tag = '', q = '', sort = 'newest' } = {}) {
  const normalizedTag = typeof tag === 'string' ? tag.trim().toLowerCase() : '';
  const query = typeof q === 'string' ? q.trim().toLowerCase() : '';

  const filtered = items.filter((item) => {
    if (status === 'active' && item.archived) return false;
    if (status === 'pinned' && (!item.pinned || item.archived)) return false;
    if (status === 'archived' && !item.archived) return false;

    if (normalizedTag && !item.tags.includes(normalizedTag)) {
      return false;
    }

    if (query) {
      const haystack = `${item.title} ${item.url} ${item.domain} ${item.note} ${item.tags.join(' ')}`.toLowerCase();
      if (!haystack.includes(query)) return false;
    }

    return true;
  });

  filtered.sort((a, b) => {
    // Always keep pinned items at top in active/all views
    if (status !== 'archived' && a.pinned !== b.pinned) {
      return a.pinned ? -1 : 1;
    }
    if (sort === 'updated') {
      return b.updatedAt.localeCompare(a.updatedAt);
    }
    if (sort === 'domain') {
      return a.domain.localeCompare(b.domain) || a.title.localeCompare(b.title);
    }
    if (sort === 'title') {
      return a.title.localeCompare(b.title);
    }
    return b.createdAt.localeCompare(a.createdAt);
  });

  return filtered;
}

function computeStats(items) {
  const tagCounts = new Map();
  let active = 0;
  let pinned = 0;
  let archived = 0;

  for (const item of items) {
    if (item.archived) {
      archived += 1;
    } else {
      active += 1;
      if (item.pinned) pinned += 1;
      for (const t of item.tags) {
        tagCounts.set(t, (tagCounts.get(t) || 0) + 1);
      }
    }
  }

  const tags = Array.from(tagCounts.entries())
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));

  return {
    total: items.length,
    active,
    pinned,
    archived,
    tags,
  };
}

export class FirestoreBookmarkStore {
  constructor({ projectId, databaseId = '(default)' } = {}) {
    const options = {
      databaseId,
      ignoreUndefinedProperties: true,
    };
    if (projectId) {
      options.projectId = projectId;
    }
    this.db = new Firestore(options);
  }

  collection(uid) {
    return this.db.collection('users').doc(uid).collection('bookmarks');
  }

  async _fetchAll(uid) {
    const snapshot = await this.collection(uid).get();
    return snapshot.docs.map((doc) => serializeBookmark(doc.id, doc.data()));
  }

  async list(uid, filters = {}) {
    const all = await this._fetchAll(uid);
    return {
      bookmarks: applyQuery(all, filters),
      stats: computeStats(all),
    };
  }

  async create(uid, input) {
    const clean = sanitizeBookmarkInput(input, { partial: false });
    const now = Timestamp.now();
    const docData = {
      ...clean,
      createdAt: now,
      updatedAt: now,
    };
    const docRef = await this.collection(uid).add(docData);
    return serializeBookmark(docRef.id, docData);
  }

  async update(uid, id, patch) {
    const cleanPatch = sanitizeBookmarkInput(patch, { partial: true });
    if (Object.keys(cleanPatch).length === 0) {
      throw new ValidationError('没有需要更新的字段');
    }
    const docRef = this.collection(uid).doc(id);
    const snap = await docRef.get();
    if (!snap.exists) {
      throw new ValidationError('书签不存在', 404);
    }

    const updatedData = {
      ...snap.data(),
      ...cleanPatch,
      updatedAt: Timestamp.now(),
    };
    await docRef.set(updatedData, { merge: true });
    return serializeBookmark(id, updatedData);
  }

  async remove(uid, id) {
    const docRef = this.collection(uid).doc(id);
    const snap = await docRef.get();
    if (!snap.exists) {
      throw new ValidationError('书签不存在', 404);
    }
    await docRef.delete();
    return { deleted: true, id };
  }

  async importMany(uid, rawItems) {
    if (!Array.isArray(rawItems) || rawItems.length === 0) {
      throw new ValidationError('导入列表为空');
    }
    const existing = await this._fetchAll(uid);
    const existingUrls = new Set(existing.map((b) => b.url));

    const toInsert = [];
    let skipped = 0;
    for (const raw of rawItems.slice(0, 1000)) {
      try {
        const clean = sanitizeBookmarkInput(raw, { partial: false });
        if (existingUrls.has(clean.url)) {
          skipped += 1;
          continue;
        }
        existingUrls.add(clean.url);
        toInsert.push(clean);
      } catch {
        skipped += 1;
      }
    }

    const col = this.collection(uid);
    const chunkSize = 400;
    for (let i = 0; i < toInsert.length; i += chunkSize) {
      const chunk = toInsert.slice(i, i + chunkSize);
      const batch = this.db.batch();
      const now = Timestamp.now();
      for (const item of chunk) {
        const ref = col.doc();
        batch.set(ref, {
          ...item,
          createdAt: now,
          updatedAt: now,
        });
      }
      await batch.commit();
    }

    return { imported: toInsert.length, skipped };
  }
}

export class LocalJsonBookmarkStore {
  constructor(filePath) {
    this.filePath = filePath;
    this._ensureFile();
  }

  _ensureFile() {
    const dir = path.dirname(this.filePath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    if (!fs.existsSync(this.filePath)) {
      fs.writeFileSync(this.filePath, JSON.stringify({ users: {} }, null, 2), 'utf8');
    }
  }

  _readDb() {
    this._ensureFile();
    try {
      return JSON.parse(fs.readFileSync(this.filePath, 'utf8'));
    } catch {
      return { users: {} };
    }
  }

  _writeDb(db) {
    this._ensureFile();
    const tmp = `${this.filePath}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(db, null, 2), 'utf8');
    fs.renameSync(tmp, this.filePath);
  }

  async list(uid, filters = {}) {
    const db = this._readDb();
    const rawMap = db.users[uid] || {};
    const all = Object.entries(rawMap).map(([id, data]) => serializeBookmark(id, data));
    return {
      bookmarks: applyQuery(all, filters),
      stats: computeStats(all),
    };
  }

  async create(uid, input) {
    const clean = sanitizeBookmarkInput(input, { partial: false });
    const now = new Date().toISOString();
    const id = crypto.randomBytes(10).toString('hex');
    const db = this._readDb();
    if (!db.users[uid]) db.users[uid] = {};
    const record = {
      ...clean,
      createdAt: now,
      updatedAt: now,
    };
    db.users[uid][id] = record;
    this._writeDb(db);
    return serializeBookmark(id, record);
  }

  async update(uid, id, patch) {
    const cleanPatch = sanitizeBookmarkInput(patch, { partial: true });
    if (Object.keys(cleanPatch).length === 0) {
      throw new ValidationError('没有需要更新的字段');
    }
    const db = this._readDb();
    const existing = db.users[uid]?.[id];
    if (!existing) {
      throw new ValidationError('书签不存在', 404);
    }
    const updated = {
      ...existing,
      ...cleanPatch,
      updatedAt: new Date().toISOString(),
    };
    db.users[uid][id] = updated;
    this._writeDb(db);
    return serializeBookmark(id, updated);
  }

  async remove(uid, id) {
    const db = this._readDb();
    if (!db.users[uid]?.[id]) {
      throw new ValidationError('书签不存在', 404);
    }
    delete db.users[uid][id];
    this._writeDb(db);
    return { deleted: true, id };
  }

  async importMany(uid, rawItems) {
    if (!Array.isArray(rawItems) || rawItems.length === 0) {
      throw new ValidationError('导入列表为空');
    }
    const db = this._readDb();
    if (!db.users[uid]) db.users[uid] = {};
    const existingUrls = new Set(Object.values(db.users[uid]).map((b) => b.url));

    let imported = 0;
    let skipped = 0;
    const now = new Date().toISOString();
    for (const raw of rawItems.slice(0, 1000)) {
      try {
        const clean = sanitizeBookmarkInput(raw, { partial: false });
        if (existingUrls.has(clean.url)) {
          skipped += 1;
          continue;
        }
        existingUrls.add(clean.url);
        const id = crypto.randomBytes(10).toString('hex');
        db.users[uid][id] = {
          ...clean,
          createdAt: now,
          updatedAt: now,
        };
        imported += 1;
      } catch {
        skipped += 1;
      }
    }

    this._writeDb(db);
    return { imported, skipped };
  }
}

export function createBookmarkStore(config) {
  if (config.localDevMode) {
    return new LocalJsonBookmarkStore(config.localDataPath);
  }
  return new FirestoreBookmarkStore({
    projectId: config.projectId,
    databaseId: config.firestoreDatabaseId,
  });
}
