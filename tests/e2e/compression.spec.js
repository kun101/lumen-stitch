import { test, expect } from '@playwright/test';

async function getBuiltAssetPaths(request) {
  const htmlRes = await request.get('/', {
    headers: { 'Accept-Encoding': 'identity' },
  });
  expect(htmlRes.ok()).toBeTruthy();
  const html = await htmlRes.text();

  const jsMatch = html.match(/src="(\/assets\/[^"]+\.js)"/);
  const cssMatch = html.match(/href="(\/assets\/[^"]+\.css)"/);
  expect(jsMatch, 'Expected built JS asset reference in index.html').toBeTruthy();
  expect(cssMatch, 'Expected built CSS asset reference in index.html').toBeTruthy();

  return { jsPath: jsMatch[1], cssPath: cssMatch[1] };
}

test('serves precompressed Brotli and gzip for HTML, JS, and CSS with Vary header', async ({ request }) => {
  const { jsPath, cssPath } = await getBuiltAssetPaths(request);

  const targets = [
    { path: '/', contentType: /text\/html/i },
    { path: jsPath, contentType: /javascript/i },
    { path: cssPath, contentType: /text\/css/i },
  ];

  for (const target of targets) {
    const brRes = await request.get(target.path, {
      headers: { 'Accept-Encoding': 'br' },
    });
    expect(brRes.ok()).toBeTruthy();
    expect(brRes.headers()['content-encoding']).toBe('br');
    expect(brRes.headers()['content-type']).toMatch(target.contentType);
    expect(brRes.headers()['vary']).toMatch(/accept-encoding/i);
    expect(Number(brRes.headers()['content-length'])).toBeGreaterThan(0);

    const gzRes = await request.get(target.path, {
      headers: { 'Accept-Encoding': 'gzip' },
    });
    expect(gzRes.ok()).toBeTruthy();
    expect(gzRes.headers()['content-encoding']).toBe('gzip');
    expect(gzRes.headers()['content-type']).toMatch(target.contentType);
    expect(gzRes.headers()['vary']).toMatch(/accept-encoding/i);
    expect(Number(gzRes.headers()['content-length'])).toBeGreaterThan(0);

    const idRes = await request.get(target.path, {
      headers: { 'Accept-Encoding': 'identity' },
    });
    expect(idRes.ok()).toBeTruthy();
    expect(idRes.headers()['content-encoding']).toBeUndefined();
    expect(idRes.headers()['content-type']).toMatch(target.contentType);
    expect(idRes.headers()['vary']).toMatch(/accept-encoding/i);

    // Compressed wire sizes should be smaller than identity payload
    const idLen = Number(idRes.headers()['content-length']);
    expect(Number(brRes.headers()['content-length'])).toBeLessThan(idLen);
    expect(Number(gzRes.headers()['content-length'])).toBeLessThan(idLen);

    // Decompressed contents must match exactly
    const [brText, gzText, idText] = await Promise.all([brRes.text(), gzRes.text(), idRes.text()]);
    expect(brText).toBe(idText);
    expect(gzText).toBe(idText);
  }
});

test('dynamically compresses /api/products JSON with Brotli and gzip while preserving payload', async ({ request }) => {
  const [brRes, gzRes, idRes] = await Promise.all([
    request.get('/api/products', { headers: { 'Accept-Encoding': 'br' } }),
    request.get('/api/products', { headers: { 'Accept-Encoding': 'gzip' } }),
    request.get('/api/products', { headers: { 'Accept-Encoding': 'identity' } }),
  ]);

  expect(brRes.ok()).toBeTruthy();
  expect(brRes.headers()['content-encoding']).toBe('br');
  expect(brRes.headers()['content-type']).toMatch(/application\/json/i);
  expect(brRes.headers()['vary']).toMatch(/accept-encoding/i);

  expect(gzRes.ok()).toBeTruthy();
  expect(gzRes.headers()['content-encoding']).toBe('gzip');
  expect(gzRes.headers()['content-type']).toMatch(/application\/json/i);
  expect(gzRes.headers()['vary']).toMatch(/accept-encoding/i);

  expect(idRes.ok()).toBeTruthy();
  expect(idRes.headers()['content-encoding']).toBeUndefined();
  expect(idRes.headers()['content-type']).toMatch(/application\/json/i);
  expect(idRes.headers()['vary']).toMatch(/accept-encoding/i);

  const brLen = Number(brRes.headers()['content-length']);
  const gzLen = Number(gzRes.headers()['content-length']);
  const idLen = Number(idRes.headers()['content-length']);

  expect(idLen).toBeGreaterThan(1_000_000);
  expect(brLen).toBeLessThan(100_000);
  expect(gzLen).toBeLessThan(150_000);

  const [brBody, gzBody, idBody] = await Promise.all([brRes.json(), gzRes.json(), idRes.json()]);
  expect(brBody).toEqual(idBody);
  expect(gzBody).toEqual(idBody);
});

test('skips compression for PNG images, 204 responses, and small JSON payloads', async ({ request }) => {
  const imgRes = await request.get('/images/hero.png', {
    headers: { 'Accept-Encoding': 'gzip, deflate, br' },
  });
  expect(imgRes.ok()).toBeTruthy();
  expect(imgRes.headers()['content-encoding']).toBeUndefined();
  expect(imgRes.headers()['content-type']).toMatch(/image\/png/i);

  const collectRes = await request.post('/api/collect', {
    headers: { 'Accept-Encoding': 'gzip, deflate, br', 'Content-Type': 'application/json' },
    data: JSON.stringify({ type: 'page_view', path: '/' }),
  });
  expect(collectRes.status()).toBe(204);
  expect(collectRes.headers()['content-encoding']).toBeUndefined();

  const configRes = await request.get('/api/config', {
    headers: { 'Accept-Encoding': 'gzip, deflate, br' },
  });
  expect(configRes.ok()).toBeTruthy();
  expect(configRes.headers()['content-encoding']).toBeUndefined();
  expect(Number(configRes.headers()['content-length'])).toBeLessThanOrEqual(1024);
});
