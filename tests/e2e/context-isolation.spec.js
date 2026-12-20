import path from 'node:path';
import { test, expect } from '@playwright/test';
import { createServer } from 'vite';

const MOCK_CONFIG = {
  promo: { text: 'Free shipping over $100 with code', code: 'LUMEN10' },
  hero: { title: 'Test Hero', subtitle: 'Test Subtitle', cta: 'Shop now', image: '/images/hero.png' },
  freeShippingThreshold: 100,
  shippingFlatRate: 8,
};

const MOCK_PRODUCTS = Array.from({ length: 8 }, (_, idx) => ({
  id: `p-${idx + 1}`,
  slug: idx === 0 ? 'amber-bloom' : `print-${idx + 1}`,
  title: idx === 0 ? 'Amber Bloom' : `Print ${idx + 1}`,
  artist: 'Test Artist',
  category: idx % 2 === 0 ? 'abstract' : 'geometric',
  featured: idx < 3,
  description: `Description for print ${idx + 1}`,
  image: '/images/logo.png',
  imageWidth: 1200,
  imageHeight: 1200,
  prices: { A4: 35, A3: 55, A2: 85 },
  sizes: ['A4', 'A3', 'A2'],
  rating: 4.8,
  reviewCount: 2,
  createdAt: `2026-01-0${idx + 1}T00:00:00.000Z`,
}));

const MOCK_PRODUCT_DETAIL = {
  ...MOCK_PRODUCTS[0],
  edition: { size: 100, sold: 42 },
  priceHistory: [
    { date: '2026-01-01', price: 35 },
    { date: '2026-02-01', price: 35 },
  ],
  reviews: [
    {
      id: 'r-1',
      author: 'Alex',
      rating: 5,
      title: 'Great print',
      body: 'Looks lovely.',
      verified: true,
      size: 'A4',
      helpful: 2,
      createdAt: '2026-01-10T00:00:00.000Z',
    },
  ],
  related: MOCK_PRODUCTS.slice(1, 5),
};

function createIsolationHarnessPlugin() {
  const htmlPath = '/__context-isolation__.html';
  const entryPath = '/__context-isolation-entry__.jsx';
  const resolvedEntry = path.resolve(process.cwd(), '__context-isolation-entry__.jsx');

  const entryCode = `
import React, { memo, useState } from 'react';
import ReactDOM from 'react-dom/client';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { AppProvider, useCatalog } from '/src/context/AppContext.jsx';
import Header from '/src/components/Header.jsx';
import PromoBanner from '/src/components/PromoBanner.jsx';
import ProductCard from '/src/components/ProductCard.jsx';
import Toast from '/src/components/Toast.jsx';
import Home from '/src/pages/Home.jsx';
import Product from '/src/pages/Product.jsx';

window.__renders = {};
window.__isProductCardMemo = ProductCard.$$typeof === Symbol.for('react.memo');
window.__resetRenders = () => {
  window.__renders = {};
};

function trackComponent(id, Component) {
  function Tracked(props) {
    window.__renders[id] = (window.__renders[id] || 0) + 1;
    return Component(props);
  }
  Tracked.displayName = \`Tracked(\${id})\`;
  return Tracked;
}

const TrackedPromoBanner = trackComponent('PromoBanner', PromoBanner);
const TrackedHeader = trackComponent('Header', Header);
const TrackedProduct = trackComponent('Product', Product);
const TrackedToast = trackComponent('Toast', Toast);
const TrackedProductCard = memo(trackComponent('MemoProductCard', ProductCard.type));

function CatalogSpy() {
  const { products } = useCatalog();
  window.__renders.CatalogSpy = (window.__renders.CatalogSpy || 0) + 1;
  return <span data-testid="catalog-spy">{products.length}</span>;
}

function MemoCardHarness() {
  const [tick, setTick] = useState(0);
  const { products } = useCatalog();
  return (
    <div>
      <button type="button" data-testid="rerender-parent" onClick={() => setTick((t) => t + 1)}>
        Tick {tick}
      </button>
      {products[0] && <TrackedProductCard product={products[0]} />}
    </div>
  );
}

const initialRoute = new URLSearchParams(window.location.search).get('route') || '/';

function HarnessApp() {
  return (
    <MemoryRouter initialEntries={[initialRoute]}>
      <AppProvider>
        <TrackedPromoBanner />
        <TrackedHeader />
        <CatalogSpy />
        <MemoCardHarness />
        <main>
          <Routes>
            <Route path="/" element={<Home />} />
            <Route path="/product/:slug" element={<TrackedProduct />} />
          </Routes>
        </main>
        <TrackedToast />
      </AppProvider>
    </MemoryRouter>
  );
}

ReactDOM.createRoot(document.getElementById('root')).render(<HarnessApp />);
`;

  return {
    name: 'context-isolation-harness',
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        if (req.url && req.url.split('?')[0] === htmlPath) {
          const rawHtml = `<!doctype html><html><head><title>Isolation Harness</title></head><body><div id="root"></div><script type="module" src="${entryPath}"></script></body></html>`;
          const html = await server.transformIndexHtml(req.url, rawHtml);
          res.statusCode = 200;
          res.setHeader('Content-Type', 'text/html');
          res.end(html);
          return;
        }
        next();
      });
    },
    resolveId(id) {
      if (id === entryPath || id === resolvedEntry) return resolvedEntry;
      return null;
    },
    load(id) {
      if (id === resolvedEntry) return entryCode;
      return null;
    },
  };
}

test('Header toggles is-scrolled at scrollY > 40 using a passive scroll listener', async ({ page }) => {
  await page.addInitScript(() => {
    window.__scrollListeners = [];
    const origAdd = window.addEventListener.bind(window);
    window.addEventListener = (type, listener, options) => {
      if (type === 'scroll') {
        window.__scrollListeners.push({
          passive: typeof options === 'object' && options !== null ? Boolean(options.passive) : false,
        });
      }
      return origAdd(type, listener, options);
    };
  });

  await page.goto('/cart');
  await expect(page.locator('header.site-header')).toBeVisible();

  const listeners = await page.evaluate(() => window.__scrollListeners);
  expect(listeners).toEqual([{ passive: true }]);

  await page.goto('/');
  await expect(page.locator('header.site-header')).not.toHaveClass(/is-scrolled/);

  await page.evaluate(() => window.scrollTo(0, 40));
  await expect(page.locator('header.site-header')).not.toHaveClass(/is-scrolled/);

  await page.evaluate(() => window.scrollTo(0, 41));
  await expect(page.locator('header.site-header')).toHaveClass(/is-scrolled/);

  await page.evaluate(() => window.scrollTo(0, 0));
  await expect(page.locator('header.site-header')).not.toHaveClass(/is-scrolled/);
});

test('FeaturedCarousel auto-advances every 5000 ms on / and clears its interval on unmount', async ({ page }) => {
  await page.clock.install();
  await page.addInitScript(() => {
    window.__active5sIntervals = new Set();
    const origSetInterval = window.setInterval.bind(window);
    const origClearInterval = window.clearInterval.bind(window);
    window.setInterval = (fn, delay, ...rest) => {
      const id = origSetInterval(fn, delay, ...rest);
      if (delay === 5000) window.__active5sIntervals.add(id);
      return id;
    };
    window.clearInterval = (id) => {
      window.__active5sIntervals.delete(id);
      return origClearInterval(id);
    };
  });

  await page.goto('/');
  await expect(page.getByTestId('carousel-slide').first()).toHaveClass(/active/);

  const activeOnHome = await page.evaluate(() => window.__active5sIntervals.size);
  expect(activeOnHome).toBe(1);

  await page.clock.runFor(5000);
  await expect(page.getByTestId('carousel-slide').nth(1)).toHaveClass(/active/);

  // Navigate to /shop -> 5000 ms interval must be cleared.
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Shop' }).click();
  await expect(page).toHaveURL(/\/shop$/);
  await expect(page.getByTestId('results-count')).toBeVisible();
  expect(await page.evaluate(() => window.__active5sIntervals.size)).toBe(0);

  // Navigate to /product/:slug -> still zero 5000 ms intervals.
  await page.getByTestId('product-card').first().click();
  await expect(page).toHaveURL(/\/product\//);
  await expect(page.getByTestId('product-title')).toBeVisible();
  expect(await page.evaluate(() => window.__active5sIntervals.size)).toBe(0);

  // Navigate to /cart -> still zero 5000 ms intervals.
  await page.getByTestId('cart-link').click();
  await expect(page).toHaveURL(/\/cart$/);
  await expect(page.getByTestId('empty-cart')).toBeVisible();
  expect(await page.evaluate(() => window.__active5sIntervals.size)).toBe(0);
});

test('rapid addToCart calls clear the previous 3000 ms toast timeout', async ({ page }) => {
  await page.clock.install();
  await page.goto('/product/amber-bloom');
  await expect(page.getByTestId('product-title')).toHaveText('Amber Bloom');

  await page.getByTestId('add-to-cart').click();
  await expect(page.getByTestId('toast')).toBeVisible();

  // Advance 2000 ms and trigger a second toast; the first 3000 ms timer must be cleared.
  await page.clock.runFor(2000);
  await page.getByTestId('add-to-cart').click();

  // At 3500 ms from the first click (1500 ms from the second), toast must still be visible.
  await page.clock.runFor(1500);
  await expect(page.getByTestId('toast')).toBeVisible();

  // At 3100 ms from the second click, toast must clear.
  await page.clock.runFor(1600);
  await expect(page.getByTestId('toast')).toHaveCount(0);
});

test.describe('React render isolation across Catalog, Cart, and Toast contexts', () => {
  let viteServer;
  let viteUrl;

  test.beforeAll(async () => {
    viteServer = await createServer({
      root: process.cwd(),
      logLevel: 'silent',
      server: { host: '127.0.0.1', port: 0 },
      plugins: [createIsolationHarnessPlugin()],
    });
    await viteServer.listen();
    const { port } = viteServer.httpServer.address();
    viteUrl = `http://127.0.0.1:${port}`;
  });

  test.afterAll(async () => {
    await viteServer?.close();
  });

  async function mockApis(page) {
    await page.route('**/api/config', (route) => route.fulfill({ json: MOCK_CONFIG }));
    await page.route('**/api/products', (route) => route.fulfill({ json: { products: MOCK_PRODUCTS, total: MOCK_PRODUCTS.length } }));
    await page.route('**/api/testimonials', (route) => route.fulfill({ json: { testimonials: [] } }));
    await page.route('**/api/products/amber-bloom', (route) => route.fulfill({ json: MOCK_PRODUCT_DETAIL }));
  }

  test('scroll, carousel updates, and parent re-renders do not re-render unrelated consumers', async ({ page }) => {
    await mockApis(page);
    await page.goto(`${viteUrl}/__context-isolation__.html?route=/`);
    await expect(page.getByTestId('catalog-spy')).toHaveText('8');
    await expect(page.getByTestId('carousel-slide').first()).toHaveClass(/active/);

    // Reset counters after initial mount and data load.
    await page.evaluate(() => window.__resetRenders());

    // Simulate scroll events below, across, above, and back below the 40 px threshold.
    await page.evaluate(() => {
      const setY = (y) => {
        Object.defineProperty(window, 'scrollY', { value: y, configurable: true });
        window.dispatchEvent(new Event('scroll'));
      };
      setY(10);
      setY(30);
      setY(40);
    });
    await page.waitForTimeout(20);
    expect((await page.evaluate(() => window.__renders)).Header || 0).toBe(0);

    await page.evaluate(() => {
      const setY = (y) => {
        Object.defineProperty(window, 'scrollY', { value: y, configurable: true });
        window.dispatchEvent(new Event('scroll'));
      };
      setY(50);
      setY(120);
      setY(200);
    });
    await expect(page.locator('header.site-header')).toHaveClass(/is-scrolled/);

    await page.evaluate(() => {
      Object.defineProperty(window, 'scrollY', { value: 20, configurable: true });
      window.dispatchEvent(new Event('scroll'));
    });
    await expect(page.locator('header.site-header')).not.toHaveClass(/is-scrolled/);

    const afterScroll = await page.evaluate(() => window.__renders);
    // Header should only re-render on the two threshold crossings (<=40 -> >40 and >40 -> <=40).
    expect(afterScroll.Header).toBe(2);
    expect(afterScroll.PromoBanner || 0).toBe(0);
    expect(afterScroll.CatalogSpy || 0).toBe(0);
    expect(afterScroll.MemoProductCard || 0).toBe(0);
    expect(afterScroll.Toast || 0).toBe(0);

    // Carousel navigation should not re-render Header, PromoBanner, CatalogSpy, MemoProductCard, or Toast.
    await page.evaluate(() => window.__resetRenders());
    await page.getByTestId('carousel-next').click();
    await expect(page.getByTestId('carousel-slide').nth(1)).toHaveClass(/active/);

    const afterCarousel = await page.evaluate(() => window.__renders);
    expect(afterCarousel.Header || 0).toBe(0);
    expect(afterCarousel.PromoBanner || 0).toBe(0);
    expect(afterCarousel.CatalogSpy || 0).toBe(0);
    expect(afterCarousel.MemoProductCard || 0).toBe(0);
    expect(afterCarousel.Toast || 0).toBe(0);

    // Verify ProductCard is wrapped in React.memo so unchanged props skip re-renders.
    expect(await page.evaluate(() => window.__isProductCardMemo)).toBe(true);
  });

  test('adding to cart and clearing toast do not re-render Product, PromoBanner, or ProductCard', async ({ page }) => {
    await mockApis(page);
    await page.clock.install();
    await page.goto(`${viteUrl}/__context-isolation__.html?route=/product/amber-bloom`);
    await expect(page.getByTestId('product-title')).toHaveText('Amber Bloom');
    await expect(page.getByTestId('catalog-spy')).toHaveText('8');

    // Positive control: changing size on Product does re-render Product (confirming tracking works).
    await page.evaluate(() => window.__resetRenders());
    await page.getByTestId('size-A3').click();
    await expect(page.getByTestId('size-A3')).toHaveAttribute('aria-pressed', 'true');
    expect((await page.evaluate(() => window.__renders)).Product).toBeGreaterThanOrEqual(1);

    await page.evaluate(() => window.__resetRenders());

    // Add to cart updates Header cart count and Toast, without re-rendering Product, PromoBanner, or ProductCard.
    await page.getByTestId('add-to-cart').click();
    await expect(page.getByTestId('cart-count')).toHaveText('1');
    await expect(page.getByTestId('toast')).toBeVisible();

    const afterAdd = await page.evaluate(() => window.__renders);
    expect(afterAdd.Header).toBeGreaterThanOrEqual(1);
    expect(afterAdd.Toast).toBeGreaterThanOrEqual(1);
    expect(afterAdd.Product || 0).toBe(0);
    expect(afterAdd.PromoBanner || 0).toBe(0);
    expect(afterAdd.CatalogSpy || 0).toBe(0);
    expect(afterAdd.MemoProductCard || 0).toBe(0);

    // Clearing the toast after 3000 ms only clears Toast, without re-rendering Product, Header, PromoBanner, or ProductCard.
    await page.evaluate(() => window.__resetRenders());
    await page.clock.runFor(3100);
    await expect(page.getByTestId('toast')).toHaveCount(0);

    const afterToastClear = await page.evaluate(() => window.__renders);
    expect(afterToastClear.Toast).toBeGreaterThanOrEqual(1);
    expect(afterToastClear.Product || 0).toBe(0);
    expect(afterToastClear.Header || 0).toBe(0);
    expect(afterToastClear.PromoBanner || 0).toBe(0);
    expect(afterToastClear.CatalogSpy || 0).toBe(0);
    expect(afterToastClear.MemoProductCard || 0).toBe(0);
  });
});
