import fs from 'node:fs';
import path from 'node:path';
import { test, expect } from '@playwright/test';

test('dist/index.html inlines built CSS and loads external stylesheet asynchronously without render-blocking links', async ({ request }) => {
  const distHtmlPath = path.resolve('dist/index.html');
  const distHtml = fs.readFileSync(distHtmlPath, 'utf8');

  const assetsDir = path.resolve('dist/assets');
  const entryCss = fs.readdirSync(assetsDir).find((f) => /^index-.*\.css$/.test(f));
  expect(entryCss, 'Expected built index-*.css asset in dist/assets').toBeTruthy();

  const cssContent = fs.readFileSync(path.join(assetsDir, entryCss), 'utf8');
  const escapedCss = cssContent.replace(/<\/style/gi, '<\\/style');
  const expectedHref = `/assets/${entryCss}`;

  // Inline <style> block contains the full purged CSS
  expect(distHtml).toContain(`<style>${escapedCss}</style>`);

  // Strip <noscript>...</noscript> blocks before checking for render-blocking stylesheet links
  const htmlWithoutNoscript = distHtml.replace(/<noscript\b[^>]*>[\s\S]*?<\/noscript>/gi, '');
  const stylesheetLinks = htmlWithoutNoscript.match(/<link\b[^>]*\brel=(['"])stylesheet\1[^>]*>/gi) || [];
  expect(stylesheetLinks.length).toBe(1);

  const asyncLink = stylesheetLinks[0];
  expect(asyncLink).toContain(`href="${expectedHref}"`);
  expect(asyncLink).toMatch(/\bmedia=(['"])print\1/i);
  expect(asyncLink).toMatch(/\bonload=(['"])this\.media='all'\1/i);

  // <noscript> fallback preserves stylesheet loading without JS
  expect(distHtml).toMatch(
    new RegExp(`<noscript>\\s*<link\\b[^>]*\\brel=(['"])stylesheet\\1[^>]*\\bhref=(['"])${expectedHref.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\2[^>]*>\\s*</noscript>`, 'i'),
  );

  // Served HTML from / matches dist/index.html
  const res = await request.get('/', { headers: { 'Accept-Encoding': 'identity' } });
  expect(res.ok()).toBeTruthy();
  expect(await res.text()).toBe(distHtml);
});

test('pages render styled content without render-blocking stylesheet links', async ({ page }) => {
  for (const route of ['/', '/shop', '/product/amber-bloom']) {
    await page.goto(route);
    await page.waitForLoadState('networkidle');

    // Verify inline style rules are active in document.styleSheets
    const styleInfo = await page.evaluate(() => {
      const inlineStyles = [...document.querySelectorAll('head style')];
      const hasBundledCss = inlineStyles.some((el) => (el.textContent || '').length > 5000);
      const blockingLinks = [...document.querySelectorAll('link[rel="stylesheet"]')].filter(
        (el) => !el.closest('noscript') && !el.hasAttribute('onload'),
      );
      return { hasBundledCss, blockingLinkCount: blockingLinks.length };
    });

    expect(styleInfo.hasBundledCss).toBe(true);
    expect(styleInfo.blockingLinkCount).toBe(0);
  }
});
