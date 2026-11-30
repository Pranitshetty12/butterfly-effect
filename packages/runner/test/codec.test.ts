import fc from 'fast-check';
import { describe, expect, test } from 'vitest';
import { decode, encode, same, toSource } from '../harness/codec.mjs';

const anything = fc.anything({ withDate: true, withMap: true, withSet: true, withBigInt: true, withNullPrototype: false, maxDepth: 4 });

describe('codec', () => {
  test('round trips any plain value', () => {
    fc.assert(
      fc.property(anything, (value) => {
        const wire = JSON.parse(JSON.stringify(encode(value)));
        return same(encode(decode(wire)), encode(value));
      }),
      { numRuns: 300 },
    );
  });

  test.each([
    [0, -0], [1, '1'], [null, undefined], [NaN, null], [[], {}], [new Date(0), '1970-01-01T00:00:00.000Z'], [{ a: undefined }, {}], [new Map(), {}], [1n, 1],
  ])('tells %s from %s', (a, b) => {
    expect(same(encode(a), encode(b))).toBe(false);
  });

  test('ignores key order', () => {
    expect(same(encode({ a: 1, b: 2 }), encode({ b: 2, a: 1 }))).toBe(true);
  });

  test('survives cycles, getters that throw and prototype keys', () => {
    const loop: Record<string, unknown> = {};
    loop.self = loop;
    expect(encode(loop)).toEqual({ self: { $: 'cycle' } });
    expect(encode({ get x() { throw new Error('no'); } })).toMatchObject({ $: 'unreadable' });
    expect(same(encode(decode(encode(JSON.parse('{"__proto__":{"a":1}}')))), encode(JSON.parse('{"__proto__":{"a":1}}')))).toBe(true);
  });

  test('errors keep their name and message', () => {
    expect(encode(new TypeError('x'))).toMatchObject({ $: 'error', name: 'TypeError', message: 'x' });
  });

  test('source text rebuilds the value', () => {
    const value = { a: [1, NaN, -0], at: new Date(5), 'odd key': undefined, big: 9n };
    const rebuilt = new Function(`return ${toSource(encode(value))}`)();
    expect(same(encode(rebuilt), encode(value))).toBe(true);
  });
});
