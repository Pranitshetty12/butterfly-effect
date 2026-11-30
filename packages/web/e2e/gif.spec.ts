import { mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { test } from '@playwright/test';

/** Makes the README picture. Run with GIF=1 CHANNEL=chrome. */
test.skip(!process.env.GIF, 'only when the picture is wanted');

test('record the hero', async ({ page }) => {
  test.setTimeout(180_000);
  const require = createRequire(import.meta.url);
  const { PNG } = require('pngjs') as typeof import('pngjs');
  const { GIFEncoder, applyPalette, quantize } = require('gifenc') as typeof import('gifenc');
  await page.setViewportSize({ width: 1120, height: 700 });
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.goto('/');
  await page.getByText('the water is still').waitFor();
  await page.waitForTimeout(1200);
  const frames: { data: Uint8Array; width: number; height: number; delay: number }[] = [];
  const shoot = async (delay: number): Promise<void> => {
    const png = PNG.sync.read(await page.screenshot({ scale: 'css' }));
    frames.push({ data: new Uint8Array(png.data), width: png.width, height: png.height, delay });
  };
  await shoot(900);
  const slider = page.getByLabel('Drag the rounding point');
  for (let i = 0; i < 3; i++) await slider.press('ArrowRight');
  const start = Date.now();
  let last = start;
  while (Date.now() - start < 3200) {
    await shoot(80);
    frames.at(-1)!.delay = Math.max(60, Date.now() - last);
    last = Date.now();
  }
  await shoot(2200);
  const gif = GIFEncoder();
  for (const frame of frames) {
    const palette = quantize(frame.data, 128);
    gif.writeFrame(applyPalette(frame.data, palette), frame.width, frame.height, { palette, delay: frame.delay });
  }
  gif.finish();
  mkdirSync('../../docs/images', { recursive: true });
  writeFileSync('../../docs/images/hero.gif', gif.bytes());
  console.log(frames.length, 'frames', gif.bytes().length);
});
