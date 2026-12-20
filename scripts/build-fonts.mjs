import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import subsetFont from 'subset-font';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, '..');
const PUBLIC_FONTS = path.join(ROOT, 'public', 'fonts');
const DIST_FONTS = path.join(ROOT, 'dist', 'fonts');

const CODEPOINT_RANGES = [
  [0x0020, 0x007e], // Basic Latin
  [0x00a0, 0x00ff], // Latin-1 Supplement
  [0x2013, 0x2014], // En dash, em dash
  [0x2018, 0x2019], // Left/right single quotation marks
  [0x201c, 0x201d], // Left/right double quotation marks
  [0x2026, 0x2026], // Horizontal ellipsis
  [0x2212, 0x2212], // Minus sign
  [0x2605, 0x2605], // Black star
];

function buildSubsetText(ranges) {
  const chars = [];
  for (const [start, end] of ranges) {
    for (let cp = start; cp <= end; cp += 1) {
      chars.push(String.fromCodePoint(cp));
    }
  }
  return chars.join('');
}

const DEFAULT_LAYOUT_FEATURES = [
  'kern',
  'liga',
  'ccmp',
  'locl',
  'mark',
  'mkmk',
  'rlig',
  'calt',
];

const FONTS = [
  {
    name: 'Fraunces',
    srcFile: 'Fraunces.ttf',
    baselineFile: 'Fraunces.woff2',
    outFile: 'Fraunces.woff2',
    variationAxes: {
      SOFT: 0,
      WONK: 1,
      wght: { min: 400, max: 600 },
    },
  },
  {
    name: 'Work Sans',
    srcFile: 'WorkSans.ttf',
    baselineFile: 'WorkSans.woff2',
    outFile: 'WorkSans.woff2',
    variationAxes: {
      wght: { min: 400, max: 700 },
    },
  },
];

async function main() {
  const start = Date.now();
  await fs.mkdir(DIST_FONTS, { recursive: true });
  const subsetText = buildSubsetText(CODEPOINT_RANGES);

  let totalBefore = 0;
  let totalAfter = 0;

  for (const font of FONTS) {
    const srcPath = path.join(PUBLIC_FONTS, font.srcFile);
    const baselinePath = path.join(PUBLIC_FONTS, font.baselineFile);
    const outPath = path.join(DIST_FONTS, font.outFile);

    const [srcBuf, baselineStat] = await Promise.all([
      fs.readFile(srcPath),
      fs.stat(baselinePath),
    ]);

    const subsetBuf = await subsetFont(srcBuf, subsetText, {
      targetFormat: 'woff2',
      variationAxes: font.variationAxes,
      keepFeatures: DEFAULT_LAYOUT_FEATURES,
    });

    await fs.writeFile(outPath, subsetBuf);

    const beforeBytes = baselineStat.size;
    const afterBytes = subsetBuf.length;
    totalBefore += beforeBytes;
    totalAfter += afterBytes;

    const savingsPct = (((beforeBytes - afterBytes) / beforeBytes) * 100).toFixed(1);
    console.log(
      `Subset ${font.outFile}: ${beforeBytes.toLocaleString()} B -> ${afterBytes.toLocaleString()} B (-${savingsPct}%)`,
    );
  }

  const totalSavingsPct = (((totalBefore - totalAfter) / totalBefore) * 100).toFixed(1);
  const elapsed = ((Date.now() - start) / 1000).toFixed(2);
  console.log(
    `Subset ${FONTS.length} WOFF2 fonts in dist/fonts/: ` +
      `${totalBefore.toLocaleString()} B -> ${totalAfter.toLocaleString()} B ` +
      `(-${totalSavingsPct}%) in ${elapsed}s`,
  );
}

main().catch((err) => {
  console.error('Failed to subset fonts:', err);
  process.exit(1);
});
