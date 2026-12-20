import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';
import _ from 'lodash';
import { createApiRouter } from '../server/api.js';
import { createApp } from '../server/app.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REAL_DATA_DIR = path.join(__dirname, '..', 'server', 'data');

const SORTS = {
  featured: (list) => _.orderBy(list, [(p) => (p.featured ? 0 : 1), 'id'], ['asc', 'asc']),
  newest: (list) => _.orderBy(list, ['createdAt', 'id'], ['desc', 'asc']),
  'price-asc': (list) => _.orderBy(list, [(p) => p.prices.A4, 'id'], ['asc', 'asc']),
  'price-desc': (list) => _.orderBy(list, [(p) => p.prices.A4, 'id'], ['desc', 'asc']),
  rating: (list) => _.orderBy(list, ['rating', 'reviewCount', 'id'], ['desc', 'desc', 'asc']),
};

function computeExpectedPayload(allProducts, allReviews, { summary = false, sort = 'featured' } = {}) {
  const byProduct = new Map();
  for (const review of allReviews) {
    let list = byProduct.get(review.productId);
    if (!list) {
      list = [];
      byProduct.set(review.productId, list);
    }
    list.push(review);
  }
  for (const list of byProduct.values()) {
    list.sort((a, b) => b.createdAt.localeCompare(a.createdAt) || a.id.localeCompare(b.id));
  }

  const rated = allProducts.map((product) => {
    const reviews = byProduct.get(product.id) || [];
    const rating = reviews.length ? Math.round(_.meanBy(reviews, 'rating') * 10) / 10 : 0;
    return { ...product, rating, reviewCount: reviews.length, reviews };
  });

  const base = summary
    ? rated.map(({ reviews: _r, priceHistory: _ph, ...rest }) => rest)
    : rated;
  const sortFn = Object.hasOwn(SORTS, sort) ? SORTS[sort] : SORTS.featured;
  const sorted = sortFn(base);
  return { total: sorted.length, products: sorted };
}

async function startServer(app) {
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  return {
    port,
    baseUrl: `http://127.0.0.1:${port}`,
    close: () => new Promise((resolve, reject) => server.close((err) => (err ? reject(err) : resolve()))),
  };
}

function rawGet(port, reqPath, headers = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        hostname: '127.0.0.1',
        port,
        path: reqPath,
        method: 'GET',
        headers,
      },
      (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          resolve({
            status: res.statusCode,
            headers: res.headers,
            body: Buffer.concat(chunks),
          });
        });
      },
    );
    req.on('error', reject);
    req.end();
  });
}

function decodeBody(body, encoding) {
  if (encoding === 'br') return zlib.brotliDecompressSync(body);
  if (encoding === 'gzip') return zlib.gunzipSync(body);
  return body;
}

function parseVary(varyHeader) {
  return String(varyHeader || '')
    .split(',')
    .map((v) => v.trim().toLowerCase())
    .filter(Boolean);
}

async function copyRealDataToTempDir() {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'lumen-products-cache-test-'));
  for (const name of ['products.json', 'reviews.json', 'testimonials.json']) {
    await fs.copyFile(path.join(REAL_DATA_DIR, name), path.join(dir, name));
  }
  return dir;
}

test('exact JSON parity and headers across br, gzip, identity, full/summary modes, and all sorts', async (t) => {
  const allProducts = JSON.parse(await fs.readFile(path.join(REAL_DATA_DIR, 'products.json'), 'utf8'));
  const allReviews = JSON.parse(await fs.readFile(path.join(REAL_DATA_DIR, 'reviews.json'), 'utf8'));

  const apiRouter = createApiRouter({ dataDir: REAL_DATA_DIR });
  const app = createApp({ apiRouter });
  const srv = await startServer(app);
  t.after(() => srv.close());

  const modes = [
    { label: 'full', summary: false, query: '', headers: {} },
    { label: 'summary-query', summary: true, query: 'fields=summary', headers: {} },
    { label: 'summary-header', summary: true, query: '', headers: { 'X-Fields': 'summary' } },
  ];
  const sortCases = [...Object.keys(SORTS), 'unknown-sort', 'toString'];
  const encodings = [
    { accept: 'br, gzip', expected: 'br' },
    { accept: 'gzip', expected: 'gzip' },
    { accept: 'identity', expected: undefined },
  ];

  for (const mode of modes) {
    for (const sort of sortCases) {
      const expected = computeExpectedPayload(allProducts, allReviews, { summary: mode.summary, sort });
      const expectedJson = JSON.stringify(expected);

      for (const enc of encodings) {
        const qs = [mode.query, `sort=${encodeURIComponent(sort)}`].filter(Boolean).join('&');
        const res = await rawGet(srv.port, `/api/products?${qs}`, {
          ...mode.headers,
          'Accept-Encoding': enc.accept,
        });

        assert.equal(res.status, 200, `${mode.label} ${sort} ${enc.accept}`);
        assert.equal(res.headers['content-type'], 'application/json; charset=utf-8');
        assert.equal(res.headers['content-encoding'], enc.expected);
        assert.equal(Number(res.headers['content-length']), res.body.length);

        const vary = parseVary(res.headers.vary);
        assert.ok(vary.includes('x-fields'), `missing X-Fields in Vary: ${res.headers.vary}`);
        assert.ok(vary.includes('accept-encoding'), `missing Accept-Encoding in Vary: ${res.headers.vary}`);

        const decoded = decodeBody(res.body, res.headers['content-encoding']).toString('utf8');
        assert.equal(decoded, expectedJson, `payload mismatch for ${mode.label} ${sort} ${enc.accept}`);
      }
    }
  }
});

test('single serialization and deduplicated compression under concurrent requests, plus disk/clearCache invalidation', async (t) => {
  const tempDir = await copyRealDataToTempDir();
  t.after(() => fs.rm(tempDir, { recursive: true, force: true }));

  const serializeCounts = new Map();
  const compressCounts = new Map();
  const apiRouter = createApiRouter({
    dataDir: tempDir,
    onProductsSerialized: (key) => serializeCounts.set(key, (serializeCounts.get(key) || 0) + 1),
    onProductsCompressed: (key, enc) => {
      const k = `${key}:${enc}`;
      compressCounts.set(k, (compressCounts.get(k) || 0) + 1);
    },
  });
  const app = createApp({ apiRouter });
  const srv = await startServer(app);
  t.after(() => srv.close());

  // 16 concurrent cold-cache Brotli requests must serialize once and compress once.
  const coldBr = await Promise.all(
    Array.from({ length: 16 }, () => rawGet(srv.port, '/api/products', { 'Accept-Encoding': 'br' })),
  );
  for (const res of coldBr) {
    assert.equal(res.status, 200);
    assert.equal(res.headers['content-encoding'], 'br');
    const parsed = JSON.parse(decodeBody(res.body, 'br').toString('utf8'));
    assert.equal(parsed.total, 36);
  }
  assert.equal(serializeCounts.get('full:featured'), 1);
  assert.equal(compressCounts.get('full:featured:br'), 1);

  // Concurrent gzip requests reuse the same serialized identity buffer and compress gzip once.
  const coldGzip = await Promise.all(
    Array.from({ length: 12 }, () => rawGet(srv.port, '/api/products', { 'Accept-Encoding': 'gzip' })),
  );
  for (const res of coldGzip) {
    assert.equal(res.status, 200);
    assert.equal(res.headers['content-encoding'], 'gzip');
  }
  assert.equal(serializeCounts.get('full:featured'), 1);
  assert.equal(compressCounts.get('full:featured:gzip'), 1);

  // Edit reviews.json on disk -> immediate invalidation.
  const reviewsPath = path.join(tempDir, 'reviews.json');
  const reviews = JSON.parse(await fs.readFile(reviewsPath, 'utf8'));
  const productsPath = path.join(tempDir, 'products.json');
  const products = JSON.parse(await fs.readFile(productsPath, 'utf8'));
  reviews.push({
    id: 'r-cache-invalidation-test',
    productId: products[0].id,
    author: 'Cache Tester',
    rating: 5,
    title: 'Updated review',
    body: 'Must invalidate cached products response buffer immediately.',
    createdAt: '2099-05-01T00:00:00.000Z',
  });
  await fs.writeFile(reviewsPath, JSON.stringify(reviews), 'utf8');

  const afterReviewEdit = await rawGet(srv.port, '/api/products', { 'Accept-Encoding': 'br' });
  assert.equal(afterReviewEdit.status, 200);
  assert.equal(afterReviewEdit.headers['content-encoding'], 'br');
  const parsedAfterReview = JSON.parse(decodeBody(afterReviewEdit.body, 'br').toString('utf8'));
  const updatedProduct = parsedAfterReview.products.find((p) => p.id === products[0].id);
  assert.equal(updatedProduct.reviews[0].id, 'r-cache-invalidation-test');
  assert.equal(serializeCounts.get('full:featured'), 2);
  assert.equal(compressCounts.get('full:featured:br'), 2);

  // Edit products.json on disk -> immediate invalidation.
  const editedProducts = products.map((p, idx) => (idx === 0 ? { ...p, title: `${p.title} (Revised)` } : p));
  await fs.writeFile(productsPath, JSON.stringify(editedProducts), 'utf8');

  const afterProductEdit = await rawGet(srv.port, '/api/products', { 'Accept-Encoding': 'gzip' });
  assert.equal(afterProductEdit.status, 200);
  assert.equal(afterProductEdit.headers['content-encoding'], 'gzip');
  const parsedAfterProduct = JSON.parse(decodeBody(afterProductEdit.body, 'gzip').toString('utf8'));
  assert.ok(parsedAfterProduct.products.some((p) => p.id === products[0].id && p.title.endsWith('(Revised)')));
  assert.equal(serializeCounts.get('full:featured'), 3);
  assert.equal(compressCounts.get('full:featured:gzip'), 2);

  // router.clearCache() -> invalidates cached response buffers.
  apiRouter.clearCache();
  const afterClear = await rawGet(srv.port, '/api/products', { 'Accept-Encoding': 'br' });
  assert.equal(afterClear.status, 200);
  assert.equal(afterClear.headers['content-encoding'], 'br');
  assert.equal(serializeCounts.get('full:featured'), 4);
  assert.equal(compressCounts.get('full:featured:br'), 3);
});

test('small dataset (<= 1024 bytes) skips compression and omits Vary: Accept-Encoding', async (t) => {
  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'lumen-small-dataset-test-'));
  t.after(() => fs.rm(tempDir, { recursive: true, force: true }));

  const tinyProducts = [
    {
      id: 'p-1',
      slug: 'tiny-print',
      title: 'Tiny Print',
      artist: 'Ada',
      category: 'minimal',
      prices: { A4: 25 },
      tags: ['minimal'],
      description: 'Small',
      createdAt: '2026-01-01T00:00:00.000Z',
      featured: true,
    },
  ];
  await fs.writeFile(path.join(tempDir, 'products.json'), JSON.stringify(tinyProducts), 'utf8');
  await fs.writeFile(path.join(tempDir, 'reviews.json'), '[]', 'utf8');
  await fs.writeFile(path.join(tempDir, 'testimonials.json'), '[]', 'utf8');

  let compressCalls = 0;
  const apiRouter = createApiRouter({
    dataDir: tempDir,
    onProductsCompressed: () => {
      compressCalls += 1;
    },
  });
  const app = createApp({ apiRouter });
  const srv = await startServer(app);
  t.after(() => srv.close());

  const res = await rawGet(srv.port, '/api/products', { 'Accept-Encoding': 'br, gzip' });
  assert.equal(res.status, 200);
  assert.equal(res.headers['content-type'], 'application/json; charset=utf-8');
  assert.equal(res.headers['content-encoding'], undefined);
  assert.ok(res.body.length <= 1024);
  assert.equal(Number(res.headers['content-length']), res.body.length);

  const vary = parseVary(res.headers.vary);
  assert.deepEqual(vary, ['x-fields']);
  assert.equal(compressCalls, 0);

  const parsed = JSON.parse(res.body.toString('utf8'));
  assert.equal(parsed.total, 1);
  assert.equal(parsed.products[0].slug, 'tiny-print');
});

test('recovers cleanly when an in-flight compression promise rejects', async (t) => {
  let attempt = 0;
  const flakyCompress = async (encoding, buf) => {
    attempt += 1;
    if (attempt === 1) {
      await new Promise((r) => setTimeout(r, 15));
      throw new Error('simulated zlib failure');
    }
    return new Promise((resolve, reject) => {
      if (encoding === 'br') {
        zlib.brotliCompress(
          buf,
          { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 4 } },
          (err, out) => (err ? reject(err) : resolve(out)),
        );
      } else {
        zlib.gzip(buf, (err, out) => (err ? reject(err) : resolve(out)));
      }
    });
  };

  const apiRouter = createApiRouter({ dataDir: REAL_DATA_DIR, compress: flakyCompress });
  // Mount router directly so we observe router fallback behavior without dynamic middleware re-compressing.
  const { default: express } = await import('express');
  const app = express();
  app.use('/api', apiRouter);
  const srv = await startServer(app);
  t.after(() => srv.close());

  // Two concurrent requests share the first failing compression promise and both fall back to identity.
  const firstBatch = await Promise.all([
    rawGet(srv.port, '/api/products', { 'Accept-Encoding': 'br' }),
    rawGet(srv.port, '/api/products', { 'Accept-Encoding': 'br' }),
  ]);
  assert.equal(attempt, 1);
  for (const res of firstBatch) {
    assert.equal(res.status, 200);
    assert.equal(res.headers['content-encoding'], undefined);
    const parsed = JSON.parse(res.body.toString('utf8'));
    assert.equal(parsed.total, 36);
  }

  // Subsequent request retries compression, succeeds, and caches the compressed buffer.
  const recovered = await rawGet(srv.port, '/api/products', { 'Accept-Encoding': 'br' });
  assert.equal(attempt, 2);
  assert.equal(recovered.status, 200);
  assert.equal(recovered.headers['content-encoding'], 'br');
  assert.equal(JSON.parse(decodeBody(recovered.body, 'br').toString('utf8')).total, 36);

  // Another request hits the cached br buffer without calling compress again.
  const cached = await rawGet(srv.port, '/api/products', { 'Accept-Encoding': 'br' });
  assert.equal(attempt, 2);
  assert.equal(cached.headers['content-encoding'], 'br');
  assert.deepEqual(cached.body, recovered.body);
});

test('filtered GET /api/products requests bypass unfiltered response cache and return accurate filtered results', async (t) => {
  let serializeCalls = 0;
  const apiRouter = createApiRouter({
    dataDir: REAL_DATA_DIR,
    onProductsSerialized: () => {
      serializeCalls += 1;
    },
  });
  const app = createApp({ apiRouter });
  const srv = await startServer(app);
  t.after(() => srv.close());

  const res = await rawGet(srv.port, '/api/products?category=abstract&minPrice=20&maxPrice=80&sort=price-asc', {
    'Accept-Encoding': 'br',
  });
  assert.equal(res.status, 200);
  assert.equal(serializeCalls, 0);

  const parsed = JSON.parse(decodeBody(res.body, res.headers['content-encoding']).toString('utf8'));
  assert.ok(parsed.total > 0 && parsed.total < 36);
  assert.equal(parsed.total, parsed.products.length);
  for (let i = 0; i < parsed.products.length; i += 1) {
    const p = parsed.products[i];
    assert.equal(p.category, 'abstract');
    assert.ok(p.prices.A4 >= 20 && p.prices.A4 <= 80);
    if (i > 0) {
      assert.ok(parsed.products[i - 1].prices.A4 <= p.prices.A4);
    }
  }
});
