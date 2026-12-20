import fs from 'node:fs';
import path from 'node:path';
import { test, expect } from '@playwright/test';

test.describe('Product page canvas chart and review optimizations', () => {
  test('Product chunk does not bundle chart.js', () => {
    const assetsDir = path.resolve('dist/assets');
    const files = fs.readdirSync(assetsDir);
    const productJs = files.find((f) => /^Product-.*\.js$/.test(f));
    expect(productJs).toBeTruthy();

    const code = fs.readFileSync(path.join(assetsDir, productJs), 'utf8');
    expect(code).not.toContain('chart.js');
    expect(code).not.toContain('LineController');
    expect(code).not.toContain('CategoryScale');
  });

  test('show-all-reviews renders all 155 reviews with content-visibility: auto and reveal support', async ({ page }) => {
    await page.goto('/product/amber-bloom');
    await expect(page.getByTestId('product-title')).toHaveText('Amber Bloom');

    // Initially shows 5 reviews
    await expect(page.getByTestId('review-item')).toHaveCount(5);

    // Click show-all-reviews and confirm all 155 reviews mount
    await page.getByTestId('show-all-reviews').click();
    const reviewItems = page.getByTestId('review-item');
    await expect(reviewItems).toHaveCount(155);

    // Confirm .review computes content-visibility: auto
    const contentVisibility = await reviewItems.first().evaluate(
      (el) => getComputedStyle(el).contentVisibility,
    );
    expect(contentVisibility).toBe('auto');

    // Confirm last review formats its date and reveals when scrolled into view
    const lastReview = reviewItems.last();
    await lastReview.scrollIntoViewIfNeeded();
    await expect(lastReview).toHaveClass(/is-visible/);
    const lastTime = lastReview.locator('time');
    await expect(lastTime).toHaveAttribute('title', /^[A-Z][a-z]+ \d{1,2}, \d{4}$/);
    await expect(lastTime).toHaveText(/(ago|in )/);
  });

  test('PriceHistory canvas redraws cleanly on viewport resize', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto('/product/amber-bloom');
    const canvas = page.locator('[data-testid="price-chart"] canvas');
    await expect(canvas).toBeVisible();

    const initialWidth = await canvas.evaluate((el) => el.width);
    expect(initialWidth).toBeGreaterThan(0);

    await page.setViewportSize({ width: 412, height: 823 });
    await expect.poll(async () => canvas.evaluate((el) => el.width)).not.toBe(initialWidth);

    const paintedAfterResize = await canvas.evaluate((el) => {
      const ctx = el.getContext('2d');
      if (!ctx || el.width === 0 || el.height === 0) return false;
      const { data } = ctx.getImageData(0, 0, el.width, el.height);
      for (let i = 3; i < data.length; i += 4) {
        if (data[i] !== 0) return true;
      }
      return false;
    });
    expect(paintedAfterResize).toBe(true);
  });
});
