import { mkdirSync, writeFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';

/** Measures the gaps between frames during real interactions. Run with BENCH=1. */
test.skip(!process.env.BENCH, 'only when measuring');

async function frames(page: Page, work: () => Promise<void>) {
  await page.evaluate(() => {
    const state = window as unknown as { gaps: number[]; on: boolean };
    state.gaps = [];
    state.on = true;
    let last = performance.now();
    const step = (now: number): void => {
      state.gaps.push(now - last);
      last = now;
      if (state.on) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  });
  await work();
  const gaps = await page.evaluate(() => {
    const state = window as unknown as { gaps: number[]; on: boolean };
    state.on = false;
    return state.gaps.slice(2).sort((a, b) => a - b);
  });
  const at = (q: number): number => Math.round((gaps[Math.floor(gaps.length * q)] ?? 0) * 10) / 10;
  return { frames: gaps.length, medianMs: at(0.5), p95Ms: at(0.95), worstMs: at(0.999) };
}

test('frames stay short while things move', async ({ page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  const results: Record<string, unknown> = {};
  await page.goto('/');
  const slider = page.getByLabel('Drag the rounding point');
  const box = (await slider.boundingBox())!;
  await page.waitForTimeout(1500);
  results['drag the slider'] = await frames(page, async () => {
    await page.mouse.move(box.x + 10, box.y + box.height / 2);
    await page.mouse.down();
    for (let i = 0; i <= 90; i++) {
      await page.mouse.move(box.x + 10 + ((box.width - 20) * (i <= 45 ? i : 90 - i)) / 45, box.y + box.height / 2);
      await page.waitForTimeout(16);
    }
    await page.mouse.up();
    await page.waitForTimeout(1200);
  });
  await page.goto('/r/currency-rounding');
  results['draw the findings'] = await frames(page, () => page.waitForTimeout(2200));
  await page.goto('/r/currency-rounding/map');
  await page.getByRole('button', { name: 'Everything' }).waitFor();
  await page.waitForTimeout(4500);
  results['morph the map'] = await frames(page, async () => {
    await page.getByRole('button', { name: 'Everything' }).click();
    await page.waitForTimeout(1200);
    await page.getByRole('button', { name: 'Proven only' }).click();
    await page.waitForTimeout(1200);
  });
  mkdirSync('test-results', { recursive: true });
  writeFileSync('test-results/smooth.json', JSON.stringify(results, null, 2));
  console.log(results);
  expect(Object.keys(results)).toHaveLength(3);
});
