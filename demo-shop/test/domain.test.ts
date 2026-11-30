import { expect, test } from 'vitest';
import { addDays, dueDay, shopDay, shopMonth } from '../src/domain/dates.ts';
import { available, canFulfil, reorderQuantity, stockStatus } from '../src/domain/inventory.ts';
import { billingName, invoiceNumber, lineDescription } from '../src/domain/invoice.ts';
import { averageOrderCents, salesByDay, taxByRegion } from '../src/domain/reports.ts';
import { sortProducts } from '../src/domain/sorting.ts';
import { normaliseCode, parseId, parseQuantity } from '../src/domain/validation.ts';

test('days', () => {
  expect(shopDay(new Date('2026-03-02T17:00:00Z'))).toBe('2026-03-02');
  expect(shopMonth(new Date('2026-03-02T17:00:00Z'))).toBe('2026-03');
  expect(dueDay(new Date('2026-03-02T17:00:00Z'))).toBe('2026-03-16');
  expect(addDays(new Date(0), 1).getTime()).toBe(86_400_000);
});

test('stock', () => {
  const level = { onHand: 10, reserved: 4, reorderPoint: 5 };
  expect(available(level)).toBe(6);
  expect(stockStatus(level)).toBe('in-stock');
  expect(canFulfil(level, 7)).toBe(false);
  expect(reorderQuantity({ ...level, onHand: 6 })).toBe(13);
  expect(stockStatus({ ...level, onHand: 4 })).toBe('out');
});

test('invoice text', () => {
  expect(invoiceNumber(7, new Date('2026-03-02T17:00:00Z'))).toBe('INV-202603-00007');
  expect(billingName('Ben', ' Studio ')).toBe('Ben (Studio)');
  expect(lineDescription('A-1', 'Mug')).toBe('Mug [A-1]');
});

test('sorting', () => {
  const list = [
    { sku: 'a', name: 'Lamp', priceCents: 900 },
    { sku: 'b', name: 'Mug', priceCents: 300 },
  ];
  expect(sortProducts(list, 'price-asc').map((item) => item.sku)).toEqual(['b', 'a']);
  expect(sortProducts(list, 'price-desc').map((item) => item.sku)).toEqual(['a', 'b']);
  expect(sortProducts(list, 'name').map((item) => item.sku)).toEqual(['a', 'b']);
});

test('reports', () => {
  const order = { placedAt: new Date('2026-03-02T17:00:00Z'), status: 'placed', region: 'NY', totalCents: 500, taxCents: 40 };
  const list = [order, { ...order, totalCents: 700 }, { ...order, status: 'cancelled' }];
  expect(salesByDay(list)).toEqual([{ day: '2026-03-02', orders: 2, totalCents: 1200 }]);
  expect(taxByRegion(list)).toEqual([{ month: '2026-03', region: 'NY', taxCents: 80 }]);
  expect(averageOrderCents(list)).toBe(600);
  expect(averageOrderCents([])).toBe(0);
});

test('validation', () => {
  expect(parseId('12')).toBe(12);
  expect(() => parseId('x')).toThrow('positive whole number');
  expect(() => parseQuantity(100)).toThrow();
  expect(normaliseCode(' tide10 ')).toBe('TIDE10');
});
