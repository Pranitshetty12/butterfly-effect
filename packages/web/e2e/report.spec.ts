import { expect, test } from '@playwright/test';

const HERO = '/r/currency-rounding';
const MAP = `${HERO}/map`;

test('the findings read in one sentence and lead to proof', async ({ page }) => {
  await page.goto(HERO);
  const seen = page.getByRole('region', { name: 'Where people see it' });
  await expect(seen.getByText('Orders and invoices')).toBeVisible();
  await expect(seen).toContainText('$10.31');
  await expect(seen).toContainText('Inventory desk');
  await expect(page.getByRole('region', { name: 'Functions that answer differently' })).toContainText('roundCents');
  await page.getByRole('link', { name: 'See the proof' }).click();
  await expect(page.getByRole('heading', { name: 'What differs' })).toBeVisible();
});

test('a change nothing could be proven about says so plainly', async ({ page }) => {
  await page.goto('/r/refactor-only');
  await expect(page.getByRole('heading', { name: 'No difference was found.' })).toBeVisible();
  await expect(page.getByText(/does not remove it/)).toBeVisible();
  await page.goto('/r/discount-boundary');
  await expect(page.getByRole('heading', { name: /but no screen showed it/ })).toBeVisible();
});

test('the map starts with what is proven and can show everything', async ({ page }) => {
  await page.goto(`${MAP}?view=list`);
  await expect(page.getByRole('button', { name: /^roundCents/ })).toBeVisible();
  await expect(page.getByRole('button', { name: /^dueDay/ })).toHaveCount(0);
  await page.getByRole('button', { name: 'Everything' }).click();
  await expect(page.getByRole('button', { name: /^dueDay/ })).toHaveCount(1);
});

test('the map can be driven from the keyboard', async ({ page }) => {
  await page.goto(MAP);
  const map = page.getByRole('application', { name: /Ripple map/ });
  await map.focus();
  await map.press('ArrowRight');
  await expect(page).toHaveURL(/node=.*ROUNDING_POINT/);
  await map.press('ArrowUp');
  await expect(page).not.toHaveURL(/node=[^&]*ROUNDING_POINT/);
  await expect(page.getByRole('heading', { name: 'How it gets here' })).toBeVisible();
  await map.press('Escape');
  await expect(page.getByRole('heading', { name: 'The drop' })).toBeVisible();
});

test('search finds a part and shows its path', async ({ page }) => {
  await page.goto(MAP);
  await page.getByRole('searchbox', { name: 'Find on the map' }).fill('/invoice');
  await page.getByRole('button', { name: /GET \/api\/orders\/:id\/invoice/ }).click();
  await expect(page.getByRole('complementary', { name: 'Details' }).getByText('Proven', { exact: true })).toBeVisible();
  await expect(page.getByText(/calls roundCents/)).toBeVisible();
});

test('the list holds what the map holds', async ({ page }) => {
  await page.goto(`${MAP}?view=list`);
  for (const ring of ['Rules', 'Services', 'Tables', 'Routes', 'Screens', 'Features']) await expect(page.getByRole('region', { name: ring, exact: true })).toBeVisible();
  await page.getByRole('button', { name: /^roundCents/ }).click();
  await expect(page).toHaveURL(/roundCents/);
});

test('filters hide rings and labels', async ({ page }) => {
  await page.goto(`${MAP}?view=list`);
  await page.getByRole('button', { name: 'Everything' }).click();
  await page.getByRole('button', { name: 'Filter' }).click();
  await page.getByRole('checkbox', { name: 'Possible' }).uncheck();
  await page.getByRole('checkbox', { name: 'Tables' }).uncheck();
  await expect(page.getByRole('region', { name: 'Tables', exact: true })).toBeHidden();
  await expect(page.getByRole('region', { name: 'Features', exact: true }).getByText('Possible')).toBeHidden();
});

test('replay and the scrubber', async ({ page }) => {
  await page.goto(MAP);
  const scrubber = page.getByLabel('How far the ripple has travelled');
  await scrubber.fill('0.4');
  await expect(scrubber).toHaveAttribute('aria-valuetext', '40 percent');
  await page.getByRole('button', { name: 'Play' }).click();
  await expect(page.getByRole('button', { name: 'Replay' })).toBeVisible({ timeout: 20_000 });
});

test('a difference can be marked as expected', async ({ page }) => {
  await page.goto('/r/discount-boundary/proof');
  const expected = page.getByRole('button', { name: 'Expected', exact: true });
  await expect(expected).toBeVisible();
  if ((await expected.getAttribute('aria-pressed')) === 'true') await expected.click();
  await expected.click();
  await expect(expected).toHaveAttribute('aria-pressed', 'true');
  await page.reload();
  await expect(expected).toHaveAttribute('aria-pressed', 'true');
});

test('code and tests are linked to the graph', async ({ page }) => {
  await page.goto(`${HERO}/code`);
  await expect(page.getByRole('region', { name: /Changes in src\/domain\/money.ts/ })).toContainText('0.49');
  await page.getByRole('link', { name: /^roundCents/ }).click();
  await expect(page).toHaveURL(/node=/);
  await page.goto(`${HERO}/tests`);
  await expect(page.getByText('money › takes a portion')).toBeVisible();
  await expect(page.getByText('fails on the new version')).toBeVisible();
});

test('the palette jumps anywhere', async ({ page }) => {
  await page.goto(HERO);
  await expect(page.getByRole('link', { name: 'See the proof' })).toBeVisible();
  await page.keyboard.press('Control+k');
  await page.getByRole('combobox', { name: 'Search commands' }).fill('lineTax');
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/lineTax/);
});

test('saving an image downloads a PNG', async ({ page }) => {
  await page.goto(HERO);
  const [file] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Save image' }).click()]);
  expect(file.suggestedFilename()).toBe('butterfly-currency-rounding.png');
});

test('reduced motion shows the finished ripple at once', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(MAP);
  await expect(page.getByRole('button', { name: 'Replay' })).toBeVisible();
});

test('waiting, missing and failing states', async ({ page }) => {
  await page.goto('/r/not-a-report');
  await expect(page.getByRole('heading', { name: 'Nothing is recorded here' })).toBeVisible();
  await page.goto('/nowhere');
  await expect(page.getByRole('heading', { name: 'There is nothing at this address' })).toBeVisible();
  await page.route('**/api/reports', (route) => route.fulfill({ status: 500, json: { message: 'The disk is full.' } }));
  await page.goto('/changes');
  await expect(page.getByText('The disk is full.')).toBeVisible();
  await page.unroute('**/api/reports');
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByRole('heading', { name: 'Changes to the Tidewater Shop' })).toBeVisible();
});
