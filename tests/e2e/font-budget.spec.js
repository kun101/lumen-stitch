import { test, expect } from '@playwright/test';

const COMBINED_FONT_BUDGET_BYTES = 80 * 1024;
const STOREFRONT_NON_ASCII_SYMBOLS = ['©', '·', '×', 'é', 'í', '–', '—', '“', '”', '…', '−', '★'];

test('subsetted WOFF2 fonts stay under combined byte budget and cover storefront symbols', async ({ page }) => {
  const fontPayloads = new Map();

  page.on('response', async (res) => {
    const url = res.url();
    const match = url.match(/\/fonts\/(Fraunces|WorkSans)\.woff2(?:\?|$)/);
    if (!match) return;
    const body = await res.body();
    fontPayloads.set(match[1], {
      status: res.status(),
      bytes: body.length,
    });
  });

  await page.goto('/');
  await page.waitForLoadState('networkidle');

  const fraunces = fontPayloads.get('Fraunces');
  const workSans = fontPayloads.get('WorkSans');

  expect(fraunces).toBeDefined();
  expect(workSans).toBeDefined();
  expect(fraunces.status).toBe(200);
  expect(workSans.status).toBe(200);
  expect(fraunces.bytes).toBeGreaterThan(0);
  expect(workSans.bytes).toBeGreaterThan(0);

  const combinedBytes = fraunces.bytes + workSans.bytes;
  expect(combinedBytes).toBeLessThan(COMBINED_FONT_BUDGET_BYTES);

  // Verify loaded font faces, narrowed weight descriptors, and glyph coverage for non-ASCII symbols.
  const fontChecks = await page.evaluate(async (symbols) => {
    await document.fonts.ready;

    const faces = [...document.fonts]
      .filter((f) => f.status === 'loaded')
      .map((f) => ({
        family: f.family.replace(/^['"]|['"]$/g, ''),
        weight: f.weight,
      }));

    // Verify rendered copy containing non-ASCII symbols uses the loaded fonts.
    const footerText = document.querySelector('footer')?.textContent || '';
    const footerFont = getComputedStyle(document.querySelector('footer')).fontFamily;
    const h1Font = getComputedStyle(document.querySelector('h1')).fontFamily;

    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');

    const symbolCoverage = [];
    for (const family of ['Fraunces', 'Work Sans']) {
      for (const symbol of symbols) {
        const loaded = document.fonts.check(`16px "${family}"`, symbol);
        ctx.font = `400 16px "${family}"`;
        const width = ctx.measureText(symbol).width;
        symbolCoverage.push({ family, symbol, loaded, width });
      }
    }

    return {
      faces,
      footerHasCopyright: footerText.includes('©'),
      footerFont,
      h1Font,
      symbolCoverage,
    };
  }, STOREFRONT_NON_ASCII_SYMBOLS);

  expect(fontChecks.faces).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ family: 'Fraunces', weight: '400 600' }),
      expect.objectContaining({ family: 'Work Sans', weight: '400 700' }),
    ]),
  );

  expect(fontChecks.footerHasCopyright).toBe(true);
  expect(fontChecks.footerFont).toContain('Work Sans');
  expect(fontChecks.h1Font).toContain('Fraunces');

  for (const entry of fontChecks.symbolCoverage) {
    expect(entry.loaded, `${entry.family} should load for ${entry.symbol}`).toBe(true);
    expect(entry.width, `${entry.family} should measure non-zero width for ${entry.symbol}`).toBeGreaterThan(0);
  }
});
