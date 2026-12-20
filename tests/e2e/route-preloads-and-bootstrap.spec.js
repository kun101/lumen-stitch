import fs from 'node:fs';
import path from 'node:path';
import { test, expect } from '@playwright/test';
import { escapeJsonForHtml } from '../../server/compression.js';

test.describe('route-aware HTML preloads, modulepreloads, and inline bootstrap', () => {
  test('/ preloads hero WebP and Home lazy chunk, with inline config bootstrap and no-cache ETag revalidation', async ({ request }) => {
    const res = await request.get('/', { headers: { 'Accept-Encoding': 'identity' } });
    expect(res.ok()).toBe(true);
    expect(res.headers()['cache-control']).toBe('no-cache');
    expect(res.headers()['vary']).toMatch(/accept-encoding/i);
    expect(res.headers()['etag']).toBeTruthy();

    const revalRes = await request.get('/', {
      headers: { 'Accept-Encoding': 'identity', 'If-None-Match': res.headers()['etag'] },
    });
    expect(revalRes.status()).toBe(304);
    expect(revalRes.headers()['cache-control']).toBe('no-cache');

    const html = await res.text();
    const imagePreloads = html.match(/<link\s+rel="preload"\s+as="image"[^>]*>/g) || [];
    expect(imagePreloads).toHaveLength(1);
    expect(imagePreloads[0]).toContain('href="/images/hero-800w.webp"');
    expect(imagePreloads[0]).toContain('imagesrcset="/images/hero-800w.webp 800w, /images/hero-1200w.webp 1200w, /images/hero-1600w.webp 1600w, /images/hero-2400w.webp 2400w"');
    expect(imagePreloads[0]).toContain('imagesizes="100vw"');
    expect(imagePreloads[0]).toContain('fetchpriority="high"');

    expect(html).toMatch(/<link rel="modulepreload" crossorigin href="\/assets\/Home-[^"]+\.js" \/>/);
    expect(html).not.toMatch(/<link rel="modulepreload"[^>]+Product-[^"]+\.js/);
    expect(html).not.toMatch(/<link rel="modulepreload"[^>]+Shop-[^"]+\.js/);

    const bootstrapMatch = html.match(/<script id="__LUMEN_BOOTSTRAP__" type="application\/json">([\s\S]*?)<\/script>/);
    expect(bootstrapMatch).toBeTruthy();
    const bootstrap = JSON.parse(bootstrapMatch[1]);
    expect(bootstrap.config?.hero?.title).toBe('Art that slows the room down');
    expect(bootstrap.product).toBeUndefined();
  });

  test('/product/amber-bloom preloads product WebP and Product chunk (without hero), compresses cleanly, and supports ETag/304', async ({ request }) => {
    const [brRes, gzRes, idRes] = await Promise.all([
      request.get('/product/amber-bloom', { headers: { 'Accept-Encoding': 'br' } }),
      request.get('/product/amber-bloom', { headers: { 'Accept-Encoding': 'gzip' } }),
      request.get('/product/amber-bloom', { headers: { 'Accept-Encoding': 'identity' } }),
    ]);

    expect(brRes.ok()).toBe(true);
    expect(brRes.headers()['content-encoding']).toBe('br');
    expect(brRes.headers()['cache-control']).toBe('no-cache');
    expect(brRes.headers()['vary']).toMatch(/accept-encoding/i);
    expect(brRes.headers()['etag']).toBeTruthy();

    expect(gzRes.ok()).toBe(true);
    expect(gzRes.headers()['content-encoding']).toBe('gzip');
    expect(gzRes.headers()['cache-control']).toBe('no-cache');
    expect(gzRes.headers()['etag']).toBeTruthy();
    expect(gzRes.headers()['etag']).not.toBe(brRes.headers()['etag']);

    expect(idRes.ok()).toBe(true);
    expect(idRes.headers()['content-encoding']).toBeUndefined();
    expect(idRes.headers()['cache-control']).toBe('no-cache');
    expect(idRes.headers()['etag']).toBeTruthy();
    expect(idRes.headers()['etag']).not.toBe(brRes.headers()['etag']);

    const br304 = await request.get('/product/amber-bloom', {
      headers: { 'Accept-Encoding': 'br', 'If-None-Match': brRes.headers()['etag'] },
    });
    expect(br304.status()).toBe(304);
    expect(br304.headers()['cache-control']).toBe('no-cache');

    const [brHtml, gzHtml, html] = await Promise.all([brRes.text(), gzRes.text(), idRes.text()]);
    expect(brHtml).toBe(html);
    expect(gzHtml).toBe(html);

    const imagePreloads = html.match(/<link\s+rel="preload"\s+as="image"[^>]*>/g) || [];
    expect(imagePreloads).toHaveLength(1);
    expect(imagePreloads[0]).toContain('href="/images/products/amber-bloom-800w.webp"');
    expect(imagePreloads[0]).toContain('imagesrcset="/images/products/amber-bloom-400w.webp 400w, /images/products/amber-bloom-640w.webp 640w, /images/products/amber-bloom-800w.webp 800w, /images/products/amber-bloom-1200w.webp 1200w"');
    expect(imagePreloads[0]).toContain('imagesizes="(max-width: 991px) calc(100vw - 104px), 1200px"');
    expect(imagePreloads[0]).toContain('fetchpriority="high"');
    expect(html).not.toContain('hero-800w.webp');

    expect(html).toMatch(/<link rel="modulepreload" crossorigin href="\/assets\/Product-[^"]+\.js" \/>/);
    expect(html).not.toMatch(/<link rel="modulepreload"[^>]+Home-[^"]+\.js/);

    const bootstrapMatch = html.match(/<script id="__LUMEN_BOOTSTRAP__" type="application\/json">([\s\S]*?)<\/script>/);
    expect(bootstrapMatch).toBeTruthy();
    const bootstrap = JSON.parse(bootstrapMatch[1]);
    expect(bootstrap.productSlug).toBe('amber-bloom');
    expect(bootstrap.product?.title).toBe('Amber Bloom');
    expect(bootstrap.product?.reviews?.length).toBeLessThanOrEqual(5);
  });

  test('/shop preloads Shop chunk and has no image preloads', async ({ request }) => {
    const res = await request.get('/shop', { headers: { 'Accept-Encoding': 'identity' } });
    expect(res.ok()).toBe(true);
    const html = await res.text();

    const imagePreloads = html.match(/<link\s+rel="preload"\s+as="image"[^>]*>/g) || [];
    expect(imagePreloads).toHaveLength(0);
    expect(html).not.toContain('hero-800w.webp');
    expect(html).toMatch(/<link rel="modulepreload" crossorigin href="\/assets\/Shop-[^"]+\.js" \/>/);
  });

  test('unknown product slug renders NotFound gracefully without image preload or errors', async ({ page, request }) => {
    const res = await request.get('/product/non-existent-slug', { headers: { 'Accept-Encoding': 'identity' } });
    expect(res.status()).toBe(200);
    const html = await res.text();
    const imagePreloads = html.match(/<link\s+rel="preload"\s+as="image"[^>]*>/g) || [];
    expect(imagePreloads).toHaveLength(0);

    const bootstrapMatch = html.match(/<script id="__LUMEN_BOOTSTRAP__" type="application\/json">([\s\S]*?)<\/script>/);
    expect(bootstrapMatch).toBeTruthy();
    const bootstrap = JSON.parse(bootstrapMatch[1]);
    expect(bootstrap.product).toBeUndefined();

    const errors = [];
    page.on('pageerror', (err) => errors.push(err.message));
    await page.goto('/product/non-existent-slug');
    await expect(page.getByRole('heading', { level: 1 })).toContainText(/not found|404|nothing here/i);
    expect(errors).toEqual([]);
  });

  test('Product chunk remains lightweight and excludes chart.js', () => {
    const assetsDir = path.resolve('dist/assets');
    const files = fs.readdirSync(assetsDir);

    const productJs = files.find((f) => /^Product-.*\.js$/.test(f));
    expect(productJs).toBeTruthy();

    const productCode = fs.readFileSync(path.join(assetsDir, productJs), 'utf8');
    expect(productCode).not.toContain('chart.js');
    expect(Buffer.byteLength(productCode, 'utf8')).toBeLessThan(20_000);
  });

  test('escapeJsonForHtml escapes <, >, &, U+2028, and U+2029 safely', () => {
    const payload = {
      xss: '</script><script>alert("x")</script>',
      amp: 'A & B > C < D',
      sep: 'line\u2028para\u2029end',
    };
    const escaped = escapeJsonForHtml(payload);
    expect(escaped).not.toContain('</script>');
    expect(escaped).not.toContain('<');
    expect(escaped).not.toContain('>');
    expect(escaped).not.toContain('&');
    expect(escaped).not.toContain('\u2028');
    expect(escaped).not.toContain('\u2029');
    expect(escaped).toContain('\\u003c/script\\u003e');
    expect(escaped).toContain('\\u0026');
    expect(escaped).toContain('\\u2028');
    expect(escaped).toContain('\\u2029');
    expect(JSON.parse(escaped)).toEqual(payload);
  });
});
