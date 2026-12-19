import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';
import { promisify } from 'node:util';

const brotliCompress = promisify(zlib.brotliCompress);
const gzip = promisify(zlib.gzip);

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DIST = path.join(__dirname, '..', 'dist');

const COMPRESSIBLE_EXTENSIONS = new Set([
  '.html',
  '.js',
  '.css',
  '.svg',
  '.json',
  '.txt',
]);

async function collectFiles(dir) {
  const entries = await fs.readdir(dir, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...(await collectFiles(fullPath)));
    } else if (entry.isFile()) {
      const ext = path.extname(entry.name).toLowerCase();
      if (COMPRESSIBLE_EXTENSIONS.has(ext)) {
        files.push(fullPath);
      }
    }
  }
  return files;
}

async function compressFile(filePath) {
  const raw = await fs.readFile(filePath);
  const [brBuf, gzBuf] = await Promise.all([
    brotliCompress(raw, {
      params: {
        [zlib.constants.BROTLI_PARAM_QUALITY]: 11,
        [zlib.constants.BROTLI_PARAM_MODE]: zlib.constants.BROTLI_MODE_TEXT,
        [zlib.constants.BROTLI_PARAM_SIZE_HINT]: raw.length,
      },
    }),
    gzip(raw, { level: 9 }),
  ]);

  await Promise.all([
    fs.writeFile(`${filePath}.br`, brBuf),
    fs.writeFile(`${filePath}.gz`, gzBuf),
  ]);

  return {
    file: path.relative(DIST, filePath),
    rawBytes: raw.length,
    brBytes: brBuf.length,
    gzBytes: gzBuf.length,
  };
}

async function main() {
  const files = await collectFiles(DIST);
  const results = await Promise.all(files.map(compressFile));
  const totals = results.reduce(
    (acc, r) => ({
      raw: acc.raw + r.rawBytes,
      br: acc.br + r.brBytes,
      gz: acc.gz + r.gzBytes,
    }),
    { raw: 0, br: 0, gz: 0 },
  );
  console.log(
    `Precompressed ${results.length} assets in dist/: ` +
      `${(totals.raw / 1024).toFixed(1)} KB raw -> ` +
      `${(totals.br / 1024).toFixed(1)} KB br, ` +
      `${(totals.gz / 1024).toFixed(1)} KB gz`,
  );
}

main().catch((err) => {
  console.error('Failed to precompress dist/ assets:', err);
  process.exit(1);
});
