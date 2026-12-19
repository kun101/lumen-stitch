import fs from 'node:fs';
import path from 'node:path';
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
        const br = fs.existsSync(brPath) ? { filePath: brPath, size: fs.statSync(brPath).size } : null;
        const gz = fs.existsSync(gzPath) ? { filePath: gzPath, size: fs.statSync(gzPath).size } : null;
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

/**
 * Serves the SPA index.html fallback using async stat-validated caching,
 * returning precompressed .br/.gz sidecar buffers when accepted and present.
 */
export function createSpaFallbackHandler(distDir, { htmlCache, fsPromises = fs.promises } = {}) {
  const htmlPath = path.join(distDir, 'index.html');
  const sidecarCache = new Map();

  async function getSidecarBuffer(filePath) {
    let stats;
    try {
      stats = await fsPromises.stat(filePath);
    } catch (err) {
      if (err && err.code === 'ENOENT') return null;
      throw err;
    }

    const cached = sidecarCache.get(filePath);
    if (
      cached &&
      cached.mtimeMs === stats.mtimeMs &&
      cached.ctimeMs === stats.ctimeMs &&
      cached.size === stats.size &&
      cached.ino === stats.ino
    ) {
      return cached.buf;
    }

    const buf = await fsPromises.readFile(filePath);
    sidecarCache.set(filePath, {
      mtimeMs: stats.mtimeMs,
      ctimeMs: stats.ctimeMs,
      size: stats.size,
      ino: stats.ino,
      buf,
    });
    return buf;
  }

  return async function spaFallback(req, res) {
    res.vary('Accept-Encoding');
    res.type('html');

    const encoding = negotiateEncoding(req.headers['accept-encoding']);
    if (encoding === 'br') {
      const brBuf = await getSidecarBuffer(`${htmlPath}.br`);
      if (brBuf) {
        res.setHeader('Content-Encoding', 'br');
        res.setHeader('Content-Length', brBuf.length);
        return res.send(brBuf);
      }
    } else if (encoding === 'gzip') {
      const gzBuf = await getSidecarBuffer(`${htmlPath}.gz`);
      if (gzBuf) {
        res.setHeader('Content-Encoding', 'gzip');
        res.setHeader('Content-Length', gzBuf.length);
        return res.send(gzBuf);
      }
    }

    const html = htmlCache ? await htmlCache.get(htmlPath) : await fsPromises.readFile(htmlPath, 'utf8');
    return res.send(html);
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
