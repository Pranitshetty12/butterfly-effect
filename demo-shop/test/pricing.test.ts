import { expect, test } from 'vitest';
import { lineTotal, orderDiscount, priceOrder } from '../src/domain/pricing.ts';
import { shippingCost } from '../src/domain/shipping.ts';

const at = new Date('2026-01-10T12:00:00Z');

test('multiplies a line', () => {
  expect(lineTotal(250, 4)).toBe(1000);
});

test('shipping grows with the item count and stops at the cap', () => {
  expect(shippingCost(1000, 1)).toBe(595);
  expect(shippingCost(1000, 3)).toBe(845);
  expect(shippingCost(1000, 99)).toBe(1995);
  expect(shippingCost(8000, 1)).toBe(0);
  expect(shippingCost(0, 0)).toBe(0);
});

test('takes the better of code and loyalty', () => {
  const rule = { code: 'T', kind: 'fixed' as const, value: 100, minSpendCents: 0, expiresAt: null };
  expect(orderDiscount(10_000, 'gold', rule, at).cents).toBe(500);
  expect(orderDiscount(1_000, 'gold', rule, at).cents).toBe(100);
});

test('totals add up', () => {
  const quote = priceOrder(
    [
      { sku: 'A', unitPriceCents: 1400, quantity: 2, taxClass: 'standard' },
      { sku: 'B', unitPriceCents: 950, quantity: 1, taxClass: 'food' },
    ],
    'NY',
    'silver',
    null,
    at,
  );
  expect(quote.subtotalCents).toBe(3750);
  expect(quote.discountCents).toBe(75);
  expect(quote.totalCents).toBe(quote.subtotalCents - quote.discountCents + quote.shippingCents + quote.taxCents);
});
