import { describe, expect, test } from 'vitest';
import { edge, graphOf } from './helpers.ts';

describe('references', () => {
  test('a call stores file, line, reason and confidence', () => {
    const g = graphOf({ 'src/a.ts': 'export function a() { return 1; }', 'src/b.ts': "import { a } from './a.ts';\n\nexport const b = () => a();" });
    expect(edge(g, 'src/a.ts#a', 'src/b.ts#b')).toEqual({
      from: 'src/a.ts#a', to: 'src/b.ts#b', kind: 'calls', file: 'src/b.ts', line: 3, reason: 'calls a', confidence: 'certain', origin: 'inferred',
    });
  });

  test('through renamed re-exports and star exports', () => {
    const g = graphOf({
      'src/a.ts': 'export const a = () => 1;',
      'src/b.ts': "export { a as z } from './a.ts';",
      'src/c.ts': "export * from './b.ts';",
      'src/d.ts': "import { z } from './c.ts';\nexport const d = () => z();",
    });
    expect(edge(g, 'src/a.ts#a', 'src/d.ts#d')?.kind).toBe('calls');
  });

  test('through a namespace import', () => {
    const g = graphOf({ 'src/a.ts': 'export const a = () => 1;', 'src/b.ts': "import * as all from './a.ts';\nexport const b = () => all.a();" });
    expect(edge(g, 'src/a.ts#a', 'src/b.ts#b')?.kind).toBe('calls');
  });

  test('a callback passed as a value is likely, not certain', () => {
    const g = graphOf({ 'src/a.ts': 'const by = (a: number, b: number) => a - b;\nexport const s = (l: number[]) => l.sort(by);' });
    expect(edge(g, 'src/a.ts#by', 'src/a.ts#s')).toMatchObject({ kind: 'references', confidence: 'likely' });
  });

  test('a shorthand property', () => {
    const g = graphOf({ 'src/a.ts': 'const run = () => 1;\nexport const table = { run };' });
    expect(edge(g, 'src/a.ts#run', 'src/a.ts#table')).toBeDefined();
  });

  test('a method on an instance', () => {
    const g = graphOf({ 'src/a.ts': 'export class C { m() { return 1; } }\nexport const f = (c: C) => c.m();' });
    expect(edge(g, 'src/a.ts#C.m', 'src/a.ts#f')?.kind).toBe('calls');
  });

  test('an interface call reaches every implementation', () => {
    const g = graphOf({
      'src/a.ts': `export interface Pay { pay(n: number): number }
export class Card implements Pay { pay(n: number) { return n; } }
export class Cash implements Pay { pay(n: number) { return n; } }
export const free: Pay = { pay: () => 0 };
export const run = (p: Pay) => p.pay(1);`,
    });
    for (const from of ['Card.pay', 'Cash.pay', 'free']) expect(edge(g, `src/a.ts#${from}`, 'src/a.ts#run')).toMatchObject({ kind: 'dispatches', confidence: 'likely' });
  });

  test('a base class reaches the class that extends it', () => {
    const g = graphOf({ 'src/a.ts': 'export class A {}\nexport class B extends A {}' });
    expect(edge(g, 'src/a.ts#A', 'src/a.ts#B')?.kind).toBe('extends');
  });

  test('assigning to shared state flows on to its readers', () => {
    const g = graphOf({ 'src/a.ts': 'let n = 0;\nexport const set = () => { n = 1; };\nexport const get = () => n;' });
    expect(edge(g, 'src/a.ts#set', 'src/a.ts#n')?.kind).toBe('writes');
    expect(edge(g, 'src/a.ts#n', 'src/a.ts#get')).toBeDefined();
  });

  test('type references create no influence', () => {
    const g = graphOf({ 'src/a.ts': 'export interface T { a: number }\nexport const f = (t: T) => t.a;' });
    expect(edge(g, 'src/a.ts#T', 'src/a.ts#f')).toBeUndefined();
  });
});

const FASTIFY = "import type { FastifyInstance } from 'fastify';\n";

describe('routes', () => {
  test('inline handlers, named handlers and app.route', () => {
    const g = graphOf({
      'src/a.ts': `${FASTIFY}const read = () => 1;
async function named() { return 2; }
export function routes(app: FastifyInstance) {
  app.get('/a', async () => read());
  app.post('/b', { schema: {} }, named);
  app.route({ method: 'PUT', url: '/c', handler: async () => read() });
}`,
    });
    expect(edge(g, 'src/a.ts#read', 'route:GET /a')?.kind).toBe('calls');
    expect(edge(g, 'src/a.ts#named', 'route:POST /b')?.kind).toBe('handles');
    expect(edge(g, 'src/a.ts#read', 'route:PUT /c')).toBeDefined();
  });

  test('register prefixes', () => {
    const g = graphOf({
      'src/a.ts': `${FASTIFY}export async function items(app: FastifyInstance) { app.get('/:id', async () => 1); }
export function build(app: FastifyInstance) { app.register(items, { prefix: '/v1/items' }); }`,
    });
    expect(g.routes.map((route) => route.path)).toEqual(['/v1/items/:id']);
  });

  test('a hook influences every route', () => {
    const g = graphOf({ 'src/a.ts': `${FASTIFY}const check = () => 1;\nexport function b(app: FastifyInstance) { app.addHook('preHandler', async () => check()); app.get('/a', async () => 1); }` });
    const hook = [...g.graph.nodes.values()].find((node) => node.kind === 'hook')!;
    expect(edge(g, 'src/a.ts#check', hook.id)).toBeDefined();
    expect(edge(g, hook.id, 'route:GET /a')?.confidence).toBe('likely');
  });

  test('a computed path is a blind spot', () => {
    const g = graphOf({ 'src/a.ts': `${FASTIFY}export function b(app: FastifyInstance, p: string) { app.get(p, async () => 1); }` });
    expect(g.graph.blindSpots).toMatchObject([{ kind: 'dynamic-route', owner: 'src/a.ts#b' }]);
  });

  test('client requests find their route and prefer literal paths', () => {
    const g = graphOf({
      'src/a.ts': `${FASTIFY}export function r(app: FastifyInstance) {
  app.get('/api/x/:id', async () => 1); app.get('/api/x/all', async () => 2); app.delete('/api/x/:id', async () => 3); }`,
      'src/web/api.ts': "export const one = (id: number) => fetch(`/api/x/${id}?full=1`);\nexport const all = () => fetch('/api/x/all');\nexport const drop = (id: number) => fetch(`/api/x/${id}`, { method: 'DELETE' });",
    });
    expect(edge(g, 'route:GET /api/x/:id', 'src/web/api.ts#one')?.kind).toBe('requests');
    expect(edge(g, 'route:GET /api/x/all', 'src/web/api.ts#all')).toBeDefined();
    expect(edge(g, 'route:GET /api/x/:id', 'src/web/api.ts#all')).toBeUndefined();
    expect(edge(g, 'route:DELETE /api/x/:id', 'src/web/api.ts#drop')).toBeDefined();
  });
});

const SCHEMA = `model Order {
  id    Int @id
  total Int
  items Item[]
}
model Item {
  id      Int @id
  price   Int
  orderId Int
  order   Order @relation(fields: [orderId], references: [id])
}`;

describe('Prisma', () => {
  const g = graphOf({
    'prisma/schema.prisma': SCHEMA,
    'src/a.ts': `declare const db: any;
export const read = () => db.order.findMany({ where: { total: 1 }, include: { items: true } });
export const slim = () => db.order.findMany({ select: { total: true } });
export const write = () => db.order.update({ where: { id: 1 }, data: { total: 2 } });
export const nested = () => db.order.create({ data: { total: 1, items: { create: [{ price: 3 }] } } });
export const raw = () => db.$queryRaw\`select * from "Item"\`;`,
  });
  test('whole-row reads reach through the table and its includes', () => {
    expect(edge(g, 'table:Order', 'src/a.ts#read')?.kind).toBe('reads');
    expect(edge(g, 'table:Item', 'src/a.ts#read')).toBeDefined();
    expect(edge(g, 'column:Order.total', 'src/a.ts#read')).toBeDefined();
  });
  test('select reads only its columns', () => {
    expect(edge(g, 'column:Order.total', 'src/a.ts#slim')).toBeDefined();
    expect(edge(g, 'table:Order', 'src/a.ts#slim')).toBeUndefined();
  });
  test('updates write their columns', () => {
    expect(edge(g, 'src/a.ts#write', 'column:Order.total')?.kind).toBe('writes');
    expect(edge(g, 'src/a.ts#write', 'table:Order')).toBeUndefined();
    expect(edge(g, 'column:Order.total', 'table:Order')?.kind).toBe('contains');
  });
  test('nested creates write the related table', () => {
    expect(edge(g, 'src/a.ts#nested', 'table:Item')?.kind).toBe('writes');
    expect(edge(g, 'src/a.ts#nested', 'column:Item.price')).toBeDefined();
  });
  test('raw SQL is a blind spot with a guessed table', () => {
    expect(edge(g, 'table:Item', 'src/a.ts#raw')?.confidence).toBe('guess');
    expect(g.graph.blindSpots).toMatchObject([{ kind: 'raw-sql', owner: 'src/a.ts#raw' }]);
  });
});

describe('React, features and tests', () => {
  const g = graphOf({
    'butterfly.config.json': JSON.stringify({ features: [{ name: 'Shop', components: ['Page'] }] }),
    'src/money.ts': 'export const fmt = (n: number) => String(n);',
    'src/Page.tsx': "import { fmt } from './money.ts';\nexport function Price() { return <b>{fmt(1)}</b>; }\nexport const Page = () => <main><Price /></main>;\n/** @feature Extra */\nexport const Other = () => <Price />;",
    'test/money.test.ts': "import { fmt } from '../src/money.ts';\nimport { describe, test } from 'vitest';\ndescribe('money', () => { test('formats', () => { fmt(1); }); test.each([1])('other', () => {}); });",
  });
  test('components render each other and deliver features', () => {
    expect(edge(g, 'src/money.ts#fmt', 'src/Page.tsx#Price')?.kind).toBe('calls');
    expect(edge(g, 'src/Page.tsx#Price', 'src/Page.tsx#Page')?.kind).toBe('renders');
    expect(edge(g, 'src/Page.tsx#Page', 'feature:Shop')?.kind).toBe('delivers');
    expect(edge(g, 'src/Page.tsx#Other', 'feature:Extra')).toBeDefined();
  });
  test('each test is its own node', () => {
    expect(edge(g, 'src/money.ts#fmt', 'test:test/money.test.ts > money > formats')).toBeDefined();
    expect(g.graph.nodes.has('test:test/money.test.ts > money > other')).toBe(true);
  });
});
