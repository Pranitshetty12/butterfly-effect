import { test } from '@playwright/test';

/** Not assertions: pictures for the polish loop. Run with SCREENS=1. */
test.skip(!process.env.SCREENS, 'only when pictures are wanted');

const SCREENS = [
  ['landing', '/'],
  ['landing-moved', '/#moved'],
  ['changes', '/changes'],
  ['findings', '/r/currency-rounding'],
  ['findings-fails', '/r/nullable-field'],
  ['map', '/r/currency-rounding/map'],
  ['map-node', '/r/currency-rounding/map?node=route%3AGET%20%2Fapi%2Forders%2F%3Aid%2Finvoice'],
  ['list', '/r/currency-rounding/map?view=list'],
  ['proof-route', '/r/currency-rounding/proof'],
  ['proof-function', '/r/currency-rounding/proof?proof=proof%3Asrc%2Fdomain%2Fmoney.ts%23roundCents'],
  ['code', '/r/currency-rounding/code'],
  ['tests', '/r/currency-rounding/tests'],
  ['refactor', '/r/refactor-only'],
  ['evaluation', '/evaluation'],
  ['missing', '/r/none'],
] as const;

for (const [width, height] of [[390, 844], [768, 1024], [1440, 900], [1920, 1080]] as const) {
  for (const theme of width === 1440 ? (['dark', 'light'] as const) : (['dark'] as const)) {
    test(`pictures at ${width} ${theme}`, async ({ page }) => {
      test.setTimeout(240_000);
      await page.setViewportSize({ width, height });
      await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
      for (const [name, path] of SCREENS) {
        await page.goto(path);
        await page.locator('h1').first().waitFor();
        if (name === 'landing-moved') await page.getByLabel('Drag the rounding point').press('End');
        await page.waitForTimeout(1200);
        await page.screenshot({ path: `screens/${name}-${width}-${theme}.jpg`, type: 'jpeg', quality: 72 });
      }
    });
  }
}
