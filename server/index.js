import { createApp } from './app.js';
import { loadConfig } from './config.js';
import { createBookmarkStore } from './store.js';

const config = loadConfig();
const store = createBookmarkStore(config);
const app = createApp({ config, store });

const server = app.listen(config.port, config.host, () => {
  console.log(
    `[minimal-bookmarks] Listening on http://${config.host}:${config.port} ` +
      `(store=${config.storeType}, authConfigured=${config.authConfigured}, localDevMode=${config.localDevMode})`
  );
});

function shutdown(signal) {
  console.log(`[minimal-bookmarks] Received ${signal}, shutting down gracefully...`);
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(1), 5000).unref();
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
