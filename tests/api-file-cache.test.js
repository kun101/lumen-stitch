import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { createStatValidatedCache } from '../server/fileCache.js';
import { createApiRouter } from '../server/api.js';
import { createApp } from '../server/app.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REAL_DATA_DIR = path.join(__dirname, '..', 'server', 'data');

async function startServer(app) {
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  return {
    baseUrl: `http://127.0.0.1:${port}`,
    close: () => new Promise((resolve, reject) => server.close((err) => (err ? reject(err) : resolve()))),
  };
}

async function copyRealDataToTempDir() {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'lumen-cache-test-'));
  for (const name of ['products.json', 'reviews.json', 'testimonials.json']) {
    await fs.copyFile(path.join(REAL_DATA_DIR, name), path.join(dir, name));
  }
  return dir;
}

function createSpyFs(delayMs = 0) {
  const readCounts = new Map();
  const statCounts = new Map();
  return {
    readCounts,
    statCounts,
    fsPromises: {
      async stat(filePath) {
        const key = path.basename(filePath);
        statCounts.set(key, (statCounts.get(key) || 0) + 1);
        return fs.stat(filePath);
      },
      async readFile(filePath, encoding) {
        const key = path.basename(filePath);
        readCounts.set(key, (readCounts.get(key) || 0) + 1);
        if (delayMs > 0) {
          await new Promise((resolve) => setTimeout(resolve, delayMs));
        }
        return fs.readFile(filePath, encoding);
      },
    },
  };
}

test('API response parity and single read per data version across endpoints', async (t) => {
  const spy = createSpyFs();
  const apiRouter = createApiRouter({ dataDir: REAL_DATA_DIR, fsPromises: spy.fsPromises });
  const app = express();
  app.use('/api', apiRouter);
  const srv = await startServer(app);
  t.after(() => srv.close());

  // First requests warm each JSON file once.
  const productsRes1 = await fetch(`${srv.baseUrl}/api/products`);
  assert.equal(productsRes1.status, 200);
  const productsBody1 = await productsRes1.json();
  assert.equal(productsBody1.total, 36);
  assert.equal(productsBody1.products.length, 36);
  assert.ok(productsBody1.products[0].reviews.length > 0);

  // Verify review ordering (createdAt desc, then id asc) and rating rounding.
  for (const product of productsBody1.products) {
    for (let i = 1; i < product.reviews.length; i += 1) {
      const prev = product.reviews[i - 1];
      const curr = product.reviews[i];
      const cmp = curr.createdAt.localeCompare(prev.createdAt) || prev.id.localeCompare(curr.id);
      assert.ok(cmp <= 0, `Reviews out of order for ${product.id}`);
    }
    const expectedRating = product.reviews.length
      ? Math.round((product.reviews.reduce((s, r) => s + r.rating, 0) / product.reviews.length) * 10) / 10
      : 0;
    assert.equal(product.rating, expectedRating);
    assert.equal(product.reviewCount, product.reviews.length);
  }

  // Subsequent requests across endpoints should not re-read unchanged files.
  const detailRes = await fetch(`${srv.baseUrl}/api/products/amber-bloom`);
  assert.equal(detailRes.status, 200);
  const detailBody = await detailRes.json();
  assert.equal(detailBody.slug, 'amber-bloom');
  assert.equal(detailBody.related.length, 4);
  for (const rel of detailBody.related) {
    assert.notEqual(rel.id, detailBody.id);
    assert.equal('reviews' in rel, false);
    assert.equal('description' in rel, false);
  }

  const missingRes = await fetch(`${srv.baseUrl}/api/products/not-a-real-print`);
  assert.equal(missingRes.status, 404);

  const testimonialsRes = await fetch(`${srv.baseUrl}/api/testimonials`);
  assert.equal(testimonialsRes.status, 200);
  const testimonialsBody = await testimonialsRes.json();
  assert.ok(testimonialsBody.testimonials.length > 0);

  const checkoutRes = await fetch(`${srv.baseUrl}/api/checkout`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ items: [{ productId: detailBody.id, size: 'A3', quantity: 2 }] }),
  });
  assert.equal(checkoutRes.status, 200);
  const checkoutBody = await checkoutRes.json();
  assert.match(checkoutBody.orderId, /^LP-\d{6}$/);
  assert.equal(checkoutBody.total, checkoutBody.subtotal + checkoutBody.shipping);

  // Repeat requests to confirm no extra disk reads occurred.
  await fetch(`${srv.baseUrl}/api/products?sort=rating&category=botanical`);
  await fetch(`${srv.baseUrl}/api/products/amber-bloom`);
  await fetch(`${srv.baseUrl}/api/testimonials`);

  assert.equal(spy.readCounts.get('products.json'), 1);
  assert.equal(spy.readCounts.get('reviews.json'), 1);
  assert.equal(spy.readCounts.get('testimonials.json'), 1);
});

test('immediately reloads reviews.json when edited on disk', async (t) => {
  const tempDir = await copyRealDataToTempDir();
  t.after(() => fs.rm(tempDir, { recursive: true, force: true }));

  const spy = createSpyFs();
  const apiRouter = createApiRouter({ dataDir: tempDir, fsPromises: spy.fsPromises });
  const app = express();
  app.use('/api', apiRouter);
  const srv = await startServer(app);
  t.after(() => srv.close());

  const beforeRes = await fetch(`${srv.baseUrl}/api/products/amber-bloom`);
  const before = await beforeRes.json();
  const initialCount = before.reviewCount;
  assert.equal(spy.readCounts.get('reviews.json'), 1);

  // Append a brand-new review directly on disk.
  const reviewsPath = path.join(tempDir, 'reviews.json');
  const reviews = JSON.parse(await fs.readFile(reviewsPath, 'utf8'));
  reviews.push({
    id: 'r-live-edit-1',
    productId: before.id,
    author: 'Support QA',
    rating: 5,
    title: 'Freshly edited on disk',
    body: 'This review should appear immediately without restarting the server.',
    createdAt: '2099-01-01T00:00:00.000Z',
  });
  await fs.writeFile(reviewsPath, JSON.stringify(reviews), 'utf8');

  const afterRes = await fetch(`${srv.baseUrl}/api/products/amber-bloom`);
  const after = await afterRes.json();
  assert.equal(after.reviewCount, initialCount + 1);
  assert.equal(after.reviews[0].id, 'r-live-edit-1');
  assert.equal(spy.readCounts.get('reviews.json'), 2);

  // Next request with no further edits reuses the new cached version.
  const cachedRes = await fetch(`${srv.baseUrl}/api/products/amber-bloom`);
  const cached = await cachedRes.json();
  assert.equal(cached.reviewCount, initialCount + 1);
  assert.equal(spy.readCounts.get('reviews.json'), 2);
});

test('deduplicates concurrent reloads on cold cache and after invalidation', async (t) => {
  const tempDir = await copyRealDataToTempDir();
  t.after(() => fs.rm(tempDir, { recursive: true, force: true }));

  const spy = createSpyFs(25);
  const apiRouter = createApiRouter({ dataDir: tempDir, fsPromises: spy.fsPromises });
  const app = express();
  app.use('/api', apiRouter);
  const srv = await startServer(app);
  t.after(() => srv.close());

  // Fire 16 parallel requests against a cold cache.
  const coldResponses = await Promise.all(
    Array.from({ length: 16 }, () => fetch(`${srv.baseUrl}/api/products/amber-bloom`).then((r) => r.json())),
  );
  assert.equal(coldResponses.length, 16);
  for (const body of coldResponses) {
    assert.equal(body.slug, 'amber-bloom');
  }
  assert.equal(spy.readCounts.get('products.json'), 1);
  assert.equal(spy.readCounts.get('reviews.json'), 1);

  // Edit reviews.json on disk and fire 16 parallel requests simultaneously.
  const reviewsPath = path.join(tempDir, 'reviews.json');
  const reviews = JSON.parse(await fs.readFile(reviewsPath, 'utf8'));
  reviews.push({
    id: 'r-concurrent-reload',
    productId: coldResponses[0].id,
    author: 'Concurrent Test',
    rating: 4,
    title: 'Concurrent reload',
    body: 'All parallel callers should share one reload.',
    createdAt: '2099-02-01T00:00:00.000Z',
  });
  await fs.writeFile(reviewsPath, JSON.stringify(reviews), 'utf8');

  const warmReloadResponses = await Promise.all(
    Array.from({ length: 16 }, () => fetch(`${srv.baseUrl}/api/products/amber-bloom`).then((r) => r.json())),
  );
  for (const body of warmReloadResponses) {
    assert.equal(body.reviews[0].id, 'r-concurrent-reload');
  }
  assert.equal(spy.readCounts.get('reviews.json'), 2);
});

test('file cache detects same-millisecond size edits and recovers cleanly from parse errors', async (t) => {
  let statResult = { mtimeMs: 1000, ctimeMs: 1000, size: 10, ino: 1 };
  let fileContent = '{"v":1}';
  let reads = 0;

  const cache = createStatValidatedCache({
    async stat() {
      return statResult;
    },
    async readFile() {
      reads += 1;
      return fileContent;
    },
  });

  const v1 = await cache.get('/virtual/data.json', JSON.parse);
  assert.deepEqual(v1, { v: 1 });
  assert.equal(reads, 1);

  // Same mtimeMs and ctimeMs, but different size -> must reload.
  statResult = { mtimeMs: 1000, ctimeMs: 1000, size: 12, ino: 1 };
  fileContent = '{"v":123}';
  const v2 = await cache.get('/virtual/data.json', JSON.parse);
  assert.deepEqual(v2, { v: 123 });
  assert.equal(reads, 2);

  // Corrupted JSON -> rejects and clears in-flight state so a subsequent fixed write succeeds.
  statResult = { mtimeMs: 2000, ctimeMs: 2000, size: 5, ino: 1 };
  fileContent = '{bad';
  await assert.rejects(() => cache.get('/virtual/data.json', JSON.parse), SyntaxError);
  assert.equal(reads, 3);

  statResult = { mtimeMs: 2000, ctimeMs: 2000, size: 13, ino: 1 };
  fileContent = '{"v":456}';
  const v3 = await cache.get('/virtual/data.json', JSON.parse);
  assert.deepEqual(v3, { v: 456 });
  assert.equal(reads, 4);
});

test('SPA dist/index.html is cached asynchronously and reloads when updated on disk', async (t) => {
  const distDir = await fs.mkdtemp(path.join(os.tmpdir(), 'lumen-dist-test-'));
  t.after(() => fs.rm(distDir, { recursive: true, force: true }));

  const htmlPath = path.join(distDir, 'index.html');
  await fs.writeFile(htmlPath, '<!doctype html><html><body>v1</body></html>', 'utf8');

  const spy = createSpyFs(15);
  const app = createApp({ distDir, fsPromises: spy.fsPromises });
  const srv = await startServer(app);
  t.after(() => srv.close());

  const firstBatch = await Promise.all([
    fetch(`${srv.baseUrl}/`).then((r) => r.text()),
    fetch(`${srv.baseUrl}/shop`).then((r) => r.text()),
    fetch(`${srv.baseUrl}/product/amber-bloom`).then((r) => r.text()),
  ]);
  for (const html of firstBatch) {
    assert.equal(html, '<!doctype html><html><body>v1</body></html>');
  }
  assert.equal(spy.readCounts.get('index.html'), 1);

  await fs.writeFile(htmlPath, '<!doctype html><html><body>v2-updated</body></html>', 'utf8');
  const updatedHtml = await fetch(`${srv.baseUrl}/shop`).then((r) => r.text());
  assert.equal(updatedHtml, '<!doctype html><html><body>v2-updated</body></html>');
  assert.equal(spy.readCounts.get('index.html'), 2);
});
