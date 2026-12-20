import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import api from './api.js';
import {
  createDynamicApiCompressionMiddleware,
  createPrecompressedStaticMiddleware,
  createSpaFallbackHandler,
  getStaticCacheControl,
} from './compression.js';
import { createStatValidatedCache } from './fileCache.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DIST = path.join(__dirname, '..', 'dist');

export function createApp({ distDir = DIST, apiRouter = api, fsPromises } = {}) {
  const htmlCache = createStatValidatedCache(fsPromises);

  const app = express();

  // Never allow browsers or intermediaries to store error responses.
  app.use((req, res, next) => {
    const originalWriteHead = res.writeHead;
    res.writeHead = function writeHeadWithErrorNoStore(statusCode, ...args) {
      if (statusCode >= 400) {
        this.setHeader('Cache-Control', 'no-store');
      }
      return originalWriteHead.call(this, statusCode, ...args);
    };
    next();
  });

  app.use('/api', createDynamicApiCompressionMiddleware({ threshold: 1024 }), apiRouter);

  app.use(createPrecompressedStaticMiddleware(distDir));
  app.use(
    express.static(distDir, {
      etag: true,
      lastModified: true,
      cacheControl: false,
      index: false,
      setHeaders(res, filePath) {
        const relPath = '/' + path.relative(distDir, filePath).split(path.sep).join('/');
        res.setHeader('Cache-Control', getStaticCacheControl(relPath));
      },
    }),
  );

  // Single-page app: every other route is rendered in the browser.
  app.get('/{*path}', createSpaFallbackHandler(distDir, { htmlCache, fsPromises, apiRouter }));

  return app;
}

const app = createApp();
export default app;
