import { test, expect } from '@playwright/test';

function compareAsc(a, b) {
  if (a === b) return 0;
  return a > b ? 1 : -1;
}

function top6NewestSlugs(products) {
  return [...products]
    .sort((a, b) => compareAsc(b.createdAt, a.createdAt) || compareAsc(a.id, b.id))
    .slice(0, 6)
    .map((p) => p.slug);
}

test('shop search syncs URL query on typing, clearing, suggestion click, and combined filters', async ({ page }) => {
  await page.goto('/shop');
  await expect(page.getByTestId('results-count')).toHaveText('36 prints');

  const input = page.getByTestId('search-input');
  await input.click();
  await page.keyboard.type('sea', { delay: 20 });
  await expect(input).toHaveValue('sea');
  await expect(page).toHaveURL(/[?&]q=sea(&|$)/);

  // Combine with style filter and sort and ensure all query params are preserved
  await page.getByTestId('category-geometric').click();
  await page.getByTestId('sort-select').selectOption('price-asc');
  await expect(page).toHaveURL(/q=sea/);
  await expect(page).toHaveURL(/cat=geometric/);
  await expect(page).toHaveURL(/sort=price-asc/);

  // Clear filter and sort, then test zero-result suggestion click
  await page.getByTestId('category-geometric').click();
  await page.getByTestId('sort-select').selectOption('featured');
  await input.fill('lagon');
  await expect(page).toHaveURL(/[?&]q=lagon(&|$)/);
  await expect(page.getByTestId('no-results')).toContainText('lagon');

  const suggestion = page.getByTestId('search-suggestion');
  await expect(suggestion).toHaveText('lagoon');
  await suggestion.click();

  await expect(input).toHaveValue('lagoon');
  await expect(page).toHaveURL(/[?&]q=lagoon(&|$)/);
  await expect(page.getByTestId('product-grid')).toBeVisible();
  expect(await page.getByTestId('product-card').count()).toBeGreaterThan(0);

  // Clearing input removes q from URL and restores all 36 cards
  await input.fill('');
  await expect(input).toHaveValue('');
  await expect(page).not.toHaveURL(/[?&]q=/);
  await expect(page.getByTestId('results-count')).toHaveText('36 prints');
  await expect(page.getByTestId('product-card')).toHaveCount(36);
});

test('shop search input syncs with browser back and forward navigation', async ({ page }) => {
  await page.goto('/shop');
  await expect(page.getByTestId('results-count')).toHaveText('36 prints');

  await page.goto('/shop?q=amber');
  const input = page.getByTestId('search-input');
  await expect(input).toHaveValue('amber');
  await expect(page.getByTestId('product-card').first()).toHaveAttribute('data-slug', 'amber-bloom');

  await page.goto('/shop?q=lagoon');
  await expect(input).toHaveValue('lagoon');

  await page.goBack();
  await expect(page).toHaveURL(/\/shop\?q=amber$/);
  await expect(input).toHaveValue('amber');
  await expect(page.getByTestId('product-card').first()).toHaveAttribute('data-slug', 'amber-bloom');

  await page.goBack();
  await expect(page).toHaveURL(/\/shop$/);
  await expect(input).toHaveValue('');
  await expect(page.getByTestId('results-count')).toHaveText('36 prints');

  await page.goForward();
  await expect(page).toHaveURL(/\/shop\?q=amber$/);
  await expect(input).toHaveValue('amber');
});

test('rapid same-tick category and sort updates preserve all URL parameters', async ({ page }) => {
  await page.goto('/shop?q=sea');
  await expect(page.getByTestId('search-input')).toHaveValue('sea');

  await page.evaluate(() => {
    document.querySelector('[data-testid="category-geometric"]').click();
    const sel = document.querySelector('[data-testid="sort-select"]');
    sel.value = 'price-asc';
    sel.dispatchEvent(new Event('change', { bubbles: true }));
  });

  await expect(page).toHaveURL(/q=sea/);
  await expect(page).toHaveURL(/cat=geometric/);
  await expect(page).toHaveURL(/sort=price-asc/);
});

test('New badge parity across Home, Shop, and Product related cards', async ({ page, request }) => {
  const res = await request.get('/api/products');
  expect(res.ok()).toBeTruthy();
  const { products } = await res.json();
  const newestSet = new Set(top6NewestSlugs(products));

  const collectBadgeMap = async (selector) =>
    page.locator(selector).evaluateAll((cards) =>
      cards.map((card) => ({
        slug: card.getAttribute('data-slug'),
        hasNew: card.querySelector('.badge-new')?.textContent?.trim() === 'New',
      })),
    );

  // Home page new arrivals section (8 cards, top 6 have New badge)
  await page.goto('/');
  await expect(page.getByTestId('new-arrivals').getByTestId('product-card')).toHaveCount(8);
  const homeCards = await collectBadgeMap('[data-testid="new-arrivals"] [data-testid="product-card"]');
  for (const card of homeCards) {
    expect(card.hasNew).toBe(newestSet.has(card.slug));
  }

  // Shop page (all 36 cards)
  await page.goto('/shop');
  await expect(page.getByTestId('product-card')).toHaveCount(36);
  const shopCards = await collectBadgeMap('[data-testid="product-grid"] [data-testid="product-card"]');
  for (const card of shopCards) {
    expect(card.hasNew).toBe(newestSet.has(card.slug));
  }

  // Product detail page related cards
  await page.goto('/product/amber-bloom');
  const relatedCardsLocator = page.getByTestId('related-products').getByTestId('product-card');
  await expect(relatedCardsLocator.first()).toBeVisible();
  const relatedCards = await collectBadgeMap('[data-testid="related-products"] [data-testid="product-card"]');
  expect(relatedCards.length).toBeGreaterThan(0);
  for (const card of relatedCards) {
    expect(card.hasNew).toBe(newestSet.has(card.slug));
  }
});
