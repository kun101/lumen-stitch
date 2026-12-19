import { test, expect } from '@playwright/test';

test('/shop does not request /api/testimonials and loads config and products', async ({ page }) => {
  const apiRequests = [];
  page.on('request', (req) => {
    const { pathname } = new URL(req.url());
    if (pathname.startsWith('/api/')) apiRequests.push(pathname);
  });

  await page.goto('/shop');
  await expect(page.getByTestId('results-count')).toHaveText('36 prints');
  expect(apiRequests).toContain('/api/config');
  expect(apiRequests).toContain('/api/products');
  expect(apiRequests).not.toContain('/api/testimonials');
});

test('/product/amber-bloom starts /api/products/amber-bloom before /api/products completes and does not request /api/testimonials', async ({ page }) => {
  const apiRequests = [];
  let releaseProducts;
  const productsHeld = new Promise((resolve) => {
    releaseProducts = resolve;
  });
  let sawProductDetailRequest = false;
  let productDetailStartedBeforeProductsCompleted = false;

  await page.route('**/api/products', async (route) => {
    apiRequests.push('/api/products');
    await productsHeld;
    await route.continue();
  });

  await page.route('**/api/products/amber-bloom', async (route) => {
    apiRequests.push('/api/products/amber-bloom');
    sawProductDetailRequest = true;
    productDetailStartedBeforeProductsCompleted = true;
    releaseProducts();
    await route.continue();
  });

  page.on('request', (req) => {
    const { pathname } = new URL(req.url());
    if (pathname === '/api/config' || pathname === '/api/testimonials') {
      apiRequests.push(pathname);
    }
  });

  await page.goto('/product/amber-bloom');
  await expect(page.getByTestId('product-title')).toHaveText('Amber Bloom');

  expect(sawProductDetailRequest).toBe(true);
  expect(productDetailStartedBeforeProductsCompleted).toBe(true);
  expect(apiRequests).toContain('/api/config');
  expect(apiRequests).toContain('/api/products');
  expect(apiRequests).not.toContain('/api/testimonials');
});

test('navigating from /shop to / fetches /api/testimonials once and caches it on repeat visits', async ({ page }) => {
  let testimonialRequests = 0;
  page.on('request', (req) => {
    const { pathname } = new URL(req.url());
    if (pathname === '/api/testimonials') testimonialRequests += 1;
  });

  await page.goto('/shop');
  await expect(page.getByTestId('results-count')).toHaveText('36 prints');
  expect(testimonialRequests).toBe(0);

  await page.getByRole('link', { name: 'Home', exact: true }).click();
  await expect(page.getByTestId('testimonials').locator('.testimonial')).toHaveCount(6);
  expect(testimonialRequests).toBe(1);

  await page.getByRole('link', { name: 'Shop', exact: true }).click();
  await expect(page.getByTestId('results-count')).toHaveText('36 prints');

  await page.getByRole('link', { name: 'Home', exact: true }).click();
  await expect(page.getByTestId('testimonials').locator('.testimonial')).toHaveCount(6);
  expect(testimonialRequests).toBe(1);
});
