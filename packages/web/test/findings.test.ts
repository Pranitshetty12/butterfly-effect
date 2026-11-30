import { readFileSync } from 'node:fs';
import { expandReport } from '@butterfly/runner';
import type { CompactReport } from '@butterfly/runner';
import { describe, expect, test } from 'vitest';
import { fieldName, findingsOf, valueChange } from '../src/lib/findings.ts';

const recorded = (id: string) => findingsOf(expandReport(JSON.parse(readFileSync(new URL(`../../../fixtures/recorded/${id}.json`, import.meta.url), 'utf8')) as CompactReport));

describe('recorded reports read plainly', () => {
  test('the hero change', () => {
    const found = recorded('currency-rounding');
    expect(found.verdict).toBe('One number changed, and 6 of 7 product areas show it.');
    expect(found.tone).toBe('changed');
    expect(found.rules[0]).toMatchObject({ name: 'roundCents', call: 'roundCents(0.5)', change: { before: '1', after: '0' } });
    const orders = found.areas.find((area) => area.name === 'Orders and invoices')!;
    expect(orders.status).toBe('changed');
    expect(orders.requests.map((request) => request.change)).toContainEqual({ what: 'total', before: '$10.31', after: '$10.30' });
    expect(found.areas.find((area) => area.name === 'Inventory desk')!.status).toBe('checked');
    expect(found.stored).toEqual(['Order', 'Invoice', 'InvoiceLine']);
  });
  test('a change no screen showed', () => {
    const found = recorded('discount-boundary');
    expect(found.verdict).toBe('4 functions now answer differently, but no screen showed it.');
    expect(found.areas.some((area) => area.status === 'changed')).toBe(false);
  });
  test('a new order of the same items', () => {
    const [area] = recorded('sort-order').areas;
    expect(area!.requests[0]!.change.what).toMatch(/^same \d items in a new order/);
  });
  test('requests that now fail', () => {
    const found = recorded('nullable-field');
    expect(found.detail).toContain('3 requests now fail');
    expect(found.areas[0]!.requests[0]!.change).toEqual({ what: 'answer', before: 'works (200)', after: 'fails (500)' });
  });
  test('a harmless refactor claims nothing, and never says safe', () => {
    const found = recorded('refactor-only');
    expect(found).toMatchObject({ verdict: 'No difference was found.', tone: 'calm', rules: [] });
    expect(`${found.verdict} ${found.detail}`).not.toMatch(/\bsafe\b/i);
  });
});

test('field names become words', () => {
  expect(fieldName('lines[0].taxCents')).toBe('line 1 tax (cents)');
  expect(fieldName('quote.totalCents')).toBe('quote total (cents)');
  expect(fieldName('list[2].name')).toBe('item 3 name');
});

test('picks the field a person would notice', () => {
  expect(valueChange({ id: 1, lines: [{ tax: '$1' }], total: '$5' }, { id: 2, lines: [{ tax: '$2' }], total: '$6' })).toEqual({ what: 'total', before: '$5', after: '$6' });
  expect(valueChange(1, 0)).toEqual({ what: 'result', before: '1', after: '0' });
});
