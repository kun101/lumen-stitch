import { test, expect } from '@playwright/test';

test('promo banner renders immediately on initial load without waiting 600ms', async ({ page }) => {
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  const banner = page.getByTestId('promo-banner');
  await expect(banner).toBeVisible({ timeout: 500 });
  await expect(banner).toHaveAttribute('role', 'region');
  await expect(banner).toHaveAttribute('aria-label', 'Promotion');
  await expect(banner).toContainText('LUMEN10');
});

test('dismissing promo banner persists in localStorage across reloads', async ({ page }) => {
  await page.goto('/');
  const banner = page.getByTestId('promo-banner');
  await expect(banner).toBeVisible();

  await page.getByTestId('promo-dismiss').click();
  await expect(banner).toHaveCount(0);

  const dismissed = await page.evaluate(() => localStorage.getItem('lumen-promo-dismissed'));
  expect(dismissed).toBe('1');

  await page.reload();
  await page.waitForTimeout(800);
  await expect(banner).toHaveCount(0);
});

test('promo banner hides safely when config.promo is absent', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (err) => errors.push(err.message));

  await page.route('**/api/config', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        currency: 'USD',
        freeShippingThreshold: 100,
        shippingFlatRate: 8,
        hero: {
          title: 'Art that slows the room down',
          subtitle: 'Archival generative prints from independent artists, printed to order on cotton rag paper.',
          image: '/images/hero.png',
          cta: 'Shop the collection',
        },
      }),
    });
  });

  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(page.getByTestId('promo-banner')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('promo banner works when localStorage access throws', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (err) => errors.push(err.message));

  await page.addInitScript(() => {
    const blocked = () => {
      throw new DOMException('Storage blocked', 'SecurityError');
    };
    Object.defineProperty(window, 'localStorage', {
      configurable: true,
      get() {
        return {
          getItem: blocked,
          setItem: blocked,
          removeItem: blocked,
          clear: blocked,
        };
      },
    });
  });

  await page.goto('/');
  const banner = page.getByTestId('promo-banner');
  await expect(banner).toBeVisible();

  await page.getByTestId('promo-dismiss').click();
  await expect(banner).toHaveCount(0);
  expect(errors).toEqual([]);
});

for (const route of ['/', '/shop', '/product/amber-bloom']) {
  test(`near-zero CLS on ${route} with promo banner visible`, async ({ page }) => {
    await page.addInitScript(() => {
      window.__cls = 0;
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) {
          if (!entry.hadRecentInput) {
            window.__cls += entry.value;
          }
        }
      }).observe({ type: 'layout-shift', buffered: true });
    });

    await page.goto(route, { waitUntil: 'load' });
    await expect(page.getByTestId('promo-banner')).toBeVisible();
    await page.waitForTimeout(800);

    const cls = await page.evaluate(() => window.__cls);
    expect(cls).toBeLessThan(0.01);
  });
}
