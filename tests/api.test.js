import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { createApp } from '../server/app.js';
import { LocalJsonBookmarkStore } from '../server/store.js';
import {
  ValidationError,
  assertSafePublicUrl,
  extractDomain,
  normalizeUrl,
  sanitizeTags,
} from '../server/validation.js';

test('URL validation and SSRF protection', async () => {
  assert.equal(normalizeUrl('example.com/docs'), 'https://example.com/docs');
  assert.equal(normalizeUrl('https://www.GitHub.com/user/repo'), 'https://www.github.com/user/repo');
  assert.equal(extractDomain('https://www.github.com/user/repo'), 'github.com');

  assert.throws(() => normalizeUrl('javascript:alert(1)'), ValidationError);
  assert.throws(() => normalizeUrl('file:///etc/passwd'), ValidationError);
  assert.throws(() => normalizeUrl('not-a-domain'), ValidationError);

  await assert.rejects(() => assertSafePublicUrl('http://127.0.0.1:8080'), ValidationError);
  await assert.rejects(() => assertSafePublicUrl('http://localhost:3000'), ValidationError);
  await assert.rejects(() => assertSafePublicUrl('http://169.254.169.254/computeMetadata/v1/'), ValidationError);
  await assert.rejects(() => assertSafePublicUrl('http://metadata.google.internal/'), ValidationError);
  await assert.rejects(() => assertSafePublicUrl('http://10.0.0.5/admin'), ValidationError);
});

test('Tag sanitization deduplicates, lowercases, and strips hashes', () => {
  assert.deepEqual(sanitizeTags(['#Design', ' design ', 'AI', '工具']), ['design', 'ai', '工具']);
  assert.deepEqual(sanitizeTags('#React, TypeScript,  react '), ['react', 'typescript']);
});

test('Full bookmarks API CRUD, search, import/export, and multi-user isolation', async (t) => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'minimal-bookmarks-test-'));
  const dataPath = path.join(tmpDir, 'bookmarks.json');
  t.after(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

  const store = new LocalJsonBookmarkStore(dataPath);
  const config = {
    port: 0,
    host: '127.0.0.1',
    isCloudRun: false,
    localDevMode: true,
    storeType: 'local',
    projectId: 'test-project',
    firestoreDatabaseId: '(default)',
    firebaseWebConfig: null,
    authConfigured: false,
    localDataPath: dataPath,
    distDir: path.join(tmpDir, 'no-dist'),
  };

  const authMiddleware = (req, res, next) => {
    const auth = req.headers.authorization || '';
    if (auth === 'Bearer user-a') {
      req.user = { uid: 'uid-a', email: 'a@example.com', name: 'Alice', picture: '' };
      return next();
    }
    if (auth === 'Bearer user-b') {
      req.user = { uid: 'uid-b', email: 'b@example.com', name: 'Bob', picture: '' };
      return next();
    }
    return res.status(401).json({ error: 'Unauthorized' });
  };

  const app = createApp({ config, store, authMiddleware });
  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  t.after(() => server.close());

  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  // 1. Health & config
  const healthRes = await fetch(`${baseUrl}/api/health`);
  assert.equal(healthRes.status, 200);
  const health = await healthRes.json();
  assert.equal(health.ok, true);

  // 2. Auth gate
  const unauthRes = await fetch(`${baseUrl}/api/bookmarks`);
  assert.equal(unauthRes.status, 401);

  // 3. Create bookmark as User A
  const createRes = await fetch(`${baseUrl}/api/bookmarks`, {
    method: 'POST',
    headers: {
      Authorization: 'Bearer user-a',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      url: 'cloud.google.com/run',
      title: 'Google Cloud Run',
      note: 'Serverless containers',
      tags: ['#Cloud', 'DevOps', 'cloud'],
      pinned: true,
    }),
  });
  assert.equal(createRes.status, 201);
  const { bookmark } = await createRes.json();
  assert.equal(bookmark.url, 'https://cloud.google.com/run');
  assert.equal(bookmark.domain, 'cloud.google.com');
  assert.deepEqual(bookmark.tags, ['cloud', 'devops']);
  assert.equal(bookmark.pinned, true);

  // 4. Multi-user isolation: User B sees 0 bookmarks and cannot patch/delete User A's bookmark
  const userBList = await fetch(`${baseUrl}/api/bookmarks`, {
    headers: { Authorization: 'Bearer user-b' },
  }).then((r) => r.json());
  assert.equal(userBList.bookmarks.length, 0);

  const crossPatch = await fetch(`${baseUrl}/api/bookmarks/${bookmark.id}`, {
    method: 'PATCH',
    headers: {
      Authorization: 'Bearer user-b',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ title: 'Hacked' }),
  });
  assert.equal(crossPatch.status, 404);

  // 5. Search & filter as User A
  const searchList = await fetch(`${baseUrl}/api/bookmarks?q=serverless&tag=cloud`, {
    headers: { Authorization: 'Bearer user-a' },
  }).then((r) => r.json());
  assert.equal(searchList.bookmarks.length, 1);
  assert.equal(searchList.stats.pinned, 1);

  // 6. Archive & query archived
  const archiveRes = await fetch(`${baseUrl}/api/bookmarks/${bookmark.id}`, {
    method: 'PATCH',
    headers: {
      Authorization: 'Bearer user-a',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ archived: true }),
  });
  assert.equal(archiveRes.status, 200);

  const archivedList = await fetch(`${baseUrl}/api/bookmarks?status=archived`, {
    headers: { Authorization: 'Bearer user-a' },
  }).then((r) => r.json());
  assert.equal(archivedList.bookmarks.length, 1);
  assert.equal(archivedList.stats.archived, 1);

  // 7. Import Netscape HTML (with 1 duplicate URL + 1 new URL)
  const importHtml = `<!DOCTYPE NETSCAPE-Bookmark-file-1>
    <DL><p>
      <DT><A HREF="https://cloud.google.com/run" TAGS="cloud">Duplicate</A>
      <DT><A HREF="https://firebase.google.com/docs/firestore" TAGS="firestore,db">Firestore Docs</A>
    </DL><p>`;

  const importRes = await fetch(`${baseUrl}/api/bookmarks/import`, {
    method: 'POST',
    headers: {
      Authorization: 'Bearer user-a',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ html: importHtml }),
  });
  assert.equal(importRes.status, 201);
  const importSummary = await importRes.json();
  assert.equal(importSummary.imported, 1);
  assert.equal(importSummary.skipped, 1);

  // 8. Export HTML & JSON
  const exportHtml = await fetch(`${baseUrl}/api/bookmarks/export?format=html`, {
    headers: { Authorization: 'Bearer user-a' },
  }).then((r) => r.text());
  assert.match(exportHtml, /NETSCAPE-Bookmark-file-1/);
  assert.match(exportHtml, /firebase\.google\.com\/docs\/firestore/);

  // 9. Delete
  const delRes = await fetch(`${baseUrl}/api/bookmarks/${bookmark.id}`, {
    method: 'DELETE',
    headers: { Authorization: 'Bearer user-a' },
  });
  assert.equal(delRes.status, 200);

  const delAgain = await fetch(`${baseUrl}/api/bookmarks/${bookmark.id}`, {
    method: 'DELETE',
    headers: { Authorization: 'Bearer user-a' },
  });
  assert.equal(delAgain.status, 404);
});
