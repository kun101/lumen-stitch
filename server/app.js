import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import api from './api.js';
import {
  createDynamicApiCompressionMiddleware,
  createPrecompressedStaticMiddleware,
  createSpaFallbackHandler,
} from './compression.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DIST = path.join(__dirname, '..', 'dist');

const app = express();

// Customers were seeing stale carts and prices after deploys, so caching is
// switched off for every response until we have time to look into it properly.
app.disable('etag');
app.use((req, res, next) => {
  res.set('Cache-Control', 'no-store, max-age=0');
  next();
});

app.use('/api', createDynamicApiCompressionMiddleware({ threshold: 1024 }), api);

app.use(createPrecompressedStaticMiddleware(DIST));
app.use(express.static(DIST, { etag: false, lastModified: false, cacheControl: false, index: false }));

// Single-page app: every other route is rendered in the browser.
app.get('/{*path}', createSpaFallbackHandler(DIST));

export default app;
