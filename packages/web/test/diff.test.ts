import fc from 'fast-check';
import { expect, test } from 'vitest';
import { diffLines, foldDiff } from '../src/lib/diff.ts';

const text = fc.array(fc.constantFrom('a', 'b', 'c', ''), { minLength: 1, maxLength: 14 }).map((lines) => lines.join('\n'));
const side = (lines: ReturnType<typeof diffLines>, skip: string) => lines.filter((line) => line.kind !== skip).map((line) => line.text).join('\n');

test('a diff rebuilds both sides', () => {
  fc.assert(fc.property(text, text, (a, b) => side(diffLines(a, b), 'added') === a && side(diffLines(a, b), 'removed') === b));
});

test('one changed line is one removal and one addition', () => {
  expect(diffLines('a\nb\nc', 'a\nx\nc').map((line) => line.kind)).toEqual(['same', 'removed', 'added', 'same']);
});

test('folding keeps the lines around a change', () => {
  const before = Array.from({ length: 40 }, (_, i) => `line ${i}`).join('\n');
  const folded = foldDiff(diffLines(before, before.replace('line 20', 'changed')));
  expect(folded[0]).toEqual({ fold: 17 });
  expect(folded.at(-1)).toEqual({ fold: 16 });
});
