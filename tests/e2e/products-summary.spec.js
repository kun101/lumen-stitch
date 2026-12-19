import { test, expect } from '@playwright/test';

const REQUIRED_SUMMARY_FIELDS = [
  'id',
  'slug',
  'title',
  'artist',
  'category',
  'description',
  'tags',
  'prices',
  'sizes',
  'edition',
  'image',
  'imageWidth',
  'imageHeight',
  'featured',
  'createdAt',
  'rating',
  'reviewCount',
];

test('GET /api/products?fields=summary omits reviews and priceHistory, stays under 35 KB, and matches full catalogue ratings and order', async ({ request }) => {
  const [fullRes, summaryRes, unknownFieldsRes] = await Promise.all([
    request.get('/api/products', { headers: { 'Accept-Encoding': 'identity' } }),
    request.get('/api/products?fields=summary', { headers: { 'Accept-Encoding': 'identity' } }),
    request.get('/api/products?fields=full', { headers: { 'Accept-Encoding': 'identity' } }),
  ]);

  expect(fullRes.ok()).toBeTruthy();
  expect(summaryRes.ok()).toBeTruthy();
  expect(unknownFieldsRes.ok()).toBeTruthy();

  const summaryRawBytes = Buffer.byteLength(await summaryRes.text(), 'utf8');
  expect(summaryRawBytes).toBeLessThan(35_000);

  const [fullBody, summaryBody, unknownFieldsBody] = await Promise.all([
    fullRes.json(),
    summaryRes.json(),
    unknownFieldsRes.json(),
  ]);

  expect(fullBody.total).toBe(36);
  expect(summaryBody.total).toBe(36);
  expect(summaryBody.products).toHaveLength(36);
  expect(unknownFieldsBody).toEqual(fullBody);

  for (let i = 0; i < fullBody.products.length; i += 1) {
    const full = fullBody.products[i];
    const summary = summaryBody.products[i];

    expect(full).toHaveProperty('reviews');
    expect(full).toHaveProperty('priceHistory');
    expect(summary).not.toHaveProperty('reviews');
    expect(summary).not.toHaveProperty('priceHistory');

    for (const field of REQUIRED_SUMMARY_FIELDS) {
      expect(summary).toHaveProperty(field);
      expect(summary[field]).toEqual(full[field]);
    }
  }
});

test('GET /api/products?fields=summary preserves filtering and sorting', async ({ request }) => {
  const [fullRes, summaryRes] = await Promise.all([
    request.get('/api/products?category=abstract&sort=rating'),
    request.get('/api/products?fields=summary&category=abstract&sort=rating'),
  ]);

  expect(fullRes.ok()).toBeTruthy();
  expect(summaryRes.ok()).toBeTruthy();

  const [fullBody, summaryBody] = await Promise.all([fullRes.json(), summaryRes.json()]);
  expect(summaryBody.total).toBe(fullBody.total);
  expect(summaryBody.products.map((p) => p.id)).toEqual(fullBody.products.map((p) => p.id));
  expect(summaryBody.products.map((p) => ({ rating: p.rating, reviewCount: p.reviewCount }))).toEqual(
    fullBody.products.map((p) => ({ rating: p.rating, reviewCount: p.reviewCount })),
  );
  for (const product of summaryBody.products) {
    expect(product).not.toHaveProperty('reviews');
    expect(product).not.toHaveProperty('priceHistory');
  }
});

test('storefront fetches summary catalogue payload while product detail still renders reviews and price history', async ({ page }) => {
  const catalogueResponsePromise = page.waitForResponse(
    (res) => new URL(res.url()).pathname === '/api/products' && res.status() === 200,
  );

  await page.goto('/shop');
  const catalogueRes = await catalogueResponsePromise;
  const catalogueText = await catalogueRes.text();
  const catalogueBody = JSON.parse(catalogueText);

  expect(Buffer.byteLength(catalogueText, 'utf8')).toBeLessThan(35_000);
  expect(catalogueBody.total).toBe(36);
  expect(catalogueBody.products[0]).not.toHaveProperty('reviews');
  expect(catalogueBody.products[0]).not.toHaveProperty('priceHistory');
  await expect(page.getByTestId('results-count')).toHaveText('36 prints');

  await page.goto('/product/amber-bloom');
  await expect(page.getByTestId('product-title')).toHaveText('Amber Bloom');
  await expect(page.getByTestId('price-chart')).toBeVisible();
  await expect(page.getByTestId('review-item').first()).toBeVisible();
});
