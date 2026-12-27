import { getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';

export const LOCAL_DEMO_TOKEN = 'local-demo-token';
export const LOCAL_DEMO_USER = {
  uid: 'local-demo-user',
  email: 'preview@local.dev',
  name: '本地预览用户',
  picture: '',
  isLocalDemo: true,
};

function getFirebaseAdminAuth(projectId) {
  if (getApps().length === 0) {
    initializeApp(projectId ? { projectId } : undefined);
  }
  return getAuth();
}

export function createAuthMiddleware(config) {
  return async function requireAuth(req, res, next) {
    const authHeader = req.headers.authorization || '';
    const match = authHeader.match(/^Bearer\s+(.+)$/i);
    if (!match) {
      return res.status(401).json({ error: '请先使用 Google 账号登录' });
    }

    const token = match[1].trim();
    if (!token) {
      return res.status(401).json({ error: '登录凭证为空' });
    }

    if (config.localDevMode && token === LOCAL_DEMO_TOKEN) {
      req.user = LOCAL_DEMO_USER;
      return next();
    }

    try {
      const adminAuth = getFirebaseAdminAuth(config.projectId);
      const decoded = await adminAuth.verifyIdToken(token);
      req.user = {
        uid: decoded.uid,
        email: decoded.email || '',
        name: decoded.name || decoded.email || 'Google 用户',
        picture: decoded.picture || '',
        isLocalDemo: false,
      };
      return next();
    } catch (err) {
      console.error('[auth] verifyIdToken failed:', err?.code || err?.message);
      return res.status(401).json({ error: '登录状态已失效，请重新登录 Google 账号' });
    }
  };
}
