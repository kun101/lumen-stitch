import { test, expect } from '@playwright/test';

test('initial HTML does not include synchronous vendor script tags', async ({ request }) => {
  for (const path of ['/', '/shop', '/product/amber-bloom']) {
    const res = await request.get(path);
    expect(res.ok()).toBeTruthy();
    const html = await res.text();
    expect(html).not.toMatch(/<script[^>]+src=["']\/vendor\/analytics\.js["']/i);
    expect(html).not.toMatch(/<script[^>]+src=["']\/vendor\/chat-widget\.js["']/i);
  }
});

test('analytics records page_view, add_to_cart, and purchase events including queued early calls', async ({ page }) => {
  const collected = [];
  await page.route('**/api/collect', async (route) => {
    const raw = route.request().postData();
    if (raw) {
      collected.push(JSON.parse(raw));
    }
    await route.continue();
  });

  // Delay analytics.js so add_to_cart fires before window.pulse is ready and must queue.
  let releaseAnalytics;
  const analyticsGate = new Promise((resolve) => {
    releaseAnalytics = resolve;
  });
  await page.route('**/vendor/analytics.js', async (route) => {
    await analyticsGate;
    await route.continue();
  });

  await page.goto('/product/amber-bloom');
  await expect(page.getByTestId('product-title')).toHaveText('Amber Bloom');

  // Trigger add_to_cart while analytics.js is still blocked.
  await page.getByTestId('size-A3').click();
  await page.getByTestId('add-to-cart').click();
  await expect(page.getByTestId('cart-count')).toHaveText('1');

  // Verify the event was queued on window.pulseQueue before the SDK loaded.
  const queueLength = await page.evaluate(() => (Array.isArray(window.pulseQueue) ? window.pulseQueue.length : 0));
  expect(queueLength).toBeGreaterThanOrEqual(1);

  // Release analytics.js and verify page_view + queued add_to_cart are delivered.
  releaseAnalytics();
  await expect.poll(() => collected.map((e) => e.type)).toEqual(
    expect.arrayContaining(['page_view', 'add_to_cart']),
  );

  // Navigate to cart and complete checkout to verify purchase tracking.
  await page.getByTestId('cart-link').click();
  await expect(page.getByTestId('cart-line')).toHaveCount(1);
  await page.getByTestId('checkout-button').click();
  await expect(page.getByTestId('order-id')).toHaveText(/^LP-\d{6}$/);

  await expect.poll(() => collected.map((e) => e.type)).toEqual(
    expect.arrayContaining(['page_view', 'add_to_cart', 'purchase']),
  );

  const addToCartEvent = collected.find((e) => e.type === 'add_to_cart');
  expect(addToCartEvent?.props).toMatchObject({ size: 'A3', quantity: 1 });

  const purchaseEvent = collected.find((e) => e.type === 'purchase');
  expect(purchaseEvent?.props?.orderId).toMatch(/^LP-\d{6}$/);
  expect(purchaseEvent?.props?.total).toBeGreaterThan(0);
});

test('chat widget mounts asynchronously and opens the chat dialog', async ({ page }) => {
  await page.goto('/');
  const launcher = page.getByTestId('chat-launcher');
  await expect(launcher).toBeVisible();
  await expect(launcher).toHaveAttribute('aria-expanded', 'false');

  await launcher.click();
  await expect(launcher).toHaveAttribute('aria-expanded', 'true');

  const dialog = page.getByRole('dialog', { name: /Chat with Lumen Prints/i });
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText('Hi! How can we help?');
});
