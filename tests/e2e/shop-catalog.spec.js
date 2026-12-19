import { test, expect } from '@playwright/test';

function compareAsc(a, b) {
  if (a === b) return 0;
  return a > b ? 1 : -1;
}

function expectedSlugs(products, sort) {
  const copy = [...products];
  switch (sort) {
    case 'newest':
      copy.sort((a, b) => compareAsc(b.createdAt, a.createdAt) || compareAsc(a.id, b.id));
      break;
    case 'price-asc':
      copy.sort((a, b) => compareAsc(a.prices.A4, b.prices.A4) || compareAsc(a.id, b.id));
      break;
    case 'price-desc':
      copy.sort((a, b) => compareAsc(b.prices.A4, a.prices.A4) || compareAsc(a.id, b.id));
      break;
    case 'rating':
      copy.sort((a, b) => compareAsc(b.rating, a.rating) || compareAsc(b.reviewCount, a.reviewCount) || compareAsc(a.id, b.id));
      break;
    default:
      copy.sort((a, b) => compareAsc(a.featured ? 0 : 1, b.featured ? 0 : 1) || compareAsc(a.id, b.id));
      break;
  }
  return copy.map((p) => p.slug);
}

test('shop search filters and restores the catalogue', async ({ page }) => {
  await page.goto('/shop');
  await expect(page.getByTestId('results-count')).toHaveText('36 prints');

  const input = page.getByTestId('search-input');
  await input.fill('amber');
  await expect(page.getByTestId('product-card').first()).toHaveAttribute('data-slug', 'amber-bloom');
  const filteredCount = await page.getByTestId('product-card').count();
  expect(filteredCount).toBeGreaterThan(0);
  expect(filteredCount).toBeLessThan(36);

  await input.fill('');
  await expect(page.getByTestId('results-count')).toHaveText('36 prints');
  await expect(page.getByTestId('product-card')).toHaveCount(36);
});

test('shop supports all 5 sort modes with exact ordering', async ({ page, request }) => {
  const res = await request.get('/api/products');
  expect(res.ok()).toBeTruthy();
  const { products } = await res.json();

  await page.goto('/shop');
  await expect(page.getByTestId('results-count')).toHaveText('36 prints');

  const sortSelect = page.getByTestId('sort-select');
  for (const mode of ['featured', 'newest', 'price-asc', 'price-desc', 'rating']) {
    await sortSelect.selectOption(mode);
    const actualSlugs = await page
      .getByTestId('product-card')
      .evaluateAll((cards) => cards.map((el) => el.getAttribute('data-slug')));
    expect(actualSlugs).toEqual(expectedSlugs(products, mode));
  }
});

test('shop shows "Did you mean" suggestion on zero-result typos and applies it on click', async ({ page }) => {
  await page.goto('/shop');
  await expect(page.getByTestId('results-count')).toHaveText('36 prints');

  const input = page.getByTestId('search-input');
  await input.fill('lagon');
  await expect(page.getByTestId('no-results')).toBeVisible();
  const suggestion = page.getByTestId('search-suggestion');
  await expect(suggestion).toBeVisible();
  await expect(suggestion).toHaveText('lagoon');

  await suggestion.click();
  await expect(input).toHaveValue('lagoon');
  await expect(page.getByTestId('no-results')).toHaveCount(0);
  expect(await page.getByTestId('product-card').count()).toBeGreaterThan(0);

  await input.fill('zzzzzzz');
  await expect(page.getByTestId('no-results')).toBeVisible();
  await expect(page.getByTestId('search-suggestion')).toHaveCount(0);
});

test('shop marks exactly the 6 newest prints with a "New" badge', async ({ page, request }) => {
  const res = await request.get('/api/products');
  expect(res.ok()).toBeTruthy();
  const { products } = await res.json();
  const top6NewSlugs = expectedSlugs(products, 'newest').slice(0, 6).sort();

  await page.goto('/shop');
  await expect(page.getByTestId('results-count')).toHaveText('36 prints');

  const newBadgeSlugs = await page
    .getByTestId('product-card')
    .evaluateAll((cards) =>
      cards
        .filter((card) => card.querySelector('.badge-new')?.textContent?.trim() === 'New')
        .map((card) => card.getAttribute('data-slug')),
    );
  expect(newBadgeSlugs.sort()).toEqual(top6NewSlugs);
});
