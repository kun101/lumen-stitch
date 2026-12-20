import { test, expect } from '@playwright/test';

test('home page reveals .reveal elements on scroll', async ({ page }) => {
  await page.goto('/');
  const newArrivals = page.getByTestId('new-arrivals').getByTestId('product-card');
  await expect(newArrivals).toHaveCount(8);

  await newArrivals.first().scrollIntoViewIfNeeded();
  await expect(newArrivals.first()).toHaveClass(/is-visible/);

  const testimonials = page.getByTestId('testimonials').locator('.reveal');
  await expect(testimonials.first()).toBeVisible();
  await testimonials.first().scrollIntoViewIfNeeded();
  await expect(testimonials.first()).toHaveClass(/is-visible/);
});

test('shop page reveals .reveal product cards initially and after filtering/sorting', async ({ page }) => {
  await page.goto('/shop');
  await expect(page.getByTestId('results-count')).toHaveText('36 prints');

  const firstCard = page.getByTestId('product-grid').getByTestId('product-card').first();
  await expect(firstCard).toHaveClass(/is-visible/);

  // Filter by search query and ensure newly filtered cards are revealed.
  await page.getByTestId('search-input').fill('lagoon');
  await expect(page.getByTestId('results-count')).not.toHaveText('36 prints');
  const filteredCards = page.getByTestId('product-grid').getByTestId('product-card');
  const filteredCount = await filteredCards.count();
  expect(filteredCount).toBeGreaterThan(0);
  await expect(filteredCards.first()).toHaveClass(/is-visible/);

  // Clear search, filter by category, and sort.
  await page.getByTestId('search-input').fill('');
  await expect(page.getByTestId('results-count')).toHaveText('36 prints');
  await page.getByTestId('category-abstract').click();
  await expect(page.getByTestId('category-abstract')).toBeChecked();
  await expect(page.getByTestId('results-count')).not.toHaveText('36 prints');
  await page.getByTestId('sort-select').selectOption('newest');
  await expect(page.getByTestId('sort-select')).toHaveValue('newest');
  await expect(page.getByTestId('product-grid').getByTestId('product-card').first()).toHaveClass(/is-visible/);
});

test('product page reveals newly mounted reviews after clicking Show all reviews', async ({ page }) => {
  await page.goto('/product/amber-bloom');
  await expect(page.getByTestId('product-title')).toHaveText('Amber Bloom');

  const reviewItems = page.getByTestId('review-list').getByTestId('review-item');
  await expect(reviewItems).toHaveCount(5);

  await reviewItems.first().scrollIntoViewIfNeeded();
  await expect(reviewItems.first()).toHaveClass(/is-visible/);

  const showAllBtn = page.getByTestId('show-all-reviews');
  await showAllBtn.click();
  await expect(showAllBtn).toBeHidden();

  const expandedCount = await reviewItems.count();
  expect(expandedCount).toBeGreaterThan(5);

  // Scroll to a newly mounted review below the initial 5 and verify it becomes visible.
  const tenthReview = reviewItems.nth(9);
  await tenthReview.scrollIntoViewIfNeeded();
  await expect(tenthReview).toHaveClass(/is-visible/);

  // Scroll to the last review and verify it becomes visible as well.
  const lastReview = reviewItems.last();
  await lastReview.scrollIntoViewIfNeeded();
  await expect(lastReview).toHaveClass(/is-visible/);
});
