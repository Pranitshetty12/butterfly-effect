import fc from 'fast-check';
import type { FunctionTarget, TypeShape } from '@butterfly/analyzer';

/**
 * Numbers likely to sit on a boundary: the literals in the code, their
 * neighbours, the gaps between them, and fractional parts that meet them.
 */
export function boundaryNumbers(interesting: readonly number[]): number[] {
  const out = new Set<number>([0, 1]);
  const sorted = [...new Set(interesting)].filter(Number.isFinite).sort((a, b) => a - b);
  sorted.forEach((value, i) => {
    out.add(value);
    if (Number.isInteger(value)) {
      out.add(value - 1);
      out.add(value + 1);
    } else {
      out.add(1 - value);
    }
    const next = sorted[i + 1];
    if (next !== undefined && next - value < 2) out.add((value + next) / 2);
  });
  return [...out].slice(0, 120);
}

function numbers(interesting: readonly number[]): fc.Arbitrary<number> {
  const special = boundaryNumbers(interesting);
  const fractions = special.filter((value) => !Number.isInteger(value) && Math.abs(value) < 1);
  return fc.oneof(
    { withCrossShrink: true },
    { weight: 3, arbitrary: fc.integer({ min: 0, max: 20 }) },
    { weight: 3, arbitrary: fc.constantFrom(...special) },
    { weight: 3, arbitrary: fc.integer({ min: 0, max: 200_000 }) },
    { weight: 2, arbitrary: fc.integer({ min: 0, max: 4_000 }).map((n) => n / 8) },
    { weight: 2, arbitrary: fc.integer({ min: 0, max: 400_000 }).map((n) => n / 1000) },
    { weight: 1, arbitrary: fc.integer({ min: -5_000, max: -1 }) },
    {
      weight: 2,
      arbitrary: fc.tuple(fc.integer({ min: 0, max: 300 }), fc.constantFrom(...(fractions.length > 0 ? fractions : [0.5]))).map(([n, f]) => n + f),
    },
  );
}

function strings(words: readonly string[]): fc.Arbitrary<string> {
  const plain = fc.string({ maxLength: 8, unit: fc.constantFrom(...'abzAZ09 -_.') });
  if (words.length === 0) return fc.oneof(fc.constant(''), plain);
  return fc.oneof({ withCrossShrink: true }, fc.constant(''), plain, fc.constantFrom(...words), fc.constantFrom(...words).map((word) => ` ${word} `));
}

const DAY = 86_400_000;
const EPOCH = Date.UTC(2026, 0, 1);

function dates(): fc.Arbitrary<Date> {
  return fc.oneof(
    fc.integer({ min: 0, max: 365 * 24 }).map((hour) => new Date(EPOCH + hour * 3_600_000)),
    fc.tuple(fc.integer({ min: 0, max: 365 }), fc.constantFrom(-1, 0, 1, 4 * 3_600_000, 5 * 3_600_000)).map(([day, ms]) => new Date(EPOCH + day * DAY + ms)),
  );
}

export function arbitraryFor(shape: TypeShape, target: Pick<FunctionTarget, 'interesting' | 'words'>): fc.Arbitrary<unknown> {
  const inner = (item: TypeShape): fc.Arbitrary<unknown> => arbitraryFor(item, target);
  switch (shape.t) {
    case 'number':
      return numbers(target.interesting);
    case 'string':
      return strings(target.words);
    case 'boolean':
      return fc.boolean();
    case 'date':
      return dates();
    case 'literal':
      return fc.constant(shape.value);
    case 'undefined':
      return fc.constant(undefined);
    case 'array':
      return fc.array(inner(shape.of), { maxLength: 4 });
    case 'tuple':
      return fc.tuple(...shape.of.map(inner));
    case 'record':
      return fc.dictionary(fc.constantFrom('a', 'b', ...target.words.slice(0, 4)), inner(shape.of), { maxKeys: 3, noNullPrototype: true });
    case 'union':
      return fc.oneof(...shape.of.map(inner));
    case 'object': {
      const entries: Record<string, fc.Arbitrary<unknown>> = {};
      const required: string[] = [];
      for (const prop of shape.props) {
        entries[prop.name] = inner(prop.shape);
        if (!prop.optional) required.push(prop.name);
      }
      return fc.record(entries, { requiredKeys: required, noNullPrototype: true });
    }
  }
}

export function argumentsFor(target: FunctionTarget): fc.Arbitrary<unknown[]> {
  const parts = target.params.map((param) => {
    const arbitrary = arbitraryFor(param.shape, target);
    return param.optional ? fc.option(arbitrary, { nil: undefined }) : arbitrary;
  });
  return fc.tuple(...parts) as unknown as fc.Arbitrary<unknown[]>;
}
