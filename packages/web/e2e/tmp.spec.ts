import { test } from '@playwright/test';
test('trace', async ({ page, browser }) => {
  test.setTimeout(90000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/r/currency-rounding/map'); await page.waitForTimeout(4500);
  await browser.startTracing(page, { path: 'test-results/t.json', categories: ['devtools.timeline', 'disabled-by-default-devtools.timeline', 'gpu', 'cc'] });
  await page.getByRole('button', { name: 'Everything' }).click(); await page.waitForTimeout(1200);
  await browser.stopTracing();
});
