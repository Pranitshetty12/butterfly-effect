import fc from 'fast-check';
import { describe, expect, test } from 'vitest';
import { compare, diffOf } from './helpers.ts';

const base = `export function f(a: number, b: number): number {
  if (a > 1_000) return a * b;
  return 'x'.length;
}`;

describe('ignored edits', () => {
  test.each([
    ['comments', base.replace('if (a', '// why\n  /* big */ if (a')],
    ['whitespace', base.replace(/\n\s*/g, '\n\n      ')],
    ['numeric separators', base.replace('1_000', '1000')],
    ['quotes', base.replace("'x'", '"x"')],
    ['parentheses', base.replace('a * b', '(a) * (b)')],
    ['missing semicolons', base.replaceAll(';', '')],
    ['CRLF', base.replaceAll('\n', '\r\n')],
  ])('%s', (_name, after) => {
    expect(diffOf(base, after)).toEqual([]);
  });

  test('a package.json that is only reformatted', () => {
    expect(compare({ 'package.json': '{"a":1}' }, { 'package.json': '{\n  "a": 1\n}' }).changes).toEqual([]);
  });

  test('any mix of trivia between tokens', () => {
    const tokens = ['export', 'const', 'k', '=', '[', '1', ',', '2', ']', ';'];
    const trivia = fc.constantFrom(' ', '\n', '  \t', '/* c */', ' // d\n');
    fc.assert(
      fc.property(fc.array(trivia, { minLength: tokens.length, maxLength: tokens.length }), (gaps) => {
        const text = tokens.map((token, i) => token + ' ' + gaps[i]).join('');
        return diffOf('export const k = [1, 2];', text).length === 0;
      }),
      { numRuns: 40 },
    );
  });
});

describe('reported edits', () => {
  test('a literal, with before and after', () => {
    const [change] = diffOf('export const r = 0.5;', 'export const r = 0.49;');
    expect(change).toMatchObject({ id: 'src/a.ts#r', kind: 'modified', typeOnly: false, literals: [{ before: '0.5', after: '0.49' }] });
  });

  test('a comparison operator', () => {
    expect(diffOf(base, base.replace('a > 1_000', 'a >= 1_000'))[0]!.literals).toEqual([{ before: '>', after: '>=' }]);
  });

  test('a prefix operator', () => {
    expect(diffOf('export const f = (a: boolean) => a;', 'export const f = (a: boolean) => !a;')).toHaveLength(1);
    expect(diffOf('export const f = (a: number) => -a;', 'export const f = (a: number) => +a;')).toHaveLength(1);
  });

  test('added and removed symbols', () => {
    const changes = diffOf('export const a = 1;\nexport const b = 2;', 'export const a = 1;\nexport const c = 2;');
    expect(changes.map((change) => [change.name, change.kind])).toEqual(expect.arrayContaining([['b', 'removed'], ['c', 'added']]));
  });

  test('type-only edits are marked as erased', () => {
    expect(diffOf('export function f(a: number) { return a; }', 'export function f(a: number | string) { return a; }')[0]).toMatchObject({ typeOnly: true });
    expect(diffOf('export type T = 1;', 'export type T = 2;')[0]).toMatchObject({ nodeKind: 'type', typeOnly: true });
    expect(diffOf('export const f = (a: any) => a;', 'export const f = (a: any) => a as string;')[0]).toMatchObject({ typeOnly: true });
  });

  test('a non-null assertion does not change run-time behavior', () => {
    expect(diffOf('export const f = (a?: string) => a!.length;', 'export const f = (a?: string) => a.length;')[0]).toMatchObject({ typeOnly: true });
  });

  test('loose module statements', () => {
    expect(diffOf('console.log(1);', 'console.log(2);')[0]).toMatchObject({ id: 'src/a.ts#(module)', nodeKind: 'module' });
  });

  test('an import that now points at another symbol', () => {
    const files = (from: string) => ({
      'src/x.ts': 'export const v = 1;',
      'src/y.ts': 'export const v = 2;',
      'src/a.ts': `import { v } from './${from}.ts';\nexport const f = () => v;`,
    });
    expect(compare(files('x'), files('y')).changes.map((change) => change.id)).toEqual(['src/a.ts#f']);
  });

  test('a re-export that now resolves elsewhere, with the using file untouched', () => {
    const files = (from: string) => ({
      'src/x.ts': 'export const v = 1;',
      'src/y.ts': 'export const v = 2;',
      'src/index.ts': `export { v } from './${from}.ts';`,
      'src/a.ts': `import { v } from './index.ts';\nexport const f = () => v;`,
    });
    expect(compare(files('x'), files('y')).changes.map((change) => change.id)).toEqual(['src/a.ts#f']);
  });

  test('one method of a class, not the whole class', () => {
    const text = 'export class C { a() { return 1; } b() { return 2; } }';
    expect(diffOf(text, text.replace('return 2', 'return 3')).map((change) => change.id)).toEqual(['src/a.ts#C.b']);
  });

  test('a route handler, not the function that registers it', () => {
    const text = `import type { FastifyInstance } from 'fastify';
export function routes(app: FastifyInstance) {
  app.get('/a', async () => 1);
  app.get('/b', async () => 2);
}`;
    expect(diffOf(text, text.replace('=> 2', '=> 3')).map((change) => change.id)).toEqual(['route:GET /b']);
  });

  test('a schema column and a dependency', () => {
    const files = (type: string, version: string) => ({
      'prisma/schema.prisma': `model A {\n  id Int @id\n  n ${type}\n}`,
      'package.json': `{"dependencies":{"x":"${version}"}}`,
    });
    const { changes } = compare(files('Int', '1'), files('Int?', '2'));
    expect(changes.map((change) => change.id)).toEqual(expect.arrayContaining(['column:A.n', 'config:package.json']));
  });
});
