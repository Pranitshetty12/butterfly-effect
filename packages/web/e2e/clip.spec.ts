import { mkdirSync } from 'node:fs';
import { test } from '@playwright/test';
import type { Page } from '@playwright/test';

/**
 * Records the README clip of the map. Run with CLIP=1 CHANNEL=chrome.
 * The page's clock only moves when told to, in steps of one 120 Hz frame, so the clip
 * is exactly what a fast machine shows, however long each screenshot takes.
 */
test.skip(!process.env.CLIP, 'only when the clip is wanted');

const FRAME = 1000 / 30;
const STEPS = 4;

test('record the map', async ({ page }) => {
  test.setTimeout(1_500_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.addInitScript(() => {
    const later = window.setTimeout.bind(window);
    let time = 1000;
    let next = 1;
    let frames = new Map<number, FrameRequestCallback>();
    const timers = new Map<number, { due: number; run: () => void }>();
    performance.now = () => time;
    window.requestAnimationFrame = (callback) => {
      frames.set(++next, callback);
      return next;
    };
    window.cancelAnimationFrame = (id) => void frames.delete(id);
    window.setTimeout = ((callback: () => void, ms = 0) => {
      if (ms < 5) return later(callback, 0);
      timers.set(++next, { due: time + ms, run: callback });
      return next;
    }) as typeof window.setTimeout;
    const clear = window.clearTimeout.bind(window);
    window.clearTimeout = (id) => {
      if (!timers.delete(id as number)) clear(id);
    };
    (window as unknown as { advance: (ms: number) => Promise<void> }).advance = async (ms) => {
      time += ms;
      for (const [id, timer] of [...timers]) {
        if (timer.due > time) continue;
        timers.delete(id);
        timer.run();
      }
      const due = frames;
      frames = new Map();
      for (const callback of due.values()) callback(time);
      // Let React and promises finish what this frame started.
      await new Promise<void>((resolve) => later(() => resolve(), 0));
      for (const animation of document.getAnimations()) {
        animation.pause();
        const end = Number(animation.effect?.getComputedTiming().endTime ?? 0);
        const now = Number(animation.currentTime ?? 0) + ms;
        if (now >= end) animation.finish();
        else animation.currentTime = now;
      }
    };
  });
  const advance = async (ms: number): Promise<void> => {
    await page.evaluate(
      async ([total, steps]) => {
        for (let i = 0; i < steps!; i++) await (window as unknown as { advance: (ms: number) => Promise<void> }).advance(total! / steps!);
      },
      [ms, STEPS],
    );
  };
  await page.goto('/r/currency-rounding/map');
  for (let i = 0; i < 160; i++) {
    await advance(FRAME);
    if (i < 20) await new Promise((resolve) => setTimeout(resolve, 100));
  }
  await page.evaluate(() => {
    const dot = document.createElement('div');
    dot.id = 'clip-cursor';
    dot.style.cssText = 'position:fixed;left:0;top:0;width:26px;height:26px;pointer-events:none;z-index:9999';
    dot.innerHTML = '<svg viewBox="0 0 26 26" width="26" height="26"><path d="M3 2l17 9.5-7.6 2-3.9 7z" fill="#fff" stroke="#0b2430" stroke-width="1.6" stroke-linejoin="round"/></svg>';
    document.body.append(dot);
    addEventListener('mousemove', (event) => (dot.style.transform = `translate(${event.clientX - 3}px,${event.clientY - 2}px)`), true);
  });

  const sharp = (await import('sharp')).default;
  const frames: { image: Buffer; delay: number }[] = [];
  let scene = 0;
  let at = { x: 760, y: 560 };
  await page.mouse.move(at.x, at.y);

  const shoot = async (): Promise<void> => {
    scene += FRAME;
    await advance(FRAME);
    const image = await page.screenshot({ type: 'png' });
    const last = frames.at(-1);
    if (last?.image.equals(image)) last.delay += FRAME;
    else frames.push({ image, delay: FRAME });
  };
  const hold = async (ms: number): Promise<void> => {
    for (let t = 0; t < ms; t += FRAME) await shoot();
  };
  const glide = async (to: { x: number; y: number }, ms: number): Promise<void> => {
    const from = at;
    const steps = Math.round(ms / FRAME);
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      const ease = t * t * (3 - 2 * t);
      await page.mouse.move(from.x + (to.x - from.x) * ease, from.y + (to.y - from.y) * ease);
      await shoot();
    }
    at = to;
  };
  const centre = async (locator: ReturnType<Page['getByRole']>): Promise<{ x: number; y: number }> => {
    const box = (await locator.boundingBox())!;
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  };
  const click = async (): Promise<void> => {
    await page.mouse.down();
    await page.mouse.up();
  };

  await hold(500);
  await glide(await centre(page.getByRole('button', { name: 'Everything' })), 700);
  await click();
  await hold(1600);
  await glide(await centre(page.getByRole('button', { name: 'Replay' })), 700);
  await click();
  await hold(3600);
  const mark = await page.evaluate(() => {
    const label = [...document.querySelectorAll('.map-label')].find((item) => item.textContent === 'GET /api/invoices') as HTMLElement;
    const box = label.getBoundingClientRect();
    return { x: label.classList.contains('left') ? box.right + 14 : box.left - 14, y: box.top + box.height / 2 };
  });
  await glide(mark, 800);
  await click();
  await hold(2000);
  if (!page.url().includes('invoices')) throw new Error(`The wrong part was selected: ${page.url()}`);
  await page.getByRole('application').press('Enter');
  await hold(2600);
  await page.getByRole('button', { name: 'Fit' }).evaluate((button: HTMLElement) => button.click());
  await hold(1200);
  await page.getByRole('application').press('Escape');
  await hold(1600);

  mkdirSync('../../docs/images', { recursive: true });
  const images = await Promise.all(frames.map((frame) => sharp(frame.image).resize(1200).png().toBuffer()));
  const out = await sharp(images, { join: { animated: true } })
    .webp({ quality: 76, effort: 5, delay: frames.map((frame) => Math.round(frame.delay)), loop: 0, smartSubsample: true })
    .toFile('../../docs/images/map.webp');
  console.log(`${frames.length} frames, ${Math.round(scene / 100) / 10} s, ${Math.round(out.size / 1024)} KB`);
  await sharp(images[Math.floor(images.length * 0.45)]!).jpeg({ quality: 80 }).toFile('screens/clip-mid.jpg');
  await sharp(images[Math.floor(images.length * 0.78)]!).jpeg({ quality: 80 }).toFile('screens/clip-late.jpg');
});
