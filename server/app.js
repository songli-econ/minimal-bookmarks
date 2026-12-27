import fs from 'node:fs';
import path from 'node:path';
import compression from 'compression';
import express from 'express';
import helmet from 'helmet';
import { createAuthMiddleware } from './auth.js';
import { fetchUrlMetadata } from './metadata.js';
import { ValidationError } from './validation.js';

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function buildNetscapeHtml(bookmarks) {
  const lines = [
    '<!DOCTYPE NETSCAPE-Bookmark-file-1>',
    '<META HTTP-EQUIV="Content-Type" CONTENT="text/html; charset=UTF-8">',
    '<TITLE>Minimal Bookmarks Export</TITLE>',
    '<H1>Minimal Bookmarks</H1>',
    '<DL><p>',
  ];
  for (const bm of bookmarks) {
    const addDate = Math.floor(new Date(bm.createdAt).getTime() / 1000) || Math.floor(Date.now() / 1000);
    const tagsAttr = bm.tags?.length ? ` TAGS="${escapeHtml(bm.tags.join(','))}"` : '';
    lines.push(
      `    <DT><A HREF="${escapeHtml(bm.url)}" ADD_DATE="${addDate}"${tagsAttr}>${escapeHtml(bm.title)}</A>`
    );
    if (bm.note) {
      lines.push(`    <DD>${escapeHtml(bm.note)}`);
    }
  }
  lines.push('</DL><p>');
  return lines.join('\n');
}

function parseNetscapeHtml(html) {
  const results = [];
  const regex = /<a\s+[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
  let match;
  while ((match = regex.exec(html)) !== null) {
    const fullTag = match[0];
    const url = match[1].trim();
    const title = match[2].replace(/<[^>]+>/g, '').trim();
    const tagsMatch = fullTag.match(/tags=["']([^"']*)["']/i);
    const tags = tagsMatch?.[1] ? tagsMatch[1].split(',').map((t) => t.trim()).filter(Boolean) : [];
    results.push({ url, title, tags, note: '', pinned: false, archived: false });
  }
  return results;
}

export function createApp({ config, store, authMiddleware }) {
  const app = express();
  const requireAuth = authMiddleware || createAuthMiddleware(config);

  app.set('trust proxy', 1);

  app.use(
    helmet({
      // Allow Firebase Google Sign-In popup to communicate with opener cleanly
      crossOriginOpenerPolicy: { policy: 'same-origin-allow-popups' },
      contentSecurityPolicy: {
        useDefaults: true,
        directives: {
          'script-src': ["'self'", 'https://apis.google.com', 'https://*.firebaseapp.com'],
          'frame-src': ["'self'", 'https://*.firebaseapp.com', 'https://accounts.google.com'],
          'connect-src': [
            "'self'",
            'https://identitytoolkit.googleapis.com',
            'https://securetoken.googleapis.com',
            'https://www.googleapis.com',
            'https://*.firebaseio.com',
          ],
          'img-src': ["'self'", 'data:', 'https:'],
        },
      },
    })
  );

  app.use(compression());
  app.use(express.json({ limit: '2mb' }));

  // Public health check for Cloud Run
  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      store: config.storeType,
      authConfigured: config.authConfigured,
      localDevMode: config.localDevMode,
      projectId: config.projectId || null,
    });
  });

  // Public runtime client configuration (no secrets)
  app.get('/api/config', (_req, res) => {
    res.json({
      firebaseConfig: config.firebaseWebConfig,
      authConfigured: config.authConfigured,
      localDevMode: config.localDevMode,
      storeType: config.storeType,
    });
  });

  // Authenticated profile
  app.get('/api/me', requireAuth, (req, res) => {
    res.json({ user: req.user });
  });

  // Fetch URL title / description metadata
  app.get('/api/metadata', requireAuth, async (req, res, next) => {
    try {
      const url = typeof req.query.url === 'string' ? req.query.url : '';
      if (!url) {
        throw new ValidationError('缺少 url 参数');
      }
      const meta = await fetchUrlMetadata(url);
      res.json(meta);
    } catch (err) {
      next(err);
    }
  });

  // List bookmarks + counts/tags
  app.get('/api/bookmarks', requireAuth, async (req, res, next) => {
    try {
      const { status = 'active', tag = '', q = '', sort = 'newest' } = req.query;
      const data = await store.list(req.user.uid, {
        status: String(status),
        tag: String(tag),
        q: String(q),
        sort: String(sort),
      });
      res.json(data);
    } catch (err) {
      next(err);
    }
  });

  // Create bookmark
  app.post('/api/bookmarks', requireAuth, async (req, res, next) => {
    try {
      const created = await store.create(req.user.uid, req.body);
      res.status(201).json({ bookmark: created });
    } catch (err) {
      next(err);
    }
  });

  // Export bookmarks (JSON or Netscape HTML)
  app.get('/api/bookmarks/export', requireAuth, async (req, res, next) => {
    try {
      const format = req.query.format === 'html' ? 'html' : 'json';
      const { bookmarks } = await store.list(req.user.uid, { status: 'all' });
      const dateTag = new Date().toISOString().slice(0, 10);

      if (format === 'html') {
        const html = buildNetscapeHtml(bookmarks);
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        res.setHeader('Content-Disposition', `attachment; filename="bookmarks-${dateTag}.html"`);
        return res.send(html);
      }

      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="bookmarks-${dateTag}.json"`);
      return res.send(JSON.stringify({ exportedAt: new Date().toISOString(), bookmarks }, null, 2));
    } catch (err) {
      next(err);
    }
  });

  // Import bookmarks (JSON array or Netscape HTML string)
  app.post('/api/bookmarks/import', requireAuth, async (req, res, next) => {
    try {
      let items = [];
      if (typeof req.body?.html === 'string') {
        items = parseNetscapeHtml(req.body.html);
      } else if (Array.isArray(req.body?.bookmarks)) {
        items = req.body.bookmarks;
      } else if (Array.isArray(req.body)) {
        items = req.body;
      } else {
        throw new ValidationError('请提供 JSON 书签数组或浏览器导出的 HTML 文件内容');
      }

      const summary = await store.importMany(req.user.uid, items);
      res.status(201).json(summary);
    } catch (err) {
      next(err);
    }
  });

  // Update bookmark
  app.patch('/api/bookmarks/:id', requireAuth, async (req, res, next) => {
    try {
      const updated = await store.update(req.user.uid, req.params.id, req.body);
      res.json({ bookmark: updated });
    } catch (err) {
      next(err);
    }
  });

  // Delete bookmark
  app.delete('/api/bookmarks/:id', requireAuth, async (req, res, next) => {
    try {
      const result = await store.remove(req.user.uid, req.params.id);
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  // Serve built frontend static files
  if (fs.existsSync(config.distDir)) {
    app.use(
      express.static(config.distDir, {
        maxAge: '1h',
        setHeaders(res, filePath) {
          if (filePath.endsWith('index.html')) {
            res.setHeader('Cache-Control', 'no-cache');
          }
        },
      })
    );

    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api/')) return next();
      res.sendFile(path.join(config.distDir, 'index.html'));
    });
  }

  // Error handler
  app.use((err, _req, res, _next) => {
    if (err instanceof ValidationError) {
      return res.status(err.statusCode).json({ error: err.message });
    }
    if (err?.type === 'entity.parse.failed') {
      return res.status(400).json({ error: '无效的 JSON 请求格式' });
    }
    console.error('[api] unexpected error:', err);
    return res.status(500).json({ error: '服务器内部错误，请稍后重试' });
  });

  return app;
}
