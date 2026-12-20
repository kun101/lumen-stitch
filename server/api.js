import express, { Router } from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';
import _ from 'lodash';
import { negotiateEncoding } from './compression.js';
import { createStatValidatedCache } from './fileCache.js';

const DATA = path.join(path.dirname(fileURLToPath(import.meta.url)), 'data');
const COMPRESSION_THRESHOLD = 1024;

export const STORE_CONFIG = Object.freeze({
  currency: 'USD',
  freeShippingThreshold: 100,
  shippingFlatRate: 8,
  hero: Object.freeze({
    title: 'Art that slows the room down',
    subtitle: 'Archival generative prints from independent artists, printed to order on cotton rag paper.',
    image: '/images/hero.png',
    cta: 'Shop the collection',
  }),
  promo: Object.freeze({
    text: 'Free shipping on orders over $100. New customers save 10% with code',
    code: 'LUMEN10',
  }),
});

function compressBuffer(encoding, buf) {
  return new Promise((resolve, reject) => {
    const callback = (err, compressed) => {
      if (err) reject(err);
      else resolve(compressed);
    };
    if (encoding === 'br') {
      zlib.brotliCompress(
        buf,
        {
          params: {
            [zlib.constants.BROTLI_PARAM_QUALITY]: 4,
            [zlib.constants.BROTLI_PARAM_MODE]: zlib.constants.BROTLI_MODE_TEXT,
            [zlib.constants.BROTLI_PARAM_SIZE_HINT]: buf.length,
          },
        },
        callback,
      );
    } else {
      zlib.gzip(buf, callback);
    }
  });
}

function matches(product, q) {
  const re = new RegExp(_.escapeRegExp(q), 'i');
  return re.test(product.title) || re.test(product.artist) || re.test(product.description) || product.tags.some((t) => re.test(t));
}

const SORTS = {
  featured: (list) => _.orderBy(list, [(p) => (p.featured ? 0 : 1), 'id'], ['asc', 'asc']),
  newest: (list) => _.orderBy(list, ['createdAt', 'id'], ['desc', 'asc']),
  'price-asc': (list) => _.orderBy(list, [(p) => p.prices.A4, 'id'], ['asc', 'asc']),
  'price-desc': (list) => _.orderBy(list, [(p) => p.prices.A4, 'id'], ['desc', 'asc']),
  rating: (list) => _.orderBy(list, ['rating', 'reviewCount', 'id'], ['desc', 'desc', 'asc']),
};

const STOP_WORDS = new Set(('the and a an it is to of i was in for on but with our my we this that than be as at had ' +
  'from did though quite very more even have has so are were me its it\'s').split(' '));

function tokenize(text) {
  return text.toLowerCase().split(/[^a-z']+/).filter((w) => w && !STOP_WORDS.has(w));
}

const EMPTY_VECTOR = Object.freeze({ vector: Object.create(null), keys: [], normSq: 0, norm: 0 });

const RELATED_FIELDS = [
  'id',
  'slug',
  'title',
  'artist',
  'category',
  'prices',
  'image',
  'imageWidth',
  'imageHeight',
  'rating',
  'reviewCount',
  'createdAt',
  'featured',
];

function wordVector(reviews) {
  const vector = Object.create(null);
  for (const r of reviews) {
    for (const w of tokenize(`${r.title} ${r.body}`)) {
      vector[w] = (vector[w] || 0) + 1;
    }
  }
  const keys = Object.keys(vector);
  let normSq = 0;
  for (let i = 0; i < keys.length; i += 1) {
    const count = vector[keys[i]];
    normSq += count * count;
  }
  return { vector, keys, normSq, norm: Math.sqrt(normSq) };
}

function cosine(a, b) {
  if (!a || !b || !a.normSq || !b.normSq) return 0;
  const [smaller, larger] = a.keys.length <= b.keys.length ? [a, b] : [b, a];
  const smallerVec = smaller.vector;
  const largerVec = larger.vector;
  let dot = 0;
  for (let i = 0; i < smaller.keys.length; i += 1) {
    const k = smaller.keys[i];
    const bv = largerVec[k];
    if (bv) dot += smallerVec[k] * bv;
  }
  return dot / Math.sqrt(a.normSq * b.normSq);
}

function jaccardSets(setA, setB) {
  const [smaller, larger] = setA.size <= setB.size ? [setA, setB] : [setB, setA];
  let inter = 0;
  for (const tag of smaller) {
    if (larger.has(tag)) inter += 1;
  }
  const union = setA.size + setB.size - inter;
  return union ? inter / union : 0;
}

function indexReviews(raw, onWordVector) {
  const allReviews = JSON.parse(raw);
  const byProduct = new Map();
  for (const review of allReviews) {
    let list = byProduct.get(review.productId);
    if (!list) {
      list = [];
      byProduct.set(review.productId, list);
    }
    list.push(review);
  }
  const wordVectors = new Map();
  for (const [productId, list] of byProduct) {
    list.sort((a, b) => b.createdAt.localeCompare(a.createdAt) || a.id.localeCompare(b.id));
    if (onWordVector) onWordVector(productId);
    wordVectors.set(productId, wordVector(list));
  }
  return { byProduct, wordVectors };
}

export function createApiRouter({
  dataDir = DATA,
  fsPromises,
  onWordVector,
  onRelatedComputed,
  onProductsSerialized,
  onProductsCompressed,
  compress = compressBuffer,
} = {}) {
  const fileCache = createStatValidatedCache(fsPromises);
  const readJSON = (name) => fileCache.get(path.join(dataDir, name), JSON.parse);

  // The support team edits reviews directly on disk, so validate file stats on each request.
  const loadReviewsIndex = () =>
    fileCache.get(path.join(dataDir, 'reviews.json'), (raw) => indexReviews(raw, onWordVector));

  async function getReviews(productId, reviewsIndex) {
    const { byProduct } = reviewsIndex || (await loadReviewsIndex());
    return byProduct.get(productId) || [];
  }

  function withRatings(product, reviewsIndex) {
    const reviews = reviewsIndex.byProduct.get(product.id) || [];
    const rating = reviews.length ? Math.round(_.meanBy(reviews, 'rating') * 10) / 10 : 0;
    return { ...product, rating, reviewCount: reviews.length, reviews };
  }

  let slugCache = null;
  function getProductsBySlug(products) {
    if (slugCache && slugCache.productsRef === products) {
      return slugCache.bySlug;
    }
    const bySlug = new Map();
    for (const p of products) {
      bySlug.set(p.slug, p);
    }
    slugCache = { productsRef: products, bySlug };
    return bySlug;
  }

  let derivedCache = null;
  function getDerivedCatalogue(products, reviewsIndex) {
    if (
      derivedCache &&
      derivedCache.productsRef === products &&
      derivedCache.reviewsIndexRef === reviewsIndex
    ) {
      return derivedCache;
    }
    const ratedProducts = products.map((product) => withRatings(product, reviewsIndex));
    const summaryProducts = ratedProducts.map(({ reviews: _reviews, priceHistory: _priceHistory, ...rest }) => rest);
    const byId = new Map();
    const tagSets = new Map();
    for (const p of ratedProducts) {
      byId.set(p.id, p);
      tagSets.set(p.id, new Set(p.tags));
    }
    derivedCache = {
      productsRef: products,
      reviewsIndexRef: reviewsIndex,
      ratedProducts,
      summaryProducts,
      byId,
      tagSets,
      relatedById: new Map(),
      productsResponseCache: new Map(),
    };
    return derivedCache;
  }

  function getProductsResponseEntry(derived, summary, sortKey) {
    const key = `${summary ? 'summary' : 'full'}:${sortKey}`;
    let entry = derived.productsResponseCache.get(key);
    if (!entry) {
      const source = summary ? derived.summaryProducts : derived.ratedProducts;
      const sorted = SORTS[sortKey](source);
      if (onProductsSerialized) onProductsSerialized(key);
      const identity = Buffer.from(JSON.stringify({ total: sorted.length, products: sorted }), 'utf8');
      entry = {
        key,
        identity,
        br: null,
        brPromise: null,
        gzip: null,
        gzipPromise: null,
      };
      derived.productsResponseCache.set(key, entry);
    }
    return entry;
  }

  function getCompressedProductsBuffer(entry, encoding) {
    const bufProp = encoding === 'br' ? 'br' : 'gzip';
    const promiseProp = encoding === 'br' ? 'brPromise' : 'gzipPromise';
    if (entry[bufProp]) return entry[bufProp];
    if (entry[promiseProp]) return entry[promiseProp];

    if (onProductsCompressed) onProductsCompressed(entry.key, encoding);
    const promise = Promise.resolve()
      .then(() => compress(encoding, entry.identity))
      .then((buf) => {
        entry[bufProp] = buf;
        return buf;
      })
      .finally(() => {
        if (entry[promiseProp] === promise) {
          entry[promiseProp] = null;
        }
      });

    entry[promiseProp] = promise;
    return promise;
  }

  // "Customers also liked": tag overlap plus similarity of what reviewers wrote.
  // Scores are rounded to 6 decimals; ties are broken by product id.
  function computeRelated(product, derived, reviewsIndex) {
    if (onRelatedComputed) onRelatedComputed(product.id);
    const productTagSet = derived.tagSets.get(product.id) || new Set(product.tags);
    const productVector = reviewsIndex.wordVectors.get(product.id) || EMPTY_VECTOR;
    return derived.ratedProducts
      .filter((p) => p.id !== product.id)
      .map((p) => {
        const peerTagSet = derived.tagSets.get(p.id) || new Set(p.tags);
        const peerVector = reviewsIndex.wordVectors.get(p.id) || EMPTY_VECTOR;
        const score = 0.6 * jaccardSets(productTagSet, peerTagSet) + 0.4 * cosine(productVector, peerVector);
        return { p, score: Math.round(score * 1e6) / 1e6 };
      })
      .sort((a, b) => b.score - a.score || a.p.id.localeCompare(b.p.id))
      .slice(0, 4)
      .map(({ p }) => _.pick(p, RELATED_FIELDS));
  }

  function getRelated(product, derived, reviewsIndex) {
    let list = derived.relatedById.get(product.id);
    if (!list) {
      list = computeRelated(product, derived, reviewsIndex);
      derived.relatedById.set(product.id, list);
    }
    return list;
  }

  const router = Router();
  router.use((req, res, next) => {
    if (req.method === 'GET' || req.method === 'HEAD') {
      res.setHeader('Cache-Control', 'no-cache');
    } else {
      res.setHeader('Cache-Control', 'no-store');
    }
    const originalWriteHead = res.writeHead;
    res.writeHead = function writeHeadWithApiErrorNoStore(statusCode, ...args) {
      if (statusCode >= 400) {
        this.setHeader('Cache-Control', 'no-store');
      }
      return originalWriteHead.call(this, statusCode, ...args);
    };
    next();
  });
  router.use(express.json({ limit: '1mb' }));

  // ---------------------------------------------------------------------------
  // Catalogue
  // ---------------------------------------------------------------------------

  router.get('/config', (req, res) => {
    res.json(STORE_CONFIG);
  });

  router.get('/products', async (req, res) => {
    const [products, reviewsIndex] = await Promise.all([readJSON('products.json'), loadReviewsIndex()]);
    const { q, category, sort = 'featured', minPrice, maxPrice, fields } = req.query;
    const summary = fields === 'summary' || req.get('x-fields') === 'summary';
    const sortKey = typeof sort === 'string' && Object.hasOwn(SORTS, sort) ? sort : 'featured';
    res.vary('X-Fields');
    const derived = getDerivedCatalogue(products, reviewsIndex);

    if (!q && !category && !minPrice && !maxPrice) {
      const entry = getProductsResponseEntry(derived, summary, sortKey);
      res.setHeader('Content-Type', 'application/json; charset=utf-8');

      if (entry.identity.length > COMPRESSION_THRESHOLD) {
        res.vary('Accept-Encoding');
        const encoding = negotiateEncoding(req.headers['accept-encoding']);
        if (encoding) {
          try {
            const compressed = await getCompressedProductsBuffer(entry, encoding);
            res.setHeader('Content-Encoding', encoding);
            res.setHeader('Content-Length', compressed.length);
            return res.send(compressed);
          } catch {
            // Fall back to identity buffer if compression fails; in-flight promise is already cleared.
          }
        }
      }

      res.setHeader('Content-Length', entry.identity.length);
      return res.send(entry.identity);
    }

    let list = summary ? derived.summaryProducts : derived.ratedProducts;
    if (q) list = list.filter((p) => matches(p, String(q)));
    if (category) {
      const cats = String(category).split(',');
      list = list.filter((p) => cats.includes(p.category));
    }
    if (minPrice) list = list.filter((p) => p.prices.A4 >= Number(minPrice));
    if (maxPrice) list = list.filter((p) => p.prices.A4 <= Number(maxPrice));
    list = SORTS[sortKey](list);
    res.json({ total: list.length, products: list });
  });

  router.get('/products/:slug', async (req, res) => {
    const products = await readJSON('products.json');
    const rawProduct = getProductsBySlug(products).get(req.params.slug);
    if (!rawProduct) return res.status(404).json({ error: 'Product not found' });
    const reviewsIndex = await loadReviewsIndex();
    const derived = getDerivedCatalogue(products, reviewsIndex);
    const product = derived.byId.get(rawProduct.id);
    res.json({ ...product, related: getRelated(product, derived, reviewsIndex) });
  });

  router.get('/testimonials', async (req, res) => {
    const rawTestimonials = await readJSON('testimonials.json');
    const testimonials = rawTestimonials.map(({ id, name, location, quote, avatar }) => ({ id, name, location, quote, avatar }));
    res.json({ testimonials });
  });

  // ---------------------------------------------------------------------------
  // Newsletter, checkout, analytics
  // ---------------------------------------------------------------------------

  const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
  const subscribers = new Set();

  router.post('/newsletter', (req, res) => {
    const email = String(req.body?.email || '').trim().toLowerCase();
    if (!EMAIL_RE.test(email)) return res.status(400).json({ error: 'Please enter a valid email address.' });
    if (subscribers.has(email)) return res.json({ ok: true, message: 'You are already subscribed.' });
    subscribers.add(email);
    res.json({ ok: true, message: 'Thanks for subscribing!' });
  });

  let nextOrder = 100001;

  router.post('/checkout', async (req, res) => {
    const items = Array.isArray(req.body?.items) ? req.body.items : [];
    if (!items.length) return res.status(400).json({ error: 'Your cart is empty.' });
    const products = await readJSON('products.json');
    let subtotal = 0;
    for (const item of items) {
      const product = products.find((p) => p.id === item.productId);
      const quantity = Number(item.quantity);
      if (!product || !product.sizes.includes(item.size) || !Number.isInteger(quantity) || quantity < 1 || quantity > 10) {
        return res.status(400).json({ error: 'Invalid cart item.' });
      }
      subtotal += product.prices[item.size] * quantity;
    }
    const shipping = subtotal >= 100 ? 0 : 8;
    res.json({ orderId: `LP-${nextOrder++}`, subtotal, shipping, total: subtotal + shipping });
  });

  const events = [];

  router.post('/collect', express.text({ type: '*/*', limit: '64kb' }), (req, res) => {
    try {
      const event = typeof req.body === 'string' ? JSON.parse(req.body) : req.body;
      events.push({ ...event, receivedAt: Date.now() });
      if (events.length > 10000) events.shift();
    } catch {
      return res.status(400).end();
    }
    res.status(204).end();
  });

  router.use((req, res) => res.status(404).json({ error: 'Not found' }));

  async function getProductBootstrap(slug) {
    const products = await readJSON('products.json');
    const rawProduct = getProductsBySlug(products).get(slug);
    if (!rawProduct) {
      return { product: null, productsRef: products, reviewsIndexRef: null };
    }
    const reviewsIndex = await loadReviewsIndex();
    const derived = getDerivedCatalogue(products, reviewsIndex);
    const product = derived.byId.get(rawProduct.id);
    return {
      product: {
        ...product,
        reviews: product.reviews.slice(0, 5),
        related: getRelated(product, derived, reviewsIndex),
      },
      productsRef: products,
      reviewsIndexRef: reviewsIndex,
    };
  }

  router.getConfig = () => STORE_CONFIG;
  router.getProductBootstrap = getProductBootstrap;
  router.getReviews = getReviews;
  router.clearCache = () => {
    fileCache.clear();
    slugCache = null;
    derivedCache = null;
  };

  return router;
}

const router = createApiRouter();
export default router;
