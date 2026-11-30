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

/** The first few interesting numbers come from the change itself and deserve the most attention. */
const FOCUS = 5;

function numbers(interesting: readonly number[]): fc.Arbitrary<number> {
  const special = boundaryNumbers(interesting);
  const focus = boundaryNumbers(interesting.slice(0, FOCUS));
  const fractions = special.filter((value) => !Number.isInteger(value) && Math.abs(value) < 1);
  return fc.oneof(
    { withCrossShrink: true },
    { weight: 3, arbitrary: fc.integer({ min: 0, max: 20 }) },
    { weight: 3, arbitrary: fc.constantFrom(...special) },
    { weight: 3, arbitrary: fc.constantFrom(...focus) },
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

interface Leaf {
  kind: 'number' | 'date';
  value: unknown;
  set: (value: unknown) => void;
}

/** Every plain number and date inside a generated value. Literal types are left alone. */
function leaves(shape: TypeShape, value: unknown, set: (value: unknown) => void, out: Leaf[]): void {
  switch (shape.t) {
    case 'number':
      if (typeof value === 'number') out.push({ kind: 'number', value, set });
      return;
    case 'date':
      if (value instanceof Date) out.push({ kind: 'date', value, set });
      return;
    case 'union':
      for (const option of shape.of) if (option.t === 'number' || option.t === 'date' || option.t === 'object') leaves(option, value, set, out);
      return;
    case 'array':
      if (Array.isArray(value)) value.forEach((item, i) => leaves(shape.of, item, (next) => (value[i] = next), out));
      return;
    case 'object':
      if (typeof value === 'object' && value !== null) {
        const object = value as Record<string, unknown>;
        for (const prop of shape.props) if (prop.name in object) leaves(prop.shape, object[prop.name], (next) => (object[prop.name] = next), out);
      }
      return;
    default:
  }
}

/** Makes two values of the same kind equal. Comparisons change behavior exactly there. */
export function equalise(target: FunctionTarget, args: unknown[], a: number, b: number): unknown[] {
  const copy = structuredClone(args);
  const found: Leaf[] = [];
  target.params.forEach((param, i) => leaves(param.shape, copy[i], (next) => (copy[i] = next), found));
  if (found.length < 2) return copy;
  const from = found[a % found.length]!;
  const others = found.filter((leaf) => leaf !== from && leaf.kind === from.kind);
  if (others.length > 0) others[b % others.length]!.set(from.value);
  return copy;
}

export function argumentsFor(target: FunctionTarget): fc.Arbitrary<unknown[]> {
  const parts = target.params.map((param) => {
    const arbitrary = arbitraryFor(param.shape, target);
    return param.optional ? fc.option(arbitrary, { nil: undefined }) : arbitrary;
  });
  const plain = fc.tuple(...parts) as unknown as fc.Arbitrary<unknown[]>;
  const equal = fc.tuple(plain, fc.nat(999), fc.nat(999)).map(([args, a, b]) => equalise(target, args, a, b));
  return fc.oneof({ weight: 3, arbitrary: plain }, { weight: 1, arbitrary: equal });
}
