# 简签 · 个人极简书签站 (Minimal Bookmarks)

全栈个人极简书签 Web 应用，采用 **Node.js + Express + 原生 Cloud Firestore (`@google-cloud/firestore`) + Firebase Authentication (Google 账号登录) + React 19 + TypeScript + Vite**，支持桌面端与手机端自适应、深浅主题、自动抓取网页标题与图标、标签筛选、置顶、归档以及 JSON / 浏览器 HTML 导入导出。

## 功能特性

- **原生 Cloud Firestore 存储**：按 `users/{uid}/bookmarks/{bookmarkId}` 严格隔离每个 Google 账号的数据，自带 `firestore.rules` 与 `firestore.indexes.json`。
- **Google 账号登录**：接入 Firebase Authentication `GoogleAuthProvider`（桌面端弹窗登录，移动端自动回退重定向登录），后端通过 `firebase-admin/auth` 使用 Cloud Run ADC 校验 ID Token。
- **极简现代与移动端适配**：
  - 浅色 / 深色自动跟随系统并支持手动切换
  - 手机端底部悬浮 `+` 按钮、抽屉导航、横向滚动筛选条、原生风格底部弹出表单（Bottom Sheet）及 PWA Manifest（支持「添加到主屏幕」）
  - 桌面端支持列表/网格视图切换与快捷键（`/` 搜索、`N` 或 `⌘K` 新建书签）
- **自动识别链接元数据**：输入或粘贴网址时自动通过后端 `/api/metadata`（带私网/云元数据 SSRF 防护）抓取页面标题、简介和站点图标。
- **数据可迁移**：一键导出 / 导入 JSON 与浏览器通用 Netscape HTML 格式（兼容 Chrome / Safari / Firefox），导入自动去重。

## 本地运行与调试

```bash
npm install
npm run build

# 方式 A：使用本地文件与本地预览账号快速体验（无需 GCP 凭据）
LOCAL_DEV_MODE=true npm start
# 访问 http://localhost:8080

# 方式 B：连接真实 Cloud Firestore 与 Firebase Auth
cp .env.example .env
# 填入 FIREBASE_* 与 GOOGLE_CLOUD_PROJECT，配置好 ADC 后运行：
npm start
```

运行自动化测试：

```bash
npm test
```

## 部署到 `.cloud.run` 线上域名

本项目已按 **Google Antigravity Apps（Cloud Run Starter Tier）** 与标准 **Google Cloud Run** 双重规范配置：
- 监听 `0.0.0.0:${PORT:-8080}`
- `.gcloudignore` 保留 `node_modules/` 与 `dist/`（兼容 Starter Tier `--no-build` 直接上传）
- 提供多阶段 `Dockerfile`（兼容标准 Cloud Run 容器构建）
- 提供运行时 `/api/config` 接口：无需重新打包前端，只需注入 `FIREBASE_API_KEY`、`FIREBASE_AUTH_DOMAIN`、`FIREBASE_PROJECT_ID`（或放置 `firebase-web-config.json`）即可启用 Google 登录

### 方式 1：通过 Antigravity Remote Agents 一键部署到 `.cloud.run`（推荐，免费 Starter Tier，无需绑卡）

> **说明**：根据官方文档（`https://antigravity.google/docs/apps`），**Antigravity Apps（`.cloud.run` 自定义域名 + 自动配置 Firestore / Firebase Google 登录）** 仅在 **Remote Agents** 会话中可用，本地 CLI 会话无法直接触发。

1. 将本项目推送到你的 GitHub 仓库（或在 [antigravity.google.com](https://antigravity.google.com) / Antigravity 桌面 App 切换到 **Remote** 后作为项目 Resource 上传）。
2. 在 **Antigravity App（切换 `This Computer` → `Remote`）**、[antigravity.google.com](https://antigravity.google.com) 或终端运行 `agy --remote-agent` 启动远程会话。
3. 直接发送以下提示词：

   > 请使用当前项目代码部署到 Google Cloud Run，启用原生 Cloud Firestore（部署 `firestore.rules`）和 Firebase Auth Google 登录（把 Firebase Web Config 注入 Cloud Run 环境变量 `FIREBASE_API_KEY`、`FIREBASE_AUTH_DOMAIN`、`FIREBASE_PROJECT_ID`、`FIREBASE_APP_ID`），并帮我绑定一个可用的 `.cloud.run` 域名及将该域名加入 Firebase Auth 授权域名列表。

4. 按会话提示完成一次 **Google Cloud: Antigravity Apps** 账号授权，即可获得线上 `https://<your-name>.cloud.run` 网址。

### 方式 2：使用 `gcloud` CLI 部署到标准 Google Cloud Run

```bash
# 1. 登录并选择已启用计费与 Firestore / Firebase Auth 的 GCP 项目
gcloud auth login
gcloud config set project YOUR_PROJECT_ID

# 2. 部署 Firestore 安全规则
npx firebase-tools deploy --only firestore:rules,firestore:indexes --project YOUR_PROJECT_ID

# 3. 构建并部署到 Cloud Run
gcloud run deploy minimal-bookmarks \
  --source . \
  --region us-central1 \
  --allow-unauthenticated \
  --set-env-vars "GOOGLE_CLOUD_PROJECT=YOUR_PROJECT_ID,FIREBASE_API_KEY=...,FIREBASE_AUTH_DOMAIN=...,FIREBASE_PROJECT_ID=YOUR_PROJECT_ID,FIREBASE_APP_ID=..."
```

部署完成后，将返回的线上域名添加到 Firebase Console → Authentication → Settings → Authorized domains 即可完成 Google 登录授权。
