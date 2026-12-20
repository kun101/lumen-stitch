import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import api from './api.js';
import {
  createDynamicApiCompressionMiddleware,
  createPrecompressedStaticMiddleware,
  createSpaFallbackHandler,
} from './compression.js';
import { createStatValidatedCache } from './fileCache.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DIST = path.join(__dirname, '..', 'dist');

export function createApp({ distDir = DIST, apiRouter = api, fsPromises } = {}) {
  const htmlCache = createStatValidatedCache(fsPromises);

  const app = express();

  // Customers were seeing stale carts and prices after deploys, so caching is
  // switched off for every response until we have time to look into it properly.
  app.disable('etag');
  app.use((req, res, next) => {
    res.set('Cache-Control', 'no-store, max-age=0');
    next();
  });

  app.use('/api', createDynamicApiCompressionMiddleware({ threshold: 1024 }), apiRouter);

  app.use((req, res, next) => {
    if (req.path.startsWith('/assets/')) {
      res.set('Cache-Control', 'public, max-age=31536000, immutable');
    } else if (req.path.startsWith('/images/') || req.path.startsWith('/fonts/')) {
      res.set('Cache-Control', 'public, max-age=86400');
    }
    next();
  });

  app.use(createPrecompressedStaticMiddleware(distDir));
  app.use(express.static(distDir, { etag: false, lastModified: false, cacheControl: false, index: false }));

  // Single-page app: every other route is rendered in the browser.
  app.get('/{*path}', createSpaFallbackHandler(distDir, { htmlCache, fsPromises, apiRouter }));

  return app;
}

const app = createApp();
export default app;
