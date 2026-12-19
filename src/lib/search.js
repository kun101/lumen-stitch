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
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;
  let prev = new Array(n + 1);
  let curr = new Array(n + 1);
  for (let j = 0; j <= n; j++) prev[j] = j;
  for (let i = 1; i <= m; i++) {
    curr[0] = i;
    const ca = a.charCodeAt(i - 1);
    for (let j = 1; j <= n; j++) {
      const cost = ca === b.charCodeAt(j - 1) ? 0 : 1;
      const del = prev[j] + 1;
      const ins = curr[j - 1] + 1;
      const sub = prev[j - 1] + cost;
      curr[j] = del < ins ? (del < sub ? del : sub) : (ins < sub ? ins : sub);
    }
    const tmp = prev;
    prev = curr;
    curr = tmp;
  }
  return prev[n];
}

const vocabCache = new WeakMap();

function getVocabulary(products) {
  let words = vocabCache.get(products);
  if (!words) {
    words = [
      ...new Set(
        products
          .flatMap((p) => `${p.title} ${p.artist} ${p.tags.join(' ')} ${p.description}`.toLowerCase().split(/[^a-z]+/))
          .filter((w) => w.length >= 3),
      ),
    ].sort();
    vocabCache.set(products, words);
  }
  return words;
}

// "Did you mean …?" — the closest word from titles, artists, tags and descriptions.
// Ties are broken alphabetically. Returns null when nothing is reasonably close.
export function suggestTerm(query, products) {
  const q = query.trim().toLowerCase();
  if (q.length < 3 || !Array.isArray(products) || products.length === 0) return null;
  const words = getVocabulary(products);
  const maxDistance = Math.max(1, Math.floor(q.length / 3));
  let best = null;
  let bestDistance = Infinity;
  for (const word of words) {
    const lenDiff = Math.abs(word.length - q.length);
    if (lenDiff > maxDistance || lenDiff >= bestDistance) continue;
    const d = levenshtein(q, word);
    if (d < bestDistance) {
      best = word;
      bestDistance = d;
      if (bestDistance === 0) break;
    }
  }
  return bestDistance <= maxDistance ? best : null;
}
