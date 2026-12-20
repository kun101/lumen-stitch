import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, '..');
const PUBLIC_IMAGES = path.join(ROOT, 'public', 'images');
const DIST = path.join(ROOT, 'dist');
const DIST_IMAGES = path.join(DIST, 'images');

const WEBP_OPTIONS = { quality: 82, effort: 4 };

const SINGLE_ASSETS = [
  { relPath: 'hero.png', widths: [800, 1200, 1600, 2400] },
  { relPath: 'room.png', widths: [800, 1600] },
  { relPath: 'logo.png', widths: [72] },
];

const DIR_ASSETS = [
  { dir: 'products', widths: [400, 640, 800, 1200] },
  { dir: 'avatars', widths: [112] },
];

function collectJobs() {
  const jobs = [];

  for (const { relPath, widths } of SINGLE_ASSETS) {
    const src = path.join(PUBLIC_IMAGES, relPath);
    const base = relPath.replace(/\.png$/i, '');
    for (const width of widths) {
      jobs.push({
        src,
        dest: path.join(DIST_IMAGES, `${base}-${width}w.webp`),
        width,
      });
    }
  }

  for (const { dir, widths } of DIR_ASSETS) {
    const srcDir = path.join(PUBLIC_IMAGES, dir);
    const entries = fs.readdirSync(srcDir).filter((f) => f.endsWith('.png')).sort();
    for (const file of entries) {
      const src = path.join(srcDir, file);
      const base = file.replace(/\.png$/i, '');
      for (const width of widths) {
        jobs.push({
          src,
          dest: path.join(DIST_IMAGES, dir, `${base}-${width}w.webp`),
          width,
        });
      }
    }
  }

  return jobs;
}

async function runPool(items, concurrency, worker) {
  let index = 0;
  async function next() {
    while (index < items.length) {
      const current = items[index++];
      await worker(current);
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, next));
}

async function main() {
  const start = Date.now();
  // Clean dist/ before writing derived images so vite build (emptyOutDir: false)
  // starts from a clean slate while preserving dist/images/*.webp.
  fs.rmSync(DIST, { recursive: true, force: true });
  fs.mkdirSync(path.join(DIST_IMAGES, 'products'), { recursive: true });
  fs.mkdirSync(path.join(DIST_IMAGES, 'avatars'), { recursive: true });

  const jobs = collectJobs();
  let totalBytes = 0;

  await runPool(jobs, 8, async ({ src, dest, width }) => {
    const info = await sharp(src)
      .resize({ width, withoutEnlargement: true })
      .webp(WEBP_OPTIONS)
      .toFile(dest);
    totalBytes += info.size;
  });

  const elapsed = ((Date.now() - start) / 1000).toFixed(2);
  console.log(`Generated ${jobs.length} WebP variants in dist/images/ (${(totalBytes / 1024 / 1024).toFixed(2)} MB) in ${elapsed}s`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
