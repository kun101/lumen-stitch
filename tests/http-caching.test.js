import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { createApiRouter } from '../server/api.js';
import { createApp } from '../server/app.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REAL_DATA_DIR = path.join(__dirname, '..', 'server', 'data');

async function startServer(app) {
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  return {
    port,
    close: () => new Promise((resolve, reject) => server.close((err) => (err ? reject(err) : resolve()))),
  };
}

function rawRequest(port, reqPath, { method = 'GET', headers = {}, body } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        hostname: '127.0.0.1',
        port,
        path: reqPath,
        method,
        headers,
      },
      (res) => {
        const chunks = [];
        res.on('data', (chunk) => chunks.push(chunk));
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
    if (body !== undefined) {
      req.write(body);
    }
    req.end();
  });
}

async function createTempFixture() {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'lumen-http-cache-'));
  const distDir = path.join(root, 'dist');
  const dataDir = path.join(root, 'data');

  await Promise.all([
    fs.mkdir(path.join(distDir, 'assets'), { recursive: true }),
    fs.mkdir(path.join(distDir, 'images'), { recursive: true }),
    fs.mkdir(path.join(distDir, 'fonts'), { recursive: true }),
    fs.mkdir(path.join(distDir, 'vendor'), { recursive: true }),
    fs.mkdir(path.join(distDir, 'css'), { recursive: true }),
    fs.mkdir(dataDir, { recursive: true }),
  ]);

  // Write sample static assets and precompressed sidecars.
  const bundleJs = 'console.log("hashed bundle v1");'.repeat(40);
  const bundlePath = path.join(distDir, 'assets', 'index-AbCd1234.js');
  await fs.writeFile(bundlePath, bundleJs, 'utf8');
  await fs.writeFile(`${bundlePath}.br`, zlib.brotliCompressSync(Buffer.from(bundleJs)));
  await fs.writeFile(`${bundlePath}.gz`, zlib.gzipSync(Buffer.from(bundleJs)));

  const cssContent = 'body { color: #111; }'.repeat(20);
  const cssPath = path.join(distDir, 'css', 'fonts.css');
  await fs.writeFile(cssPath, cssContent, 'utf8');
  await fs.writeFile(`${cssPath}.br`, zlib.brotliCompressSync(Buffer.from(cssContent)));
  await fs.writeFile(`${cssPath}.gz`, zlib.gzipSync(Buffer.from(cssContent)));

  const vendorJs = 'window.__vendor = true;'.repeat(20);
  const vendorPath = path.join(distDir, 'vendor', 'analytics.js');
  await fs.writeFile(vendorPath, vendorJs, 'utf8');
  await fs.writeFile(`${vendorPath}.br`, zlib.brotliCompressSync(Buffer.from(vendorJs)));
  await fs.writeFile(`${vendorPath}.gz`, zlib.gzipSync(Buffer.from(vendorJs)));

  await fs.writeFile(path.join(distDir, 'images', 'hero.png'), Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  await fs.writeFile(path.join(distDir, 'fonts', 'fraunces.woff2'), Buffer.from('wOF2mockfontdata'));

  const html = '<!doctype html><html><head><title>Lumen</title></head><body><div id="root">v1</div></body></html>';
  const htmlPath = path.join(distDir, 'index.html');
  await fs.writeFile(htmlPath, html, 'utf8');
  await fs.writeFile(`${htmlPath}.br`, zlib.brotliCompressSync(Buffer.from(html)));
  await fs.writeFile(`${htmlPath}.gz`, zlib.gzipSync(Buffer.from(html)));

  for (const name of ['products.json', 'reviews.json', 'testimonials.json']) {
    await fs.copyFile(path.join(REAL_DATA_DIR, name), path.join(dataDir, name));
  }

  return { root, distDir, dataDir, htmlPath };
}

function hasVaryToken(varyHeader, token) {
  return String(varyHeader || '')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .includes(token.toLowerCase());
}

test('hashed /assets/* return immutable Cache-Control, Vary, encoding-specific ETag, and 304 on revalidation', async (t) => {
  const { root, distDir, dataDir } = await createTempFixture();
  t.after(() => fs.rm(root, { recursive: true, force: true }));

  const app = createApp({ distDir, apiRouter: createApiRouter({ dataDir }) });
  const srv = await startServer(app);
  t.after(() => srv.close());

  const assetPath = '/assets/index-AbCd1234.js';

  const brRes = await rawRequest(srv.port, assetPath, { headers: { 'accept-encoding': 'br, gzip' } });
  assert.equal(brRes.status, 200);
  assert.equal(brRes.headers['cache-control'], 'public, max-age=31536000, immutable');
  assert.equal(brRes.headers['content-encoding'], 'br');
  assert.ok(hasVaryToken(brRes.headers.vary, 'Accept-Encoding'));
  assert.ok(brRes.headers.etag);
  assert.ok(brRes.headers['last-modified']);

  const gzRes = await rawRequest(srv.port, assetPath, { headers: { 'accept-encoding': 'gzip' } });
  assert.equal(gzRes.status, 200);
  assert.equal(gzRes.headers['cache-control'], 'public, max-age=31536000, immutable');
  assert.equal(gzRes.headers['content-encoding'], 'gzip');
  assert.ok(hasVaryToken(gzRes.headers.vary, 'Accept-Encoding'));
  assert.ok(gzRes.headers.etag);
  assert.notEqual(gzRes.headers.etag, brRes.headers.etag);

  const rawRes = await rawRequest(srv.port, assetPath, { headers: { 'accept-encoding': 'identity' } });
  assert.equal(rawRes.status, 200);
  assert.equal(rawRes.headers['cache-control'], 'public, max-age=31536000, immutable');
  assert.equal(rawRes.headers['content-encoding'], undefined);
  assert.ok(hasVaryToken(rawRes.headers.vary, 'Accept-Encoding'));
  assert.ok(rawRes.headers.etag);
  assert.notEqual(rawRes.headers.etag, brRes.headers.etag);
  assert.notEqual(rawRes.headers.etag, gzRes.headers.etag);

  // Conditional revalidation by If-None-Match (br)
  const br304 = await rawRequest(srv.port, assetPath, {
    headers: { 'accept-encoding': 'br', 'if-none-match': brRes.headers.etag },
  });
  assert.equal(br304.status, 304);
  assert.equal(br304.body.length, 0);
  assert.equal(br304.headers['cache-control'], 'public, max-age=31536000, immutable');
  assert.equal(br304.headers.etag, brRes.headers.etag);

  // Conditional revalidation by If-Modified-Since (br)
  const brIms304 = await rawRequest(srv.port, assetPath, {
    headers: { 'accept-encoding': 'br', 'if-modified-since': brRes.headers['last-modified'] },
  });
  assert.equal(brIms304.status, 304);
  assert.equal(brIms304.body.length, 0);
});

test('unhashed /images/*, /fonts/*, /vendor/*, and /css/* return 86400s Cache-Control, ETag, Last-Modified, and 304', async (t) => {
  const { root, distDir, dataDir } = await createTempFixture();
  t.after(() => fs.rm(root, { recursive: true, force: true }));

  const app = createApp({ distDir, apiRouter: createApiRouter({ dataDir }) });
  const srv = await startServer(app);
  t.after(() => srv.close());

  for (const staticPath of ['/images/hero.png', '/fonts/fraunces.woff2', '/vendor/analytics.js', '/css/fonts.css']) {
    const res = await rawRequest(srv.port, staticPath, { headers: { 'accept-encoding': 'br, gzip' } });
    assert.equal(res.status, 200, `Expected 200 for ${staticPath}`);
    assert.equal(res.headers['cache-control'], 'public, max-age=86400', `Wrong Cache-Control for ${staticPath}`);
    assert.ok(res.headers.etag, `Missing ETag for ${staticPath}`);
    assert.ok(res.headers['last-modified'], `Missing Last-Modified for ${staticPath}`);

    const reval = await rawRequest(srv.port, staticPath, {
      headers: { 'accept-encoding': 'br, gzip', 'if-none-match': res.headers.etag },
    });
    assert.equal(reval.status, 304, `Expected 304 for ${staticPath}`);
    assert.equal(reval.body.length, 0, `Expected empty body on 304 for ${staticPath}`);
    assert.equal(reval.headers['cache-control'], 'public, max-age=86400');
  }
});

test('SPA HTML routes return no-cache, Vary: Accept-Encoding, encoding-specific ETag, 304, and invalidate on rebuild', async (t) => {
  const { root, distDir, dataDir, htmlPath } = await createTempFixture();
  t.after(() => fs.rm(root, { recursive: true, force: true }));

  const app = createApp({ distDir, apiRouter: createApiRouter({ dataDir }) });
  const srv = await startServer(app);
  t.after(() => srv.close());

  for (const route of ['/', '/shop', '/product/amber-bloom']) {
    const brRes = await rawRequest(srv.port, route, { headers: { 'accept-encoding': 'br, gzip' } });
    assert.equal(brRes.status, 200);
    assert.equal(brRes.headers['cache-control'], 'no-cache');
    assert.equal(brRes.headers['content-encoding'], 'br');
    assert.ok(hasVaryToken(brRes.headers.vary, 'Accept-Encoding'));
    assert.ok(brRes.headers.etag);

    const gzRes = await rawRequest(srv.port, route, { headers: { 'accept-encoding': 'gzip' } });
    assert.equal(gzRes.status, 200);
    assert.equal(gzRes.headers['cache-control'], 'no-cache');
    assert.equal(gzRes.headers['content-encoding'], 'gzip');
    assert.notEqual(gzRes.headers.etag, brRes.headers.etag);

    const rawRes = await rawRequest(srv.port, route, { headers: { 'accept-encoding': 'identity' } });
    assert.equal(rawRes.status, 200);
    assert.equal(rawRes.headers['cache-control'], 'no-cache');
    assert.equal(rawRes.headers['content-encoding'], undefined);
    assert.notEqual(rawRes.headers.etag, brRes.headers.etag);

    const br304 = await rawRequest(srv.port, route, {
      headers: { 'accept-encoding': 'br, gzip', 'if-none-match': brRes.headers.etag },
    });
    assert.equal(br304.status, 304);
    assert.equal(br304.body.length, 0);
    assert.equal(br304.headers['cache-control'], 'no-cache');
    assert.ok(hasVaryToken(br304.headers.vary, 'Accept-Encoding'));
  }

  // Update index.html and its .br sidecar on disk (simulating a new build) -> must return 200 with new ETag.
  const before = await rawRequest(srv.port, '/', { headers: { 'accept-encoding': 'br' } });
  const updatedHtml = '<!doctype html><html><head><title>Lumen v2</title></head><body><div id="root">v2</div></body></html>';
  await fs.writeFile(htmlPath, updatedHtml, 'utf8');
  await fs.writeFile(`${htmlPath}.br`, zlib.brotliCompressSync(Buffer.from(updatedHtml)));

  const after = await rawRequest(srv.port, '/', {
    headers: { 'accept-encoding': 'br', 'if-none-match': before.headers.etag },
  });
  assert.equal(after.status, 200);
  assert.notEqual(after.headers.etag, before.headers.etag);
  assert.equal(zlib.brotliDecompressSync(after.body).toString('utf8'), updatedHtml);
});

test('read-only GET/HEAD /api/* return no-cache, ETag, preserved Vary, 304, and invalidate on reviews.json edits', async (t) => {
  const { root, distDir, dataDir } = await createTempFixture();
  t.after(() => fs.rm(root, { recursive: true, force: true }));

  const app = createApp({ distDir, apiRouter: createApiRouter({ dataDir }) });
  const srv = await startServer(app);
  t.after(() => srv.close());

  for (const endpoint of ['/api/config', '/api/products', '/api/products/amber-bloom', '/api/testimonials']) {
    const res = await rawRequest(srv.port, endpoint, { headers: { 'accept-encoding': 'br, gzip' } });
    assert.equal(res.status, 200, `Expected 200 for ${endpoint}`);
    assert.equal(res.headers['cache-control'], 'no-cache', `Expected no-cache for ${endpoint}`);
    assert.ok(res.headers.etag, `Expected ETag for ${endpoint}`);

    const reval = await rawRequest(srv.port, endpoint, {
      headers: { 'accept-encoding': 'br, gzip', 'if-none-match': res.headers.etag },
    });
    assert.equal(reval.status, 304, `Expected 304 for ${endpoint}`);
    assert.equal(reval.body.length, 0, `Expected 0 body bytes on 304 for ${endpoint}`);
    assert.equal(reval.headers['cache-control'], 'no-cache');
    assert.equal(reval.headers.etag, res.headers.etag);

    const headRes = await rawRequest(srv.port, endpoint, {
      method: 'HEAD',
      headers: { 'accept-encoding': 'br, gzip' },
    });
    assert.equal(headRes.status, 200);
    assert.equal(headRes.body.length, 0);
    assert.equal(headRes.headers['cache-control'], 'no-cache');
    assert.equal(headRes.headers.etag, res.headers.etag);
  }

  // Verify Vary: X-Fields and Accept-Encoding are both preserved on /api/products, and ETags differ by encoding.
  const prodBr = await rawRequest(srv.port, '/api/products', { headers: { 'accept-encoding': 'br' } });
  const prodGz = await rawRequest(srv.port, '/api/products', { headers: { 'accept-encoding': 'gzip' } });
  const prodRaw = await rawRequest(srv.port, '/api/products', { headers: { 'accept-encoding': 'identity' } });
  assert.equal(prodBr.headers['content-encoding'], 'br');
  assert.equal(prodGz.headers['content-encoding'], 'gzip');
  assert.equal(prodRaw.headers['content-encoding'], undefined);
  assert.ok(hasVaryToken(prodBr.headers.vary, 'X-Fields'));
  assert.ok(hasVaryToken(prodBr.headers.vary, 'Accept-Encoding'));
  assert.notEqual(prodBr.headers.etag, prodGz.headers.etag);
  assert.notEqual(prodBr.headers.etag, prodRaw.headers.etag);

  // Sending br ETag with Accept-Encoding: gzip must return 200 (encoding-specific ETag).
  const crossEnc = await rawRequest(srv.port, '/api/products', {
    headers: { 'accept-encoding': 'gzip', 'if-none-match': prodBr.headers.etag },
  });
  assert.equal(crossEnc.status, 200);
  assert.equal(crossEnc.headers['content-encoding'], 'gzip');

  // On-disk edit to reviews.json must immediately return 200 with a new ETag and updated payload.
  const detailBefore = await rawRequest(srv.port, '/api/products/amber-bloom', {
    headers: { 'accept-encoding': 'br' },
  });
  const detailJson = JSON.parse(zlib.brotliDecompressSync(detailBefore.body).toString('utf8'));

  const reviewsPath = path.join(dataDir, 'reviews.json');
  const reviews = JSON.parse(await fs.readFile(reviewsPath, 'utf8'));
  reviews.push({
    id: 'r-etag-invalidation-test',
    productId: detailJson.id,
    author: 'Support QA',
    rating: 5,
    title: 'Fresh review',
    body: 'Must invalidate HTTP ETag immediately.',
    createdAt: '2099-03-01T00:00:00.000Z',
  });
  await fs.writeFile(reviewsPath, JSON.stringify(reviews), 'utf8');

  const detailAfter = await rawRequest(srv.port, '/api/products/amber-bloom', {
    headers: { 'accept-encoding': 'br', 'if-none-match': detailBefore.headers.etag },
  });
  assert.equal(detailAfter.status, 200);
  assert.notEqual(detailAfter.headers.etag, detailBefore.headers.etag);
  const updatedJson = JSON.parse(zlib.brotliDecompressSync(detailAfter.body).toString('utf8'));
  assert.equal(updatedJson.reviewCount, detailJson.reviewCount + 1);
  assert.equal(updatedJson.reviews[0].id, 'r-etag-invalidation-test');
});

test('POST mutation routes and 4xx/5xx error responses return Cache-Control: no-store', async (t) => {
  const { root, distDir, dataDir } = await createTempFixture();
  t.after(() => fs.rm(root, { recursive: true, force: true }));

  const app = createApp({ distDir, apiRouter: createApiRouter({ dataDir }) });
  const srv = await startServer(app);
  t.after(() => srv.close());

  const newsletter = await rawRequest(srv.port, '/api/newsletter', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: 'cache-test@lumen.test' }),
  });
  assert.equal(newsletter.status, 200);
  assert.equal(newsletter.headers['cache-control'], 'no-store');

  const newsletterBad = await rawRequest(srv.port, '/api/newsletter', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: 'invalid' }),
  });
  assert.equal(newsletterBad.status, 400);
  assert.equal(newsletterBad.headers['cache-control'], 'no-store');

  const checkout = await rawRequest(srv.port, '/api/checkout', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ items: [{ productId: 'p01', size: 'A4', quantity: 1 }] }),
  });
  assert.equal(checkout.status, 200);
  assert.equal(checkout.headers['cache-control'], 'no-store');

  const collect = await rawRequest(srv.port, '/api/collect', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ event: 'page_view', path: '/' }),
  });
  assert.equal(collect.status, 204);
  assert.equal(collect.headers['cache-control'], 'no-store');

  const missingProduct = await rawRequest(srv.port, '/api/products/not-a-real-print');
  assert.equal(missingProduct.status, 404);
  assert.equal(missingProduct.headers['cache-control'], 'no-store');

  const missingApi = await rawRequest(srv.port, '/api/does-not-exist');
  assert.equal(missingApi.status, 404);
  assert.equal(missingApi.headers['cache-control'], 'no-store');
});
