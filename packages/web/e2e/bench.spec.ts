import { mkdirSync, writeFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';

/** Measures drawing. Run with BENCH=1. */
test.skip(!process.env.BENCH, 'only when measuring');

test('drawing speed at 500, 2000 and 5000 nodes', async ({ page }) => {
  test.setTimeout(400_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  const results = [];
  for (const n of [500, 2000, 5000]) {
    await page.goto(`/bench?n=${n}`, { timeout: 60_000 });
    await expect(page.locator('#bench-result')).toContainText('frames', { timeout: 120_000 });
    results.push(JSON.parse((await page.locator('#bench-result').textContent())!));
  }
  const gpu = await page.evaluate(() => {
    const gl = document.createElement('canvas').getContext('webgl');
    const info = gl?.getExtension('WEBGL_debug_renderer_info');
    return info ? String(gl!.getParameter(info.UNMASKED_RENDERER_WEBGL)) : 'unknown';
  });
  mkdirSync('test-results', { recursive: true });
  writeFileSync('test-results/bench.json', JSON.stringify({ gpu, results }, null, 2));
  console.log(gpu, results);
});
