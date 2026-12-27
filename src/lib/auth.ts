import { getApps, initializeApp, type FirebaseApp } from 'firebase/app';
import {
  GoogleAuthProvider,
  getAuth,
  getRedirectResult,
  onAuthStateChanged,
  signInWithPopup,
  signInWithRedirect,
  signOut as firebaseSignOut,
  type Auth,
  type User,
} from 'firebase/auth';
import type { FirebaseWebConfig, UserProfile } from '../types';

const LOCAL_DEMO_STORAGE_KEY = 'marklet-local-demo-signed-in';
const LOCAL_DEMO_TOKEN = 'local-demo-token';

let firebaseApp: FirebaseApp | null = null;
let firebaseAuth: Auth | null = null;
let currentFirebaseUser: User | null = null;
let localDemoActive = false;

function mapFirebaseUser(user: User): UserProfile {
  return {
    uid: user.uid,
    email: user.email || '',
    name: user.displayName || user.email || 'Google 用户',
    picture: user.photoURL || '',
    isLocalDemo: false,
  };
}

export function initFirebaseAuth(config: FirebaseWebConfig): Auth {
  if (!firebaseApp) {
    firebaseApp = getApps().length > 0 ? getApps()[0] : initializeApp(config);
  }
  if (!firebaseAuth) {
    firebaseAuth = getAuth(firebaseApp);
  }
  return firebaseAuth;
}

export async function consumeRedirectResult(): Promise<void> {
  if (!firebaseAuth) return;
  try {
    await getRedirectResult(firebaseAuth);
  } catch (err) {
    console.warn('[auth] redirect sign-in notice:', err);
  }
}

export function subscribeAuth(
  onUser: (user: UserProfile | null) => void,
  localDevMode: boolean
): () => void {
  if (firebaseAuth) {
    return onAuthStateChanged(firebaseAuth, (fbUser) => {
      currentFirebaseUser = fbUser;
      if (fbUser) {
        localDemoActive = false;
        onUser(mapFirebaseUser(fbUser));
      } else if (localDevMode && localStorage.getItem(LOCAL_DEMO_STORAGE_KEY) === '1') {
        localDemoActive = true;
        onUser({
          uid: 'local-demo-user',
          email: 'preview@local.dev',
          name: '本地预览用户',
          picture: '',
          isLocalDemo: true,
        });
      } else {
        onUser(null);
      }
    });
  }

  if (localDevMode && localStorage.getItem(LOCAL_DEMO_STORAGE_KEY) === '1') {
    localDemoActive = true;
    onUser({
      uid: 'local-demo-user',
      email: 'preview@local.dev',
      name: '本地预览用户',
      picture: '',
      isLocalDemo: true,
    });
  } else {
    onUser(null);
  }
  return () => {};
}

export async function signInWithGoogle(): Promise<void> {
  if (!firebaseAuth) {
    throw new Error('尚未配置 Firebase Auth，请先完成 Firebase Web 配置');
  }
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });

  try {
    await signInWithPopup(firebaseAuth, provider);
  } catch (err: unknown) {
    const code = (err as { code?: string })?.code || '';
    // Fall back smoothly to redirect flow on mobile browsers or when popups are blocked
    if (
      code === 'auth/popup-blocked' ||
      code === 'auth/operation-not-supported-in-this-environment'
    ) {
      await signInWithRedirect(firebaseAuth, provider);
      return;
    }
    if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
      throw new Error('已取消 Google 登录');
    }
    if (code === 'auth/unauthorized-domain') {
      throw new Error('当前域名尚未添加到 Firebase Auth 授权域名列表');
    }
    throw new Error((err as Error)?.message || 'Google 登录失败，请重试');
  }
}

export function signInLocalDemo(): UserProfile {
  localDemoActive = true;
  localStorage.setItem(LOCAL_DEMO_STORAGE_KEY, '1');
  return {
    uid: 'local-demo-user',
    email: 'preview@local.dev',
    name: '本地预览用户',
    picture: '',
    isLocalDemo: true,
  };
}

export async function signOutAll(): Promise<void> {
  localDemoActive = false;
  localStorage.removeItem(LOCAL_DEMO_STORAGE_KEY);
  if (firebaseAuth && currentFirebaseUser) {
    await firebaseSignOut(firebaseAuth);
    currentFirebaseUser = null;
  }
}

export async function getAuthToken(): Promise<string> {
  if (currentFirebaseUser) {
    return currentFirebaseUser.getIdToken();
  }
  if (localDemoActive) {
    return LOCAL_DEMO_TOKEN;
  }
  throw new Error('未登录');
}
