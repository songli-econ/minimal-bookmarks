import { useState } from 'react';
import { Cloud, Lock, Smartphone, Sparkles } from 'lucide-react';
import type { AppConfig } from '../types';

interface LoginViewProps {
  config: AppConfig;
  onGoogleLogin: () => Promise<void>;
  onLocalDemoLogin: () => void;
}

export function LoginView({ config, onGoogleLogin, onLocalDemoLogin }: LoginViewProps) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  async function handleGoogle() {
    setError('');
    setLoading(true);
    try {
      await onGoogleLogin();
    } catch (err: unknown) {
      setError((err as Error)?.message || 'Google 登录失败，请重试');
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="login-shell">
      <section className="login-card" aria-label="登录简签">
        <div className="login-brand">
          <div className="brand-mark" aria-hidden="true">
            <svg viewBox="0 0 64 64" fill="none">
              <rect width="64" height="64" rx="16" fill="currentColor" />
              <path
                d="M21 16.5C21 15.1193 22.1193 14 23.5 14H40.5C41.8807 14 43 15.1193 43 16.5V48.5C43 49.5122 41.8559 50.1004 41.0345 49.509L32 43L22.9655 49.509C22.1441 50.1004 21 49.5122 21 48.5V16.5Z"
                fill="var(--bg-elevated)"
              />
              <circle cx="32" cy="25" r="3.5" fill="var(--accent)" />
            </svg>
          </div>
          <div>
            <h1>简签</h1>
            <p className="login-subtitle">克制、安静、随手可及的个人书签空间</p>
          </div>
        </div>

        <ul className="login-features">
          <li>
            <Cloud size={17} />
            <span>原生 Cloud Firestore 实时持久化存储</span>
          </li>
          <li>
            <Lock size={17} />
            <span>Google 账号独立空间，服务端与安全规则双重隔离</span>
          </li>
          <li>
            <Smartphone size={17} />
            <span>自动抓取网页标题与图标，桌面端与手机端顺滑适配</span>
          </li>
        </ul>

        {error && (
          <div className="alert alert-error" role="alert">
            {error}
          </div>
        )}

        <div className="login-actions">
          <button
            type="button"
            className="btn-google"
            onClick={handleGoogle}
            disabled={loading || !config.authConfigured}
          >
            <svg className="google-g" viewBox="0 0 24 24" aria-hidden="true">
              <path
                fill="#4285F4"
                d="M23.745 12.27c0-.79-.07-1.54-.19-2.27h-11.3v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z"
              />
              <path
                fill="#34A853"
                d="M12.255 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96h-3.98v3.09C3.515 21.3 7.565 24 12.255 24z"
              />
              <path
                fill="#FBBC05"
                d="M5.525 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62h-3.98a11.86 11.86 0 0 0 0 10.76l3.98-3.09z"
              />
              <path
                fill="#EA4335"
                d="M12.255 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C18.205 1.19 15.495 0 12.255 0c-4.69 0-8.74 2.7-10.71 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z"
              />
            </svg>
            <span>{loading ? '正在连接 Google...' : '使用 Google 账号登录'}</span>
          </button>

          {!config.authConfigured && (
            <div className="alert alert-info">
              <Sparkles size={15} />
              <span>
                尚未检测到 Firebase Web 配置。部署到 Cloud Run / Antigravity Apps 时注入{' '}
                <code>FIREBASE_API_KEY</code>、<code>FIREBASE_AUTH_DOMAIN</code> 与{' '}
                <code>FIREBASE_PROJECT_ID</code>（或 <code>firebase-web-config.json</code>）即可启用真实 Google 登录。
              </span>
            </div>
          )}

          {config.localDevMode && (
            <button type="button" className="btn-secondary full-width" onClick={onLocalDemoLogin}>
              进入本地预览模式（仅开发调试）
            </button>
          )}
        </div>
      </section>
    </main>
  );
}
