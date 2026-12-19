import { test, expect } from '@playwright/test';

test('inlines font rules, avoids legacy font CSS requests, and loads WOFF2 fonts once', async ({ page }) => {
  const requestedUrls = [];
  const woff2Responses = [];

  page.on('request', (req) => {
    requestedUrls.push(req.url());
  });

  page.on('response', (res) => {
    const url = res.url();
    if (/\/fonts\/(Fraunces|WorkSans)\.woff2(\?|$)/.test(url)) {
      woff2Responses.push({
        url,
        status: res.status(),
        contentType: res.headers()['content-type'] || '',
      });
    }
  });

  await page.goto('/');
  await page.waitForLoadState('networkidle');

  // Legacy font stylesheets and TTF files must not be fetched.
  expect(requestedUrls.filter((u) => /\/css\/fonts\.css(\?|$)/.test(u))).toEqual([]);
  expect(requestedUrls.filter((u) => /\/css\/typography\.css(\?|$)/.test(u))).toEqual([]);
  expect(requestedUrls.filter((u) => /\/fonts\/(Fraunces|WorkSans)\.ttf(\?|$)/.test(u))).toEqual([]);

  // Both WOFF2 fonts should return HTTP 200 and be fetched once each (no preload double-fetch).
  const fraunces = woff2Responses.filter((r) => r.url.includes('/fonts/Fraunces.woff2'));
  const workSans = woff2Responses.filter((r) => r.url.includes('/fonts/WorkSans.woff2'));
  expect(fraunces).toHaveLength(1);
  expect(workSans).toHaveLength(1);
  expect(fraunces[0].status).toBe(200);
  expect(workSans[0].status).toBe(200);

  // document.fonts must report both Fraunces and Work Sans as loaded.
  const loadedFamilies = await page.evaluate(async () => {
    await document.fonts.ready;
    return [...document.fonts]
      .filter((f) => f.status === 'loaded')
      .map((f) => f.family.replace(/^['"]|['"]$/g, ''));
  });
  expect(loadedFamilies).toContain('Fraunces');
  expect(loadedFamilies).toContain('Work Sans');

  // Computed font-family stacks on display heading and body remain unchanged.
  const computed = await page.evaluate(() => ({
    h1: getComputedStyle(document.querySelector('h1')).fontFamily,
    body: getComputedStyle(document.body).fontFamily,
  }));
  expect(computed.h1).toContain('Fraunces');
  expect(computed.body).toContain('Work Sans');
});
