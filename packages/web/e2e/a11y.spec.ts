import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

const PAGES = [
  ['landing', '/'],
  ['changes', '/changes'],
  ['findings', '/r/currency-rounding'],
  ['map', '/r/currency-rounding/map'],
  ['map-node', '/r/currency-rounding/map?node=route%3AGET%20%2Fapi%2Forders%2F%3Aid%2Finvoice'],
  ['list', '/r/currency-rounding/map?view=list'],
  ['proof', '/r/currency-rounding/proof'],
  ['code', '/r/currency-rounding/code'],
  ['tests', '/r/currency-rounding/tests'],
  ['refactor', '/r/refactor-only'],
  ['evaluation', '/evaluation'],
  ['missing', '/r/none'],
] as const;

for (const theme of ['dark', 'light'] as const) {
  for (const [name, path] of PAGES) {
    test(`${name} has no accessibility violations in ${theme}`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
      await page.goto(path);
      await page.locator('h1').first().waitFor();
      await page.waitForTimeout(400);
      const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
      expect(violations.map((item) => `${item.id}: ${item.nodes.map((node) => node.target.join(' ')).join(', ').slice(0, 300)}`)).toEqual([]);
    });
  }
}

for (const [width, height] of [[390, 844], [768, 1024], [1440, 900], [1920, 1080]] as const) {
  test(`nothing scrolls sideways at ${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    for (const [, path] of PAGES) {
      await page.goto(path);
      await page.locator('h1').first().waitFor();
      const extra = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(`${path} ${extra}`).toBe(`${path} 0`);
    }
  });
}

test('every control on the map page is reachable by keyboard with a visible focus', async ({ page }) => {
  await page.goto('/r/currency-rounding/map');
  await page.getByRole('heading', { name: 'The drop' }).waitFor();
  const seen = new Set<string>();
  for (let i = 0; i < 40; i++) {
    await page.keyboard.press('Tab');
    const info = await page.evaluate(() => {
      const element = document.activeElement as HTMLElement;
      if (element === document.body) return { name: '', outline: '' };
      return { name: element.getAttribute('aria-label') ?? element.textContent ?? '', outline: getComputedStyle(element).outlineStyle };
    });
    seen.add(info.name.trim());
    if (info.name) expect(info.outline, info.name).not.toBe('none');
  }
  for (const name of ['Map', 'List', 'Proven only', 'Everything', 'Fit', 'Save image', 'Find on the map']) expect([...seen]).toContain(name);
});
