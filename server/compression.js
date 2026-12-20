import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import zlib from 'node:zlib';

const COMPRESSIBLE_EXTENSIONS = new Set([
  '.html',
  '.js',
  '.css',
  '.svg',
  '.json',
  '.txt',
]);

const COMPRESSIBLE_CONTENT_TYPE_RE = /^(?:application\/(?:json|javascript|xml)|text\/|image\/svg\+xml)/i;

const CACHE_CONTROL_IMMUTABLE = 'public, max-age=31536000, immutable';
const CACHE_CONTROL_STATIC = 'public, max-age=86400';
const CACHE_CONTROL_REVALIDATE = 'no-cache';

const UNHASHED_STATIC_PREFIXES = ['/images/', '/fonts/', '/vendor/', '/css/'];

/**
 * Returns the tiered Cache-Control header for a static asset path under dist/.
 */
export function getStaticCacheControl(urlPath) {
  if (urlPath.startsWith('/assets/')) {
    return CACHE_CONTROL_IMMUTABLE;
  }
  for (let i = 0; i < UNHASHED_STATIC_PREFIXES.length; i++) {
    if (urlPath.startsWith(UNHASHED_STATIC_PREFIXES[i])) {
      return CACHE_CONTROL_STATIC;
    }
  }
  return CACHE_CONTROL_REVALIDATE;
}

function computeWeakEtag(buf, encoding) {
  const hash = crypto.createHash('sha256').update(buf).digest('base64url').slice(0, 27);
  const suffix = encoding ? `-${encoding}` : '';
  return `W/"${buf.length.toString(16)}-${hash}${suffix}"`;
}

function computeStatWeakEtag(stats, encoding) {
  const suffix = encoding ? `-${encoding}` : '';
  return `W/"${stats.size.toString(16)}-${Math.trunc(stats.mtimeMs).toString(16)}${suffix}"`;
}

function sendNotModified(res) {
  res.removeHeader('Content-Type');
  res.removeHeader('Content-Length');
  res.removeHeader('Transfer-Encoding');
  res.removeHeader('Content-Encoding');
  return res.status(304).end();
}

/**
 * Negotiate best supported encoding ('br', 'gzip', or null) from Accept-Encoding.
 * Respects RFC 9110 quality values (q=0 disables an encoding) and prefers 'br' on ties.
 */
export function negotiateEncoding(acceptEncoding) {
  if (!acceptEncoding || typeof acceptEncoding !== 'string') return null;

  let brQ = null;
  let gzipQ = null;
  let starQ = null;

  const parts = acceptEncoding.split(',');
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i].trim();
    if (!part) continue;

    let token = part;
    let q = 1;
    const semiIdx = part.indexOf(';');
    if (semiIdx !== -1) {
      token = part.slice(0, semiIdx).trim();
      const params = part.slice(semiIdx + 1).split(';');
      for (let j = 0; j < params.length; j++) {
        const param = params[j].trim();
        if (param.length >= 2 && (param[0] === 'q' || param[0] === 'Q') && param[1] === '=') {
          const parsed = Number.parseFloat(param.slice(2));
          if (!Number.isNaN(parsed) && parsed >= 0 && parsed <= 1) {
            q = parsed;
          }
          break;
        }
      }
    }

    const lower = token.toLowerCase();
    if (lower === 'br') {
      brQ = brQ === null ? q : Math.max(brQ, q);
    } else if (lower === 'gzip' || lower === 'x-gzip') {
      gzipQ = gzipQ === null ? q : Math.max(gzipQ, q);
    } else if (lower === '*') {
      starQ = starQ === null ? q : Math.max(starQ, q);
    }
  }

  const effectiveBr = brQ !== null ? brQ : (starQ !== null ? starQ : 0);
  const effectiveGzip = gzipQ !== null ? gzipQ : (starQ !== null ? starQ : 0);

  if (effectiveBr <= 0 && effectiveGzip <= 0) return null;
  return effectiveBr >= effectiveGzip ? 'br' : 'gzip';
}

function scanPrecompressedFiles(distDir) {
  const index = new Map();
  if (!fs.existsSync(distDir)) return index;

  function walk(dir) {
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    for (const entry of entries) {
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(fullPath);
      } else if (entry.isFile()) {
        const ext = path.extname(entry.name).toLowerCase();
        if (!COMPRESSIBLE_EXTENSIONS.has(ext)) continue;

        const relPath = '/' + path.relative(distDir, fullPath).split(path.sep).join('/');
        const brPath = `${fullPath}.br`;
        const gzPath = `${fullPath}.gz`;
        let br = null;
        if (fs.existsSync(brPath)) {
          const stat = fs.statSync(brPath);
          br = {
            filePath: brPath,
            size: stat.size,
            lastModified: stat.mtime.toUTCString(),
            etag: computeStatWeakEtag(stat, 'br'),
          };
        }
        let gz = null;
        if (fs.existsSync(gzPath)) {
          const stat = fs.statSync(gzPath);
          gz = {
            filePath: gzPath,
            size: stat.size,
            lastModified: stat.mtime.toUTCString(),
            etag: computeStatWeakEtag(stat, 'gzip'),
          };
        }
        index.set(relPath, { br, gz });
      }
    }
  }

  walk(distDir);
  return index;
}

/**
 * Serves precompressed .br or .gz sidecar files from distDir when accepted by the client.
 * Sets Content-Type, Content-Encoding, Content-Length, and Vary: Accept-Encoding.
 */
export function createPrecompressedStaticMiddleware(distDir) {
  let fileIndex = null;

  function getIndex() {
    if (fileIndex === null) {
      fileIndex = scanPrecompressedFiles(distDir);
    }
    return fileIndex;
  }

  return function precompressedStatic(req, res, next) {
    if (req.method !== 'GET' && req.method !== 'HEAD') return next();

    let decodedPath;
    try {
      decodedPath = decodeURIComponent(req.path);
    } catch {
      return next();
    }

    if (decodedPath.includes('\0')) return next();

    const entry = getIndex().get(decodedPath);
    if (!entry) return next();

    // Compressible static file: always mark negotiable with Vary: Accept-Encoding.
    res.vary('Accept-Encoding');

    const encoding = negotiateEncoding(req.headers['accept-encoding']);
    const variant = encoding === 'br' ? entry.br : encoding === 'gzip' ? entry.gz : null;
    if (!variant) return next();

    res.setHeader('Cache-Control', getStaticCacheControl(decodedPath));
    res.setHeader('ETag', variant.etag);
    res.setHeader('Last-Modified', variant.lastModified);

    if (req.fresh) {
      return sendNotModified(res);
    }

    res.type(path.extname(decodedPath));
    res.setHeader('Content-Encoding', encoding);
    res.setHeader('Content-Length', variant.size);

    if (req.method === 'HEAD') {
      return res.end();
    }

    const stream = fs.createReadStream(variant.filePath);
    stream.on('error', (err) => {
      if (!res.headersSent) {
        next(err);
      } else {
        res.destroy(err);
      }
    });
    stream.pipe(res);
  };
}

const brotliCompressAsync = promisify(zlib.brotliCompress);
const gzipAsync = promisify(zlib.gzip);

const HERO_WIDTHS = [800, 1200, 1600, 2400];
const PRODUCT_WIDTHS = [400, 640, 800, 1200];
const HERO_SIZES = '100vw';
const PRODUCT_SIZES = '(max-width: 991px) calc(100vw - 104px), 1200px';
const PNG_RE = /\.png$/i;

const PRELOAD_START_MARKER = '<!--route-preloads:start-->';
const PRELOAD_END_MARKER = '<!--route-preloads:end-->';
const BOOTSTRAP_START_MARKER = '<!--route-bootstrap:start-->';
const BOOTSTRAP_END_MARKER = '<!--route-bootstrap:end-->';

const HTML_ESCAPE_RE = /[<>&\u2028\u2029]/g;
const HTML_ESCAPE_MAP = {
  '<': '\\u003c',
  '>': '\\u003e',
  '&': '\\u0026',
  '\u2028': '\\u2028',
  '\u2029': '\\u2029',
};

/**
 * Safely serialize a value to JSON for embedding inside an HTML <script> tag.
 * Escapes <, >, &, U+2028, and U+2029 to prevent XSS / script breakout.
 */
export function escapeJsonForHtml(value) {
  return JSON.stringify(value).replace(HTML_ESCAPE_RE, (ch) => HTML_ESCAPE_MAP[ch]);
}

function escapeAttr(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

export function buildWebpPreloadTag(pngPath, widths, defaultWidth, sizes) {
  if (!pngPath || !PNG_RE.test(pngPath)) return '';
  const href = pngPath.replace(PNG_RE, `-${defaultWidth}w.webp`);
  const srcset = widths.map((w) => `${pngPath.replace(PNG_RE, `-${w}w.webp`)} ${w}w`).join(', ');
  return `<link rel="preload" as="image" type="image/webp" href="${escapeAttr(href)}" imagesrcset="${escapeAttr(srcset)}" imagesizes="${escapeAttr(sizes)}" fetchpriority="high" />`;
}

export function collectModulePreloads(manifest, entryKey) {
  if (!manifest || !entryKey || !manifest[entryKey]) return [];
  const seenKeys = new Set();
  const files = [];

  function visit(key) {
    if (seenKeys.has(key)) return;
    seenKeys.add(key);
    const chunk = manifest[key];
    if (!chunk || chunk.isEntry) return;
    if (chunk.file && chunk.file.endsWith('.js')) {
      files.push('/' + chunk.file.replace(/^\/+/, ''));
    }
    if (Array.isArray(chunk.imports)) {
      for (const imp of chunk.imports) {
        visit(imp);
      }
    }
  }

  visit(entryKey);
  return files;
}

export function buildHomeHeadTags(manifest, heroImage = '/images/hero.png') {
  const headTags = [];
  const heroPreload = buildWebpPreloadTag(heroImage, HERO_WIDTHS, 800, HERO_SIZES);
  if (heroPreload) headTags.push(heroPreload);
  const modulePreloads = collectModulePreloads(manifest, 'src/pages/Home.jsx');
  for (const href of modulePreloads) {
    headTags.push(`<link rel="modulepreload" crossorigin href="${escapeAttr(href)}" />`);
  }
  return headTags;
}

function replaceMarkerRegion(html, startMarker, endMarker, innerContent) {
  const startIdx = html.indexOf(startMarker);
  if (startIdx === -1) return html;
  const endIdx = html.indexOf(endMarker, startIdx + startMarker.length);
  if (endIdx === -1) return html;
  const replacement = innerContent
    ? `${startMarker}\n    ${innerContent}\n    ${endMarker}`
    : `${startMarker}${endMarker}`;
  return html.slice(0, startIdx) + replacement + html.slice(endIdx + endMarker.length);
}

export function injectRouteHints(baseHtml, { headTags, bootstrapData }) {
  let html = baseHtml;
  const headInner = headTags.length ? headTags.join('\n    ') : '';
  html = replaceMarkerRegion(html, PRELOAD_START_MARKER, PRELOAD_END_MARKER, headInner);

  const bootstrapInner = bootstrapData !== null && bootstrapData !== undefined
    ? `<script id="__LUMEN_BOOTSTRAP__" type="application/json">${escapeJsonForHtml(bootstrapData)}</script>`
    : '';
  html = replaceMarkerRegion(html, BOOTSTRAP_START_MARKER, BOOTSTRAP_END_MARKER, bootstrapInner);

  return html;
}

/**
 * Serves the SPA index.html fallback with route-aware image preloads, lazy chunk
 * modulepreloads, XSS-safe inline bootstrap JSON, tiered Cache-Control: no-cache,
 * encoding-specific weak ETag / 304 revalidation, and in-memory Brotli/gzip caching
 * validated against file stats and server data freshness.
 */
export function createSpaFallbackHandler(distDir, { htmlCache, fsPromises = fs.promises, apiRouter } = {}) {
  const htmlPath = path.join(distDir, 'index.html');
  const manifestPath = path.join(distDir, 'manifest.json');
  const routeCache = new Map();

  async function readBaseHtml() {
    return htmlCache ? htmlCache.get(htmlPath) : fsPromises.readFile(htmlPath, 'utf8');
  }

  async function readManifest() {
    try {
      return htmlCache
        ? await htmlCache.get(manifestPath, JSON.parse)
        : JSON.parse(await fsPromises.readFile(manifestPath, 'utf8'));
    } catch (err) {
      if (err && err.code === 'ENOENT') return null;
      throw err;
    }
  }

  async function resolveRoute(reqPath) {
    const cleanPath = reqPath.length > 1 ? reqPath.replace(/\/+$/, '') : reqPath;
    const config = typeof apiRouter?.getConfig === 'function' ? apiRouter.getConfig() : null;

    if (cleanPath === '/') {
      const heroImage = config?.hero?.image || '/images/hero.png';
      return {
        cacheKey: '/',
        entryKey: 'src/pages/Home.jsx',
        imagePreload: buildWebpPreloadTag(heroImage, HERO_WIDTHS, 800, HERO_SIZES),
        bootstrapData: config ? { config } : null,
        productsRef: null,
        reviewsIndexRef: null,
      };
    }

    if (cleanPath === '/shop') {
      return {
        cacheKey: '/shop',
        entryKey: 'src/pages/Shop.jsx',
        imagePreload: '',
        bootstrapData: config ? { config } : null,
        productsRef: null,
        reviewsIndexRef: null,
      };
    }

    if (cleanPath === '/cart') {
      return {
        cacheKey: '/cart',
        entryKey: 'src/pages/Cart.jsx',
        imagePreload: '',
        bootstrapData: config ? { config } : null,
        productsRef: null,
        reviewsIndexRef: null,
      };
    }

    if (cleanPath.startsWith('/product/')) {
      const rawSlug = cleanPath.slice('/product/'.length);
      let slug = null;
      if (rawSlug && !rawSlug.includes('/')) {
        try {
          slug = decodeURIComponent(rawSlug);
        } catch {
          slug = null;
        }
      }

      if (slug && typeof apiRouter?.getProductBootstrap === 'function') {
        const { product, productsRef, reviewsIndexRef } = await apiRouter.getProductBootstrap(slug);
        if (product) {
          return {
            cacheKey: `/product/${product.slug}`,
            entryKey: 'src/pages/Product.jsx',
            imagePreload: buildWebpPreloadTag(product.image, PRODUCT_WIDTHS, 800, PRODUCT_SIZES),
            bootstrapData: { ...(config ? { config } : {}), productSlug: product.slug, product },
            productsRef,
            reviewsIndexRef,
          };
        }
        return {
          cacheKey: '/product/__not_found__',
          entryKey: 'src/pages/Product.jsx',
          imagePreload: '',
          bootstrapData: config ? { config } : null,
          productsRef,
          reviewsIndexRef,
        };
      }

      return {
        cacheKey: '/product/__not_found__',
        entryKey: 'src/pages/Product.jsx',
        imagePreload: '',
        bootstrapData: config ? { config } : null,
        productsRef: null,
        reviewsIndexRef: null,
      };
    }

    return {
      cacheKey: '/__fallback__',
      entryKey: 'src/pages/NotFound.jsx',
      imagePreload: '',
      bootstrapData: config ? { config } : null,
      productsRef: null,
      reviewsIndexRef: null,
    };
  }

  async function getEncodedVariant(entry, encoding) {
    if (encoding === 'br') {
      if (!entry.brBuf) {
        entry.brBuf = await brotliCompressAsync(entry.rawBuf, {
          params: {
            [zlib.constants.BROTLI_PARAM_QUALITY]: 4,
            [zlib.constants.BROTLI_PARAM_MODE]: zlib.constants.BROTLI_MODE_TEXT,
            [zlib.constants.BROTLI_PARAM_SIZE_HINT]: entry.rawBuf.length,
          },
        });
        entry.brEtag = computeWeakEtag(entry.brBuf, 'br');
      }
      return { buf: entry.brBuf, etag: entry.brEtag };
    }
    if (encoding === 'gzip') {
      if (!entry.gzBuf) {
        entry.gzBuf = await gzipAsync(entry.rawBuf, { level: 6 });
        entry.gzEtag = computeWeakEtag(entry.gzBuf, 'gzip');
      }
      return { buf: entry.gzBuf, etag: entry.gzEtag };
    }
    return { buf: entry.rawBuf, etag: entry.rawEtag };
  }

  return async function spaFallback(req, res) {
    const [baseHtml, manifest, route] = await Promise.all([
      readBaseHtml(),
      readManifest(),
      resolveRoute(req.path),
    ]);

    let entry = routeCache.get(route.cacheKey);
    if (
      !entry ||
      entry.baseHtml !== baseHtml ||
      entry.manifest !== manifest ||
      entry.productsRef !== route.productsRef ||
      entry.reviewsIndexRef !== route.reviewsIndexRef
    ) {
      const headTags = [];
      if (route.imagePreload) {
        headTags.push(route.imagePreload);
      }
      const modulePreloads = collectModulePreloads(manifest, route.entryKey);
      for (const href of modulePreloads) {
        headTags.push(`<link rel="modulepreload" crossorigin href="${escapeAttr(href)}" />`);
      }

      const html = injectRouteHints(baseHtml, {
        headTags,
        bootstrapData: route.bootstrapData,
      });

      const rawBuf = Buffer.from(html, 'utf8');
      entry = {
        baseHtml,
        manifest,
        productsRef: route.productsRef,
        reviewsIndexRef: route.reviewsIndexRef,
        rawBuf,
        rawEtag: computeWeakEtag(rawBuf, null),
        brBuf: null,
        brEtag: null,
        gzBuf: null,
        gzEtag: null,
      };
      routeCache.set(route.cacheKey, entry);
    }

    res.setHeader('Cache-Control', CACHE_CONTROL_REVALIDATE);
    res.vary('Accept-Encoding');

    const encoding = negotiateEncoding(req.headers['accept-encoding']);
    const { buf, etag } = await getEncodedVariant(entry, encoding);
    res.setHeader('ETag', etag);

    if (req.fresh) {
      return sendNotModified(res);
    }

    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    if (encoding) {
      res.setHeader('Content-Encoding', encoding);
    }
    res.setHeader('Content-Length', buf.length);

    if (req.method === 'HEAD') {
      return res.end();
    }
    return res.send(buf);
  };
}

/**
 * Dynamically compresses /api JSON (and text) responses larger than threshold bytes
 * using fast Brotli (quality 4) or gzip via Node 22 built-in node:zlib.
 */
export function createDynamicApiCompressionMiddleware({ threshold = 1024 } = {}) {
  return function dynamicApiCompression(req, res, next) {
    const originalSend = res.send.bind(res);

    res.send = function compressedSend(body) {
      res.send = originalSend;

      if (
        res.headersSent ||
        res.statusCode === 204 ||
        res.statusCode === 304 ||
        res.getHeader('Content-Encoding') ||
        body === undefined ||
        body === null
      ) {
        return originalSend(body);
      }

      const contentType = String(res.getHeader('Content-Type') || '');
      if (!COMPRESSIBLE_CONTENT_TYPE_RE.test(contentType)) {
        return originalSend(body);
      }

      let rawBuf;
      let isString = false;
      if (Buffer.isBuffer(body)) {
        rawBuf = body;
      } else if (typeof body === 'string') {
        isString = true;
        rawBuf = Buffer.from(body, 'utf8');
      } else {
        return originalSend(body);
      }

      if (rawBuf.length <= threshold) {
        return originalSend(body);
      }

      // Negotiable response (> threshold bytes): always append Vary: Accept-Encoding.
      res.vary('Accept-Encoding');

      const encoding = negotiateEncoding(req.headers['accept-encoding']);
      if (!encoding) {
        return originalSend(body);
      }

      if (res.statusCode >= 200 && res.statusCode < 300) {
        if (!res.getHeader('ETag')) {
          res.setHeader('ETag', computeWeakEtag(rawBuf, encoding));
        }
        if (req.fresh) {
          return sendNotModified(res);
        }
      }

      // Preserve '; charset=utf-8' when Express's res.json() passes a string to res.send().
      if (isString && !/;\s*charset=/i.test(contentType)) {
        res.setHeader('Content-Type', `${contentType}; charset=utf-8`);
      }

      const onCompressed = (err, compressed) => {
        if (err || res.headersSent) {
          if (!res.headersSent) originalSend(body);
          return;
        }
        res.setHeader('Content-Encoding', encoding);
        res.setHeader('Content-Length', compressed.length);
        originalSend(compressed);
      };

      if (encoding === 'br') {
        zlib.brotliCompress(
          rawBuf,
          {
            params: {
              [zlib.constants.BROTLI_PARAM_QUALITY]: 4,
              [zlib.constants.BROTLI_PARAM_MODE]: zlib.constants.BROTLI_MODE_TEXT,
              [zlib.constants.BROTLI_PARAM_SIZE_HINT]: rawBuf.length,
            },
          },
          onCompressed,
        );
      } else {
        zlib.gzip(rawBuf, onCompressed);
      }

      return res;
    };

    next();
  };
}
