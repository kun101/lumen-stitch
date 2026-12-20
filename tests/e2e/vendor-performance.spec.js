import { test, expect } from '@playwright/test';

test('chat-widget.js is deferred behind a facade until chat-launcher is clicked', async ({ page }) => {
  const chatRequests = [];
  page.on('request', (req) => {
    if (req.url().includes('/vendor/chat-widget.js')) {
      chatRequests.push(req.url());
    }
  });

  await page.goto('/');
  const launcher = page.getByTestId('chat-launcher');
  await expect(launcher).toBeVisible();
  await expect(launcher).toHaveAttribute('aria-expanded', 'false');

  // Give post-load work time to settle and confirm chat-widget.js was never requested.
  await page.waitForTimeout(500);
  expect(chatRequests).toHaveLength(0);

  // Clicking the facade loads chat-widget.js and opens the dialog.
  await launcher.click();
  await expect.poll(() => chatRequests.length).toBe(1);
  await expect(page.getByTestId('chat-launcher')).toHaveAttribute('aria-expanded', 'true');

  const dialog = page.getByRole('dialog', { name: /Chat with Lumen Prints/i });
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText('Hi! How can we help?');
});

test('analytics runs in a Web Worker without injecting a main-thread analytics script tag', async ({ page }) => {
  const collected = [];
  await page.route('**/api/collect', async (route) => {
    const raw = route.request().postData();
    if (raw) {
      collected.push(JSON.parse(raw));
    }
    await route.continue();
  });

  await page.goto('/');
  await expect.poll(() => collected.map((e) => e.type)).toEqual(
    expect.arrayContaining(['page_view']),
  );

  const analyticsScriptCount = await page.evaluate(
    () => document.querySelectorAll('script[src="/vendor/analytics.js"]').length,
  );
  expect(analyticsScriptCount).toBe(0);

  const pulseLoaded = await page.evaluate(() => Boolean(window.pulse && window.pulse.__loaded));
  expect(pulseLoaded).toBe(true);
});

test('chat facade recovers on script error and supports window.Chatterly.open()', async ({ page }) => {
  let failOnce = true;
  await page.route('**/vendor/chat-widget.js', async (route) => {
    if (failOnce) {
      failOnce = false;
      await route.abort('failed');
      return;
    }
    await route.continue();
  });

  await page.goto('/');
  const launcher = page.getByTestId('chat-launcher');
  await expect(launcher).toBeVisible();

  // First click fails to load chat-widget.js; facade should restore data-testid for retry.
  await launcher.click();
  await expect(page.getByTestId('chat-launcher')).toBeVisible();
  await expect(page.getByTestId('chat-launcher')).toHaveAttribute('aria-expanded', 'false');

  // External Chatterly.open() call should trigger lazy load and open the chat dialog.
  await page.evaluate(() => window.Chatterly.open());
  const dialog = page.getByRole('dialog', { name: /Chat with Lumen Prints/i });
  await expect(dialog).toBeVisible();
  await expect(page.getByTestId('chat-launcher')).toHaveAttribute('aria-expanded', 'true');
});
