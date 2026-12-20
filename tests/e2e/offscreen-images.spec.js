import { test, expect } from '@playwright/test';

test('home page deprioritizes below-the-fold images, applies content-visibility, and loads on scroll', async ({ page }) => {
  await page.setViewportSize({ width: 412, height: 823 });
  await page.goto('/');
  await expect(page.getByTestId('hero')).toBeVisible();

  // Above-the-fold hero stays high priority
  const heroImg = page.locator('[data-testid="hero"] img.hero-bg');
  await expect(heroImg).toHaveAttribute('fetchpriority', 'high');

  // Below-the-fold images have fetchpriority="low"
  const carouselImg = page.locator('[data-testid="featured-carousel"] img.carousel-image');
  await expect(carouselImg).toHaveCount(1);
  await expect(carouselImg).toHaveAttribute('fetchpriority', 'low');

  const categoryImgs = page.locator('.category-tile img');
  await expect(categoryImgs).toHaveCount(3);
  for (let i = 0; i < 3; i++) {
    await expect(categoryImgs.nth(i)).toHaveAttribute('fetchpriority', 'low');
  }

  const newArrivalImgs = page.locator('[data-testid="new-arrivals"] [data-testid="product-image"]');
  await expect(newArrivalImgs).toHaveCount(8);
  await expect(newArrivalImgs.first()).toHaveAttribute('fetchpriority', 'low');

  const avatarImgs = page.locator('.testimonial-avatar');
  await expect(avatarImgs.first()).toHaveAttribute('fetchpriority', 'low');

  // content-visibility: auto is applied to .section, .category-tile, and .product-card
  const sectionVisibility = await page.locator('.section').first().evaluate((el) => getComputedStyle(el).contentVisibility);
  expect(sectionVisibility).toBe('auto');

  const tileVisibility = await page.locator('.category-tile').first().evaluate((el) => getComputedStyle(el).contentVisibility);
  expect(tileVisibility).toBe('auto');

  const cardVisibility = await page.locator('.product-card').first().evaluate((el) => getComputedStyle(el).contentVisibility);
  expect(cardVisibility).toBe('auto');

  // Scrolling offscreen sections into view loads images cleanly and triggers .reveal
  const lastAvatar = avatarImgs.last();
  await lastAvatar.scrollIntoViewIfNeeded();
  await expect.poll(
    () => lastAvatar.evaluate((el) => el.complete && el.naturalWidth > 0),
    { timeout: 10_000 },
  ).toBe(true);

  const lastTestimonial = page.locator('.testimonial.reveal').last();
  await expect(lastTestimonial).toHaveClass(/is-visible/);
});

test('shop page applies content-visibility and fetchpriority="low" to product cards and loads on scroll', async ({ page }) => {
  await page.setViewportSize({ width: 412, height: 823 });
  await page.goto('/shop');
  await expect(page.getByTestId('product-card')).toHaveCount(36);

  const firstCard = page.getByTestId('product-card').first();
  const cardVisibility = await firstCard.evaluate((el) => getComputedStyle(el).contentVisibility);
  expect(cardVisibility).toBe('auto');

  const firstImg = firstCard.getByTestId('product-image');
  await expect(firstImg).toHaveAttribute('fetchpriority', 'low');
  await expect(firstImg).toHaveAttribute('loading', 'lazy');

  const lastCard = page.getByTestId('product-card').last();
  const lastImg = lastCard.getByTestId('product-image');
  await expect(lastImg).toHaveAttribute('fetchpriority', 'low');

  // Scroll the last card into view and verify it loads cleanly and reveals
  await lastCard.scrollIntoViewIfNeeded();
  await expect.poll(
    () => lastImg.evaluate((el) => el.complete && el.naturalWidth > 0),
    { timeout: 10_000 },
  ).toBe(true);
  await expect(lastCard).toHaveClass(/is-visible/);
});

test('product page keeps main artwork high priority and deprioritizes room preview and related cards', async ({ page }) => {
  await page.setViewportSize({ width: 412, height: 823 });
  await page.goto('/product/amber-bloom');

  const mainImg = page.locator('.product-main-image');
  await expect(mainImg).toBeVisible();
  await expect(mainImg).toHaveAttribute('fetchpriority', 'high');

  const roomPreview = page.getByTestId('room-preview');
  const roomBg = roomPreview.locator('img.room-bg');
  const roomArtwork = roomPreview.locator('.room-frame img');
  await expect(roomBg).toHaveAttribute('fetchpriority', 'low');
  await expect(roomArtwork).toHaveAttribute('fetchpriority', 'low');

  const relatedImg = page.locator('[data-testid="related-products"] [data-testid="product-image"]').first();
  await expect(relatedImg).toHaveAttribute('fetchpriority', 'low');

  // Scroll room preview into view and verify both images load cleanly
  await roomPreview.scrollIntoViewIfNeeded();
  await expect.poll(
    () => roomBg.evaluate((el) => el.complete && el.naturalWidth > 0),
    { timeout: 10_000 },
  ).toBe(true);
  await expect.poll(
    () => roomArtwork.evaluate((el) => el.complete && el.naturalWidth > 0),
    { timeout: 10_000 },
  ).toBe(true);
});
