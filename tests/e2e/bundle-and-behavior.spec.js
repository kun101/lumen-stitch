import fs from 'node:fs';
import path from 'node:path';
import { test, expect } from '@playwright/test';
import { isNewArrival, longDate, shortDate, timeAgo } from '../../src/lib/format.js';
import { sortProducts, suggestTerm } from '../../src/lib/search.js';

test.describe('format.js date and arrival helpers', () => {
  test('shortDate and longDate format YYYY-MM-DD in English without timezone shift', () => {
    expect(shortDate('2026-06-01')).toBe('Jun 1');
    expect(shortDate('2026-09-07')).toBe('Sep 7');
    expect(shortDate('2026-12-25')).toBe('Dec 25');

    expect(longDate('2026-06-25')).toBe('June 25, 2026');
    expect(longDate('2026-11-04')).toBe('November 4, 2026');
  });

  test('timeAgo produces Moment-compatible English relative strings', () => {
    const now = new Date(2026, 11, 19, 12, 0, 0).getTime();
    expect(timeAgo(new Date(now - 20_000), now)).toBe('a few seconds ago');
    expect(timeAgo(new Date(now - 50_000), now)).toBe('a minute ago');
    expect(timeAgo(new Date(now - 5 * 60_000), now)).toBe('5 minutes ago');
    expect(timeAgo(new Date(now - 55 * 60_000), now)).toBe('an hour ago');
    expect(timeAgo(new Date(now - 3 * 3_600_000), now)).toBe('3 hours ago');
    expect(timeAgo(new Date(now - 24 * 3_600_000), now)).toBe('a day ago');
    expect(timeAgo(new Date(now - 5 * 86_400_000), now)).toBe('5 days ago');
    expect(timeAgo('2026-11-19', now)).toBe('a month ago');
    expect(timeAgo('2026-08-19', now)).toBe('4 months ago');
    expect(timeAgo('2025-12-19', now)).toBe('a year ago');
    expect(timeAgo('2023-12-19', now)).toBe('3 years ago');
    expect(timeAgo(new Date(now + 2 * 60_000), now)).toBe('in 2 minutes');
  });

  test('isNewArrival picks top 6 newest with ascending id tie-break', () => {
    const products = [
      { id: 'p07', createdAt: '2026-10-01' },
      { id: 'p02', createdAt: '2026-10-01' },
      { id: 'p06', createdAt: '2026-10-01' },
      { id: 'p05', createdAt: '2026-10-01' },
      { id: 'p04', createdAt: '2026-10-01' },
      { id: 'p03', createdAt: '2026-10-01' },
      { id: 'p01', createdAt: '2026-10-01' },
    ];
    expect(isNewArrival(products[6], products)).toBe(true); // p01
    expect(isNewArrival(products[0], products)).toBe(false); // p07 loses tie-break
  });
});

test.describe('search.js sorting, tie-breaking, and suggestions', () => {
  const sample = [
    { id: 'p03', title: 'Calm Sea', artist: 'B', description: 'calm water', tags: ['ocean'], featured: false, createdAt: '2026-10-01', prices: { A4: 30 }, rating: 4.5, reviewCount: 10 },
    { id: 'p01', title: 'Warm Sun', artist: 'A', description: 'warm glow', tags: ['sunset'], featured: true, createdAt: '2026-10-01', prices: { A4: 30 }, rating: 4.5, reviewCount: 25 },
    { id: 'p02', title: 'Cool Fog', artist: 'C', description: 'cool mist', tags: ['mist'], featured: true, createdAt: '2026-11-01', prices: { A4: 50 }, rating: 4.5, reviewCount: 25 },
    { id: 'p04', title: 'Deep Sky', artist: 'D', description: 'deep blue', tags: ['sky'], featured: false, createdAt: '2026-09-01', prices: { A4: 20 }, rating: 4.9, reviewCount: 5 },
  ];

  test('sortProducts preserves exact tie-breaking without mutating input', () => {
    const before = sample.map((p) => p.id);
    expect(sortProducts(sample, 'featured').map((p) => p.id)).toEqual(['p01', 'p02', 'p03', 'p04']);
    expect(sortProducts(sample, 'newest').map((p) => p.id)).toEqual(['p02', 'p01', 'p03', 'p04']);
    expect(sortProducts(sample, 'price-asc').map((p) => p.id)).toEqual(['p04', 'p01', 'p03', 'p02']);
    expect(sortProducts(sample, 'price-desc').map((p) => p.id)).toEqual(['p02', 'p01', 'p03', 'p04']);
    expect(sortProducts(sample, 'rating').map((p) => p.id)).toEqual(['p04', 'p01', 'p02', 'p03']);
    expect(sample.map((p) => p.id)).toEqual(before);
  });

  test('suggestTerm breaks distance ties alphabetically', () => {
    const tieProducts = [
      { title: 'cat', artist: 'bat', tags: ['hat'], description: 'mat' },
    ];
    expect(suggestTerm('rat', tieProducts)).toBe('bat');
    expect(suggestTerm('xy', tieProducts)).toBeNull();
    expect(suggestTerm('zzzzzz', tieProducts)).toBeNull();
  });
});

test.describe('PriceHistory chart, lazy routes, and bundle hygiene', () => {
  test('Product page renders PriceHistory chart canvas and formatted review dates', async ({ page }) => {
    await page.goto('/product/amber-bloom');
    await expect(page.getByTestId('product-title')).toHaveText('Amber Bloom');

    const canvas = page.locator('[data-testid="price-chart"] canvas');
    await expect(canvas).toBeVisible();

    const painted = await canvas.evaluate((el) => {
      const ctx = el.getContext('2d');
      if (!ctx || el.width === 0 || el.height === 0) return false;
      const { data } = ctx.getImageData(0, 0, el.width, el.height);
      for (let i = 3; i < data.length; i += 4) {
        if (data[i] !== 0) return true;
      }
      return false;
    });
    expect(painted).toBe(true);

    const firstReviewTime = page.locator('[data-testid="review-item"] time').first();
    await expect(firstReviewTime).toHaveAttribute('title', /^[A-Z][a-z]+ \d{1,2}, \d{4}$/);
    await expect(firstReviewTime).toHaveText(/(ago|in )/);
  });

  test('dist/assets has lazy route chunks and no heavy libraries in entry bundle', () => {
    const assetsDir = path.resolve('dist/assets');
    const files = fs.readdirSync(assetsDir);

    const entryJs = files.find((f) => /^index-.*\.js$/.test(f));
    const entryCss = files.find((f) => /^index-.*\.css$/.test(f));
    expect(entryJs).toBeTruthy();
    expect(entryCss).toBeTruthy();

    expect(files.some((f) => /^Home-.*\.js$/.test(f))).toBe(true);
    expect(files.some((f) => /^Shop-.*\.js$/.test(f))).toBe(true);
    expect(files.some((f) => /^Product-.*\.js$/.test(f))).toBe(true);
    expect(files.some((f) => /^Cart-.*\.js$/.test(f))).toBe(true);

    const entryCode = fs.readFileSync(path.join(assetsDir, entryJs), 'utf8');
    expect(entryCode).not.toContain('core-js');
    expect(entryCode).not.toContain('moment');
    expect(entryCode).not.toContain('lodash');
    expect(entryCode).not.toContain('chart.js');
  });
});
