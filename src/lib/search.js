function compareAsc(a, b) {
  if (a === b) return 0;
  return a > b ? 1 : -1;
}

export const PRICE_RANGES = {
  any: { label: 'Any price', test: () => true },
  'under-40': { label: 'Under $40', test: (p) => p.prices.A4 < 40 },
  '40-60': { label: '$40 – $60', test: (p) => p.prices.A4 >= 40 && p.prices.A4 <= 60 },
  'over-60': { label: 'Over $60', test: (p) => p.prices.A4 > 60 },
};

export const SORT_OPTIONS = {
  featured: 'Featured',
  newest: 'Newest',
  'price-asc': 'Price: low to high',
  'price-desc': 'Price: high to low',
  rating: 'Top rated',
};

export function matchesQuery(product, query) {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  return (
    product.title.toLowerCase().includes(q) ||
    product.artist.toLowerCase().includes(q) ||
    product.description.toLowerCase().includes(q) ||
    product.tags.some((t) => t.toLowerCase().includes(q))
  );
}

export function sortProducts(list, sort) {
  const copy = [...list];
  switch (sort) {
    case 'newest':
      return copy.sort((a, b) => compareAsc(b.createdAt, a.createdAt) || compareAsc(a.id, b.id));
    case 'price-asc':
      return copy.sort((a, b) => compareAsc(a.prices.A4, b.prices.A4) || compareAsc(a.id, b.id));
    case 'price-desc':
      return copy.sort((a, b) => compareAsc(b.prices.A4, a.prices.A4) || compareAsc(a.id, b.id));
    case 'rating':
      return copy.sort(
        (a, b) => compareAsc(b.rating, a.rating) || compareAsc(b.reviewCount, a.reviewCount) || compareAsc(a.id, b.id),
      );
    default:
      return copy.sort((a, b) => compareAsc(a.featured ? 0 : 1, b.featured ? 0 : 1) || compareAsc(a.id, b.id));
  }
}

function levenshtein(a, b) {
  const dp = [];
  for (let i = 0; i <= a.length; i++) {
    dp.push([]);
    for (let j = 0; j <= b.length; j++) dp[i].push(i === 0 ? j : j === 0 ? i : 0);
  }
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
  }
  return dp[a.length][b.length];
}

// "Did you mean …?" — the closest word from titles, artists, tags and descriptions.
// Ties are broken alphabetically. Returns null when nothing is reasonably close.
export function suggestTerm(query, products) {
  const q = query.trim().toLowerCase();
  if (q.length < 3) return null;
  const words = [
    ...new Set(
      products
        .flatMap((p) => `${p.title} ${p.artist} ${p.tags.join(' ')} ${p.description}`.toLowerCase().split(/[^a-z]+/))
        .filter((w) => w.length >= 3),
    ),
  ].sort();
  let best = null;
  let bestDistance = Infinity;
  for (const word of words) {
    const d = levenshtein(q, word);
    if (d < bestDistance) {
      best = word;
      bestDistance = d;
    }
  }
  return bestDistance <= Math.max(1, Math.floor(q.length / 3)) ? best : null;
}
