import { test, expect } from '@playwright/test';

const ROUTES = ['/', '/shop', '/product/amber-bloom', '/cart'];

for (const route of ROUTES) {
  test(`zero icon webfont requests and visible inline SVG icons on ${route}`, async ({ page }) => {
    const iconFontRequests = [];
    page.on('request', (req) => {
      const url = req.url();
      if (/\.woff2?(\?|$)/i.test(url) && /fa-|fontawesome/i.test(url)) {
        iconFontRequests.push(url);
      }
    });

    await page.goto(route);
    await page.waitForLoadState('networkidle');

    expect(iconFontRequests).toEqual([]);

    // Confirm at least one visible inline SVG icon is rendered inside an <i> wrapper on the page.
    const svgs = page.locator('i[aria-hidden="true"] svg');
    const count = await svgs.count();
    expect(count).toBeGreaterThan(0);

    const firstVisible = svgs.first();
    await expect(firstVisible).toBeVisible();
    const box = await firstVisible.boundingBox();
    expect(box).not.toBeNull();
    expect(box.width).toBeGreaterThan(0);
    expect(box.height).toBeGreaterThan(0);
  });
}
