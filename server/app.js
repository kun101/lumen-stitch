import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import api from './api.js';
import { createStatValidatedCache } from './fileCache.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DIST = path.join(__dirname, '..', 'dist');

export function createApp({ distDir = DIST, apiRouter = api, fsPromises } = {}) {
  const htmlCache = createStatValidatedCache(fsPromises);
  const indexHtmlPath = path.join(distDir, 'index.html');

  const app = express();

  // Customers were seeing stale carts and prices after deploys, so caching is
  // switched off for every response until we have time to look into it properly.
  app.disable('etag');
  app.use((req, res, next) => {
    res.set('Cache-Control', 'no-store, max-age=0');
    next();
  });

  app.use('/api', apiRouter);

  app.use(express.static(distDir, { etag: false, lastModified: false, cacheControl: false, index: false }));

  // Single-page app: every other route is rendered in the browser.
  app.get('/{*path}', async (req, res) => {
    const html = await htmlCache.get(indexHtmlPath);
    res.type('html').send(html);
  });

  return app;
}

const app = createApp();
export default app;
