import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const ROOT_DIR = path.resolve(__dirname, '..');

function readJsonIfExists(filePath) {
  try {
    if (!fs.existsSync(filePath)) return null;
    const raw = fs.readFileSync(filePath, 'utf8');
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

function readFirebaseWebConfig() {
  const fileConfig = readJsonIfExists(path.join(ROOT_DIR, 'firebase-web-config.json'));

  const pick = (envKeys, fileKey) => {
    for (const key of envKeys) {
      const val = process.env[key];
      if (typeof val === 'string' && val.trim().length > 0) {
        return val.trim();
      }
    }
    if (fileConfig && typeof fileConfig[fileKey] === 'string' && fileConfig[fileKey].trim().length > 0) {
      return fileConfig[fileKey].trim();
    }
    return '';
  };

  const config = {
    apiKey: pick(['FIREBASE_API_KEY', 'VITE_FIREBASE_API_KEY'], 'apiKey'),
    authDomain: pick(['FIREBASE_AUTH_DOMAIN', 'VITE_FIREBASE_AUTH_DOMAIN'], 'authDomain'),
    projectId: pick(['FIREBASE_PROJECT_ID', 'VITE_FIREBASE_PROJECT_ID', 'GOOGLE_CLOUD_PROJECT', 'GCLOUD_PROJECT'], 'projectId'),
    storageBucket: pick(['FIREBASE_STORAGE_BUCKET', 'VITE_FIREBASE_STORAGE_BUCKET'], 'storageBucket'),
    messagingSenderId: pick(['FIREBASE_MESSAGING_SENDER_ID', 'VITE_FIREBASE_MESSAGING_SENDER_ID'], 'messagingSenderId'),
    appId: pick(['FIREBASE_APP_ID', 'VITE_FIREBASE_APP_ID'], 'appId'),
  };

  const isConfigured = Boolean(config.apiKey && config.authDomain && config.projectId);
  return { config, isConfigured };
}

export function loadConfig() {
  const isCloudRun = Boolean(process.env.K_SERVICE);
  const localDevMode = !isCloudRun && process.env.LOCAL_DEV_MODE === 'true';
  const port = Number.parseInt(process.env.PORT || '8080', 10) || 8080;
  const host = process.env.HOST || '0.0.0.0';

  const { config: firebaseWebConfig, isConfigured: authConfigured } = readFirebaseWebConfig();
  const projectId =
    process.env.GOOGLE_CLOUD_PROJECT ||
    process.env.GCLOUD_PROJECT ||
    firebaseWebConfig.projectId ||
    '';

  const firestoreDatabaseId = process.env.FIRESTORE_DATABASE_ID || '(default)';
  const storeType = localDevMode ? 'local' : 'firestore';

  return {
    port,
    host,
    isCloudRun,
    localDevMode,
    storeType,
    projectId,
    firestoreDatabaseId,
    firebaseWebConfig: authConfigured ? firebaseWebConfig : null,
    authConfigured,
    localDataPath: path.join(ROOT_DIR, '.local-data', 'bookmarks.json'),
    distDir: path.join(ROOT_DIR, 'dist'),
  };
}
