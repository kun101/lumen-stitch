import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import _ from 'lodash';
import { createApiRouter } from '../server/api.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REAL_DATA_DIR = path.join(__dirname, '..', 'server', 'data');

const STOP_WORDS = new Set(
  (
    'the and a an it is to of i was in for on but with our my we this that than be as at had ' +
    "from did though quite very more even have has so are were me its it's"
  ).split(' '),
);

function refTokenize(text) {
  return text
    .toLowerCase()
    .split(/[^a-z']+/)
    .filter((w) => w && !STOP_WORDS.has(w));
}

function refWordVector(reviews) {
  const v = {};
  for (const r of reviews) {
    for (const w of refTokenize(`${r.title} ${r.body}`)) {
      v[w] = (v[w] || 0) + 1;
    }
  }
  return v;
}

function refCosine(a, b) {
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (const k in a) {
    na += a[k] * a[k];
    if (b[k]) dot += a[k] * b[k];
  }
  for (const k in b) nb += b[k] * b[k];
  return na && nb ? dot / Math.sqrt(na * nb) : 0;
}

function refJaccard(a, b) {
  const A = new Set(a);
  const B = new Set(b);
  const inter = [...A].filter((x) => B.has(x)).length;
  return inter / new Set([...a, ...b]).size;
}

function computeReferenceRelated(target, allProducts, allReviews) {
  const getReviews = (productId) =>
    allReviews
      .filter((r) => r.productId === productId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || a.id.localeCompare(b.id));

  const rated = allProducts.map((p) => {
    const reviews = getReviews(p.id);
    const rating = reviews.length ? Math.round(_.meanBy(reviews, 'rating') * 10) / 10 : 0;
    return { ...p, rating, reviewCount: reviews.length, reviews };
  });

  const targetRated = rated.find((p) => p.id === target.id);
  return rated
    .filter((p) => p.id !== targetRated.id)
    .map((p) => {
      const score =
        0.6 * refJaccard(targetRated.tags, p.tags) +
        0.4 * refCosine(refWordVector(getReviews(targetRated.id)), refWordVector(getReviews(p.id)));
      return { p, score: Math.round(score * 1e6) / 1e6 };
    })
    .sort((a, b) => b.score - a.score || a.p.id.localeCompare(b.p.id))
    .slice(0, 4)
    .map(({ p }) =>
      _.pick(p, [
        'id',
        'slug',
        'title',
        'artist',
        'category',
        'prices',
        'image',
        'imageWidth',
        'imageHeight',
        'rating',
        'reviewCount',
        'createdAt',
        'featured',
      ]),
    );
}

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
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'lumen-related-test-'));
  for (const name of ['products.json', 'reviews.json', 'testimonials.json']) {
    await fs.copyFile(path.join(REAL_DATA_DIR, name), path.join(dir, name));
  }
  return dir;
}

function createSpyFs() {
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
        return fs.readFile(filePath, encoding);
      },
    },
  };
}

test('exact related payload parity for all 36 products and single computation per product per version', async (t) => {
  const allProducts = JSON.parse(await fs.readFile(path.join(REAL_DATA_DIR, 'products.json'), 'utf8'));
  const allReviews = JSON.parse(await fs.readFile(path.join(REAL_DATA_DIR, 'reviews.json'), 'utf8'));
  assert.equal(allProducts.length, 36);

  const vectorCounts = new Map();
  const relatedCounts = new Map();
  const apiRouter = createApiRouter({
    dataDir: REAL_DATA_DIR,
    onWordVector: (productId) => vectorCounts.set(productId, (vectorCounts.get(productId) || 0) + 1),
    onRelatedComputed: (productId) => relatedCounts.set(productId, (relatedCounts.get(productId) || 0) + 1),
  });
  const app = express();
  app.use('/api', apiRouter);
  const srv = await startServer(app);
  t.after(() => srv.close());

  for (const product of allProducts) {
    const res = await fetch(`${srv.baseUrl}/api/products/${product.slug}`);
    assert.equal(res.status, 200);
    const body = await res.json();
    const expectedRelated = computeReferenceRelated(product, allProducts, allReviews);
    assert.deepEqual(body.related, expectedRelated, `related mismatch for ${product.slug}`);
  }

  // Request every product a second time to verify both word vectors and related lists are cached.
  for (const product of allProducts) {
    const res = await fetch(`${srv.baseUrl}/api/products/${product.slug}`);
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.related.length, 4);
  }

  for (const product of allProducts) {
    assert.equal(
      vectorCounts.get(product.id),
      1,
      `expected exactly 1 wordVector computation for ${product.id}`,
    );
    assert.equal(
      relatedCounts.get(product.id),
      1,
      `expected exactly 1 related computation for ${product.id}`,
    );
  }
});

test('returns 404 immediately for unknown slugs without reading reviews.json or computing vectors', async (t) => {
  const spy = createSpyFs();
  let vectorCalls = 0;
  let relatedCalls = 0;
  const apiRouter = createApiRouter({
    dataDir: REAL_DATA_DIR,
    fsPromises: spy.fsPromises,
    onWordVector: () => {
      vectorCalls += 1;
    },
    onRelatedComputed: () => {
      relatedCalls += 1;
    },
  });
  const app = express();
  app.use('/api', apiRouter);
  const srv = await startServer(app);
  t.after(() => srv.close());

  const res = await fetch(`${srv.baseUrl}/api/products/does-not-exist-slug`);
  assert.equal(res.status, 404);
  assert.deepEqual(await res.json(), { error: 'Product not found' });

  assert.equal(spy.readCounts.get('products.json'), 1);
  assert.equal(spy.readCounts.get('reviews.json'), undefined);
  assert.equal(vectorCalls, 0);
  assert.equal(relatedCalls, 0);
});

test('handles products with zero reviews without NaN or division by zero', async (t) => {
  const tempDir = await copyRealDataToTempDir();
  t.after(() => fs.rm(tempDir, { recursive: true, force: true }));

  const productsPath = path.join(tempDir, 'products.json');
  const reviewsPath = path.join(tempDir, 'reviews.json');
  const products = JSON.parse(await fs.readFile(productsPath, 'utf8'));
  const reviews = JSON.parse(await fs.readFile(reviewsPath, 'utf8'));

  const target = products[0];
  const filteredReviews = reviews.filter((r) => r.productId !== target.id);
  await fs.writeFile(reviewsPath, JSON.stringify(filteredReviews), 'utf8');

  const apiRouter = createApiRouter({ dataDir: tempDir });
  const app = express();
  app.use('/api', apiRouter);
  const srv = await startServer(app);
  t.after(() => srv.close());

  const res = await fetch(`${srv.baseUrl}/api/products/${target.slug}`);
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.rating, 0);
  assert.equal(body.reviewCount, 0);
  assert.deepEqual(body.reviews, []);
  assert.deepEqual(body.related, computeReferenceRelated(target, products, filteredReviews));
});

test('invalidates cached word vectors and related lists immediately when reviews.json or products.json changes', async (t) => {
  const tempDir = await copyRealDataToTempDir();
  t.after(() => fs.rm(tempDir, { recursive: true, force: true }));

  const vectorCounts = new Map();
  const relatedCounts = new Map();
  const apiRouter = createApiRouter({
    dataDir: tempDir,
    onWordVector: (productId) => vectorCounts.set(productId, (vectorCounts.get(productId) || 0) + 1),
    onRelatedComputed: (productId) => relatedCounts.set(productId, (relatedCounts.get(productId) || 0) + 1),
  });
  const app = express();
  app.use('/api', apiRouter);
  const srv = await startServer(app);
  t.after(() => srv.close());

  const productsPath = path.join(tempDir, 'products.json');
  const reviewsPath = path.join(tempDir, 'reviews.json');

  const res1 = await fetch(`${srv.baseUrl}/api/products/amber-bloom`);
  assert.equal(res1.status, 200);
  const before = await res1.json();
  assert.equal(vectorCounts.get(before.id), 1);
  assert.equal(relatedCounts.get(before.id), 1);

  // Edit reviews.json: add strong matching vocabulary to a product not currently in related.
  const products = JSON.parse(await fs.readFile(productsPath, 'utf8'));
  const reviews = JSON.parse(await fs.readFile(reviewsPath, 'utf8'));
  const relatedIds = new Set(before.related.map((p) => p.id));
  const candidate = products.find((p) => p.id !== before.id && !relatedIds.has(p.id));
  assert.ok(candidate);

  const uniquePhrase = 'xylophone quartz nebula vermilion filigree '.repeat(40);
  reviews.push(
    {
      id: 'r-edit-target',
      productId: before.id,
      author: 'QA',
      rating: 5,
      title: 'Unique vocabulary target',
      body: uniquePhrase,
      createdAt: '2099-03-01T00:00:00.000Z',
    },
    {
      id: 'r-edit-candidate',
      productId: candidate.id,
      author: 'QA',
      rating: 5,
      title: 'Unique vocabulary candidate',
      body: uniquePhrase,
      createdAt: '2099-03-01T00:00:00.000Z',
    },
  );
  await fs.writeFile(reviewsPath, JSON.stringify(reviews), 'utf8');

  const res2 = await fetch(`${srv.baseUrl}/api/products/amber-bloom`);
  assert.equal(res2.status, 200);
  const afterReviewsEdit = await res2.json();
  assert.equal(vectorCounts.get(before.id), 2);
  assert.equal(relatedCounts.get(before.id), 2);
  assert.deepEqual(
    afterReviewsEdit.related,
    computeReferenceRelated(
      products.find((p) => p.id === before.id),
      products,
      reviews,
    ),
  );

  // Edit products.json: update tags on another candidate so tag Jaccard changes.
  const updatedProducts = products.map((p) =>
    p.id === candidate.id ? { ...p, tags: [...before.tags], title: `${p.title} (Updated)` } : p,
  );
  await fs.writeFile(productsPath, JSON.stringify(updatedProducts), 'utf8');

  const res3 = await fetch(`${srv.baseUrl}/api/products/amber-bloom`);
  assert.equal(res3.status, 200);
  const afterProductsEdit = await res3.json();
  // reviews.json was not edited, so word vectors must NOT be recomputed; related MUST be recomputed.
  assert.equal(vectorCounts.get(before.id), 2);
  assert.equal(relatedCounts.get(before.id), 3);
  assert.ok(afterProductsEdit.related.some((p) => p.id === candidate.id && p.title.endsWith('(Updated)')));
  assert.deepEqual(
    afterProductsEdit.related,
    computeReferenceRelated(
      updatedProducts.find((p) => p.id === before.id),
      updatedProducts,
      reviews,
    ),
  );
});
