let cachedBootstrap;

function readBootstrap() {
  if (cachedBootstrap !== undefined) return cachedBootstrap;
  if (typeof document === 'undefined') {
    cachedBootstrap = null;
    return cachedBootstrap;
  }
  const el = document.getElementById('__LUMEN_BOOTSTRAP__');
  if (!el || !el.textContent) {
    cachedBootstrap = null;
    return cachedBootstrap;
  }
  try {
    cachedBootstrap = JSON.parse(el.textContent);
  } catch {
    cachedBootstrap = null;
  }
  return cachedBootstrap;
}

export function getBootstrappedConfig() {
  const data = readBootstrap();
  return data && typeof data.config === 'object' && data.config !== null ? data.config : null;
}

export function consumeBootstrappedProduct(slug) {
  const data = readBootstrap();
  if (!data || data.productSlug !== slug || !data.product) {
    return undefined;
  }
  const product = data.product;
  // Consume once so subsequent client-side visits fetch fresh data.
  data.product = null;
  data.productSlug = null;
  return product;
}
