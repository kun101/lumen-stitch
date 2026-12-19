import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

const DIST_IMAGES = path.resolve('dist/images');

test('build generates responsive WebP variants in dist/images while preserving PNG masters', async ({ request }) => {
  const expectedFiles = [
    'hero-800w.webp',
    'hero-1600w.webp',
    'hero-2400w.webp',
    'hero.png',
    'room-800w.webp',
    'room-1600w.webp',
    'room.png',
    'logo-72w.webp',
    'logo.png',
    'avatars/t1-112w.webp',
    'avatars/t1.png',
    'products/amber-bloom-400w.webp',
    'products/amber-bloom-800w.webp',
    'products/amber-bloom-1200w.webp',
    'products/amber-bloom.png',
  ];

  for (const rel of expectedFiles) {
    const fullPath = path.join(DIST_IMAGES, rel);
    expect(fs.existsSync(fullPath), `Missing ${rel} in dist/images`).toBe(true);
  }

  const webpRes = await request.get('/images/hero-800w.webp');
  expect(webpRes.ok()).toBe(true);
  expect(webpRes.headers()['content-type']).toContain('image/webp');

  const pngRes = await request.get('/images/hero.png');
  expect(pngRes.ok()).toBe(true);
  expect(pngRes.headers()['content-type']).toContain('image/png');
});

test('home page preloads hero WebP, renders discoverable hero img, and defers offscreen images', async ({ page }) => {
  await page.setViewportSize({ width: 412, height: 823 });
  const requestedImages = [];
  page.on('request', (req) => {
    if (req.resourceType() === 'image') requestedImages.push(req.url());
  });

  await page.goto('/');
  await expect(page.getByTestId('hero')).toBeVisible();

  // index.html hero preload link
  const preload = page.locator('head link[rel="preload"][as="image"]');
  await expect(preload).toHaveCount(1);
  await expect(preload).toHaveAttribute('imagesrcset', /hero-800w\.webp 800w/);
  await expect(preload).toHaveAttribute('fetchpriority', 'high');

  // Header logo attributes
  const logo = page.locator('.brand-logo');
  await expect(logo).toHaveAttribute('width', '36');
  await expect(logo).toHaveAttribute('height', '36');
  await expect(logo).toHaveAttribute('srcset', /logo-72w\.webp 72w/);

  // Hero discoverable img
  const heroImg = page.locator('[data-testid="hero"] img.hero-bg');
  await expect(heroImg).toBeVisible();
  await expect(heroImg).toHaveAttribute('fetchpriority', 'high');
  await expect(heroImg).toHaveAttribute('decoding', 'sync');
  await expect(heroImg).toHaveAttribute('width', '2400');
  await expect(heroImg).toHaveAttribute('height', '1300');
  await expect(heroImg).toHaveAttribute('srcset', /hero-800w\.webp 800w/);

  // Only the active carousel slide mounts an img
  await expect(page.locator('[data-testid="featured-carousel"] img')).toHaveCount(1);

  // Category tiles, new arrival cards, and avatars are lazy-loaded with dimensions and WebP srcset
  const cardImgs = page.locator('[data-testid="new-arrivals"] [data-testid="product-image"]');
  await expect(cardImgs).toHaveCount(8);
  await expect(cardImgs.first()).toHaveAttribute('loading', 'lazy');
  await expect(cardImgs.first()).toHaveAttribute('decoding', 'async');
  await expect(cardImgs.first()).toHaveAttribute('width', '1200');
  await expect(cardImgs.first()).toHaveAttribute('height', '1200');
  await expect(cardImgs.first()).toHaveAttribute('srcset', /-400w\.webp 400w/);

  const avatarImg = page.locator('.testimonial-avatar').first();
  await expect(avatarImg).toHaveAttribute('loading', 'lazy');
  await expect(avatarImg).toHaveAttribute('width', '56');
  await expect(avatarImg).toHaveAttribute('height', '56');
  await expect(avatarImg).toHaveAttribute('srcset', /-112w\.webp 112w/);

  // Offscreen avatars should not have been fetched on initial mobile viewport load
  const avatarRequests = requestedImages.filter((u) => u.includes('/images/avatars/'));
  expect(avatarRequests).toHaveLength(0);
});

test('shop page lazy-loads offscreen product cards in WebP', async ({ page }) => {
  await page.setViewportSize({ width: 412, height: 823 });
  const requestedProducts = [];
  page.on('request', (req) => {
    if (req.url().includes('/images/products/')) requestedProducts.push(req.url());
  });

  await page.goto('/shop');
  await expect(page.getByTestId('product-card')).toHaveCount(36);
  await page.waitForLoadState('networkidle');

  // Native loading="lazy" defers far-offscreen cards (Chromium's lazy-load viewport margin
  // varies by connection/shell between 1250px and 2500px, so some cards below the fold preload,
  // but the full 36-card catalogue must not be eagerly downloaded at initial mobile viewport).
  expect(requestedProducts.length).toBeGreaterThan(0);
  expect(requestedProducts.length).toBeLessThan(24);
  const lastCardImg = page.getByTestId('product-card').last().getByTestId('product-image');
  await expect(lastCardImg).toHaveAttribute('loading', 'lazy');
  expect(await lastCardImg.evaluate((el) => el.complete && el.naturalWidth > 0)).toBe(false);
  for (const url of requestedProducts) {
    expect(url).toMatch(/\.webp$/);
  }
});

test('product page prioritizes main artwork and lazy-loads room preview', async ({ page }) => {
  await page.setViewportSize({ width: 412, height: 823 });
  const requestedImages = [];
  page.on('request', (req) => {
    if (req.resourceType() === 'image') requestedImages.push(req.url());
  });

  await page.goto('/product/amber-bloom');
  const mainImg = page.locator('.product-main-image');
  await expect(mainImg).toBeVisible();
  await expect(mainImg).toHaveAttribute('fetchpriority', 'high');
  await expect(mainImg).toHaveAttribute('width', '1200');
  await expect(mainImg).toHaveAttribute('height', '1200');
  await expect(mainImg).toHaveAttribute('srcset', /amber-bloom-400w\.webp 400w/);

  // Room preview uses lazy-loaded img instead of CSS background
  const roomPreview = page.getByTestId('room-preview');
  const bgImage = await roomPreview.evaluate((el) => getComputedStyle(el).backgroundImage);
  expect(bgImage).toBe('none');

  const roomBg = roomPreview.locator('img.room-bg');
  await expect(roomBg).toHaveAttribute('loading', 'lazy');
  await expect(roomBg).toHaveAttribute('decoding', 'async');
  await expect(roomBg).toHaveAttribute('srcset', /room-800w\.webp 800w/);

  const roomArtwork = roomPreview.locator('.room-frame img');
  await expect(roomArtwork).toHaveAttribute('loading', 'lazy');
  await expect(roomArtwork).toHaveAttribute('srcset', /amber-bloom-400w\.webp 400w/);

  // Every image requested on initial load (including any preloaded within Chromium's
  // native loading="lazy" viewport margin) must be a responsive WebP variant, never PNG.
  const localImages = requestedImages.filter((u) => u.includes('/images/'));
  expect(localImages.length).toBeGreaterThan(0);
  for (const url of localImages) {
    expect(url).toMatch(/\.webp$/);
  }
});
