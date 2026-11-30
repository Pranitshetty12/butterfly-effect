import { expect, test } from '@playwright/test';

test('dragging the rounding point sends a ripple and changes the invoice', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByText('the water is still')).toBeVisible();
  const slider = page.getByLabel('Drag the rounding point');
  await slider.focus();
  await slider.press('End');
  await expect(page.getByText('One number changed, and it reaches 6 of 7 product areas.')).toBeVisible();
  await expect(page.getByRole('region', { name: 'Where it reaches people' })).toContainText('$10.30');
  await expect(page.getByRole('cell', { name: '$0.35' })).toBeVisible();
  await expect(page.getByText(/Recorded engine output/)).toBeVisible();
  await slider.press('Home');
  await expect(page.getByText('the water is still')).toBeVisible();
});

test('the whole demo: ripple, proof, copied test, fix', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('link', { name: 'See all findings' }).click();
  await expect(page.getByRole('heading', { name: 'One number changed, and it reaches 6 of 7 product areas.' })).toBeVisible();
  await page.getByRole('link', { name: 'Proof', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'GET /api/orders/:id/invoice' })).toBeVisible();
  await expect(page.getByRole('list', { name: '5 of 5 repeats differed' })).toBeVisible();
  await page.getByRole('button', { name: 'Copy the test' }).click();
  await expect(page.getByRole('button', { name: 'Copied' })).toBeVisible();
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  expect(copied).toContain("import { buildApp } from \"../src/server/app.ts\"");
  expect(copied).toContain('$10.31');
  await page.goto('/r/currency-fixed');
  await expect(page.getByRole('heading', { name: 'No difference was found.' })).toBeVisible();
});
