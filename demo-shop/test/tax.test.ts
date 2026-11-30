import { expect, test } from 'vitest';
import { isTaxable, lineTax, taxRate } from '../src/domain/tax.ts';

test('uses the regional rate', () => {
  expect(taxRate('NY', 'standard')).toBe(8875);
  expect(taxRate('OR', 'standard')).toBe(0);
});

test('food and exempt goods carry no tax', () => {
  expect(lineTax(5000, 'NY', 'food')).toBe(0);
  expect(lineTax(5000, 'CA', 'exempt')).toBe(0);
  expect(isTaxable('CA', 'exempt')).toBe(false);
});

test('taxes standard goods', () => {
  expect(lineTax(10_000, 'CA', 'standard')).toBe(725);
});
