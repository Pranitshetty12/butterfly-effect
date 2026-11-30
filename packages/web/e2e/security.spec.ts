import { expect, test } from '@playwright/test';

const EVIL = '<img src=x onerror="window.pwned=1"><script>window.pwned=1</script>';

test('repository text never runs', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.route('**/api/reports/evil', async (route) => {
    const response = await route.fetch({ url: 'http://localhost:4411/api/reports/currency-rounding' });
    const body = await response.json();
    const poison = (value: unknown): unknown => {
      if (Array.isArray(value)) return value.map(poison);
      if (value && typeof value === 'object') {
        return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, ['name', 'reason', 'file', 'detail', 'before', 'after', 'argsText', 'test', 'story', 'title', 'headline', 'project', 'url', 'key', 'error'].includes(key) && typeof item === 'string' ? EVIL + item : poison(item)]));
      }
      return value;
    };
    body.report = poison(body.report);
    body.summary = { ...(poison(body.summary) as object), id: 'evil' };
    await route.fulfill({ json: body });
  });
  for (const tab of ['', '/map', '/map?view=list', '/map?node=route%3AGET%20%2Fapi%2Forders%2F%3Aid%2Finvoice', '/proof', '/code', '/tests']) {
    await page.goto(`/r/evil${tab}`);
    await expect(page.getByRole('heading', { level: 1 })).toContainText('<img src=x');
    await page.waitForTimeout(300);
    expect(await page.evaluate(() => (window as { pwned?: number }).pwned)).toBeUndefined();
    expect(await page.locator('#root img[src="x"]').count()).toBe(0);
  }
  expect(errors).toEqual([]);
});
