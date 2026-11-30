// The independent judge. It knows the shop by hand, shares no code with the engine,
// and is copied into each version of the shop, where it records what that version does.
// usage: node .probe.mjs out.json
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';

const FIXED = [Date.parse('2026-03-05T14:30:00.000Z'), Date.parse('2026-04-01T02:30:00.000Z')];
const RealDate = Date;
let clock = FIXED[0];
globalThis.Date = new Proxy(RealDate, {
  construct: (target, args, next) => Reflect.construct(target, args.length ? args : [clock], next),
  get: (target, key) => (key === 'now' ? () => clock : Reflect.get(target, key)),
});

const results = new Map();
const note = (key, value) => {
  const list = results.get(key) ?? [];
  list.push(value);
  results.set(key, list);
};
const attempt = (key, work) => {
  try {
    note(key, JSON.stringify(work()) ?? 'undefined');
  } catch (error) {
    note(key, `threw ${error.name} ${error.message}`);
  }
};
const load = (file) => import(new URL(`./src/domain/${file}.ts`, import.meta.url));
const [money, tax, discount, shipping, pricing, dates, invoice, inventory, sorting, reports, validation] = await Promise.all(
  ['money', 'tax', 'discount', 'shipping', 'pricing', 'dates', 'invoice', 'inventory', 'sorting', 'reports', 'validation'].map(load),
);
const f = (file, name) => `src/domain/${file}.ts#${name}`;

const amounts = [];
for (let i = -400; i <= 400; i++) amounts.push(i / 8, i, i * 7.25, i / 100);
for (const extra of [0.49, 0.495, 0.499, 0.5, 0.505, 12.49, 1e6, 99999.5]) amounts.push(extra);
for (const n of amounts) {
  attempt(f('money', 'roundCents'), () => money.roundCents(n));
  attempt(f('money', 'formatCents'), () => money.formatCents(Math.trunc(n)));
  for (const rate of [0, 1, 2000, 5000, 6250, 7250, 8875, 10000, 100000]) attempt(f('money', 'portion'), () => money.portion(n, rate));
  attempt(f('money', 'allocate'), () => money.allocate(Math.trunc(n), [1, 2, 3]));
  attempt(f('money', 'allocate'), () => money.allocate(Math.trunc(n), [0, 5, 0, 5]));
  attempt(f('money', 'sumCents'), () => money.sumCents([n, 1, 2]));
}
const regions = ['NY', 'CA', 'TX', 'OR'];
const classes = ['standard', 'food', 'exempt'];
for (const region of regions) {
  for (const kind of classes) {
    attempt(f('tax', 'taxRate'), () => tax.taxRate(region, kind));
    attempt(f('tax', 'isTaxable'), () => tax.isTaxable(region, kind));
    for (const n of amounts) attempt(f('tax', 'lineTax'), () => tax.lineTax(Math.trunc(n), region, kind));
  }
}
const at = new RealDate(FIXED[0]);
const moments = [null, at, new RealDate(FIXED[0] - 1), new RealDate(FIXED[0] + 1), new RealDate(0)];
for (let spend = 0; spend <= 12000; spend += 250) {
  for (const min of [0, 2500, 5000, 7500]) {
    attempt(f('discount', 'meetsMinimum'), () => discount.meetsMinimum(spend, min));
    for (const expiresAt of moments) attempt(f('discount', 'refusal'), () => discount.refusal({ code: 'x', kind: 'percent', value: 10, minSpendCents: min, expiresAt }, spend, at));
  }
  for (const value of [0, 5, 10, 15, 100, 500, 20000]) for (const kind of ['percent', 'fixed']) attempt(f('discount', 'discountAmount'), () => discount.discountAmount(kind, value, spend));
  for (let count = 0; count <= 20; count++) attempt(f('shipping', 'shippingCost'), () => shipping.shippingCost(spend, count));
  for (const tier of ['standard', 'silver', 'gold', 'other']) {
    for (const rule of [null, { code: 'a', kind: 'percent', value: 3, minSpendCents: 5000, expiresAt: null }, { code: 'b', kind: 'fixed', value: 500, minSpendCents: 0, expiresAt: at }, { code: 'c', kind: 'fixed', value: 90000, minSpendCents: 0, expiresAt: null }]) {
      attempt(f('pricing', 'orderDiscount'), () => pricing.orderDiscount(spend, tier, rule, at));
      for (const region of regions) {
        const lines = classes.map((taxClass, i) => ({ sku: `s${i}`, unitPriceCents: Math.trunc(spend / 3) + i * 13, quantity: i + 1, taxClass }));
        attempt(f('pricing', 'priceOrder'), () => pricing.priceOrder(lines, region, tier, rule, at));
      }
    }
  }
}
for (const expiresAt of moments) attempt(f('discount', 'isExpired'), () => discount.isExpired(expiresAt, at));
for (const tier of ['standard', 'silver', 'gold', 'x', '']) attempt(f('discount', 'loyaltyPercent'), () => discount.loyaltyPercent(tier));
for (let p = 0; p < 30; p++) for (let q = 0; q < 12; q++) attempt(f('pricing', 'lineTotal'), () => pricing.lineTotal(p * 37, q));
for (let hour = 0; hour < 24 * 400; hour += 5) {
  const d = new RealDate(RealDate.UTC(2025, 10, 1) + hour * 3_600_000);
  attempt(f('dates', 'shopDay'), () => dates.shopDay(d));
  attempt(f('dates', 'shopMonth'), () => dates.shopMonth(d));
  attempt(f('dates', 'dueDay'), () => dates.dueDay(d));
  attempt(f('dates', 'addDays'), () => dates.addDays(d, hour % 40));
  attempt(f('invoice', 'invoiceNumber'), () => invoice.invoiceNumber(hour, d));
}
for (const name of ['Ada', '', ' x ']) for (const company of [null, '', ' Co ', 'Co']) attempt(f('invoice', 'billingName'), () => invoice.billingName(name, company));
attempt(f('invoice', 'lineDescription'), () => invoice.lineDescription('A-1', 'Mug'));
for (let onHand = 0; onHand < 14; onHand++) {
  for (let reserved = 0; reserved < 14; reserved++) {
    for (const reorderPoint of [0, 2, 5]) {
      const level = { onHand, reserved, reorderPoint };
      for (const name of ['available', 'stockStatus', 'reorderQuantity']) attempt(f('inventory', name), () => inventory[name](level));
      for (let q = 0; q < 6; q++) attempt(f('inventory', 'canFulfil'), () => inventory.canFulfil(level, q));
    }
  }
}
const goods = [['b', 'Mug', 300], ['a', 'Mug', 300], ['c', 'Ale', 300], ['d', 'Zed', 100], ['e', 'Lamp', 900], ['f', 'Lamp', 100]].map(([sku, name, priceCents]) => ({ sku, name, priceCents }));
for (const x of goods) {
  for (const y of goods) {
    attempt(f('sorting', 'byName'), () => Math.sign(sorting.byName(x, y)));
    attempt(f('sorting', 'byPrice'), () => Math.sign(sorting.byPrice(x, y)));
  }
}
for (const sort of ['name', 'price-asc', 'price-desc']) for (const list of [goods, [...goods].reverse()]) attempt(f('sorting', 'sortProducts'), () => sorting.sortProducts(list, sort));
const orders = [];
for (let i = 0; i < 40; i++) orders.push({ placedAt: new RealDate(RealDate.UTC(2025, 11, 28) + i * 7 * 3_600_000), status: i % 5 === 0 ? 'cancelled' : 'placed', region: regions[i % 4], totalCents: 1000 + i * 37, taxCents: i * 3 });
for (let n = 0; n <= orders.length; n += 4) for (const name of ['salesByDay', 'taxByRegion', 'averageOrderCents']) attempt(f('reports', name), () => reports[name](orders.slice(0, n)));
for (const text of ['1', '0', '-1', '1.5', 'x', '', '2147483647', '2147483648', ' 7 ']) attempt(f('validation', 'parseId'), () => validation.parseId(text));
for (const value of [-1, 0, 1, 1.5, 98, 99, 100, '5', null]) attempt(f('validation', 'parseQuantity'), () => validation.parseQuantity(value));
for (const text of ['a', ' a ', 'TIDE10', ' tide10']) attempt(f('validation', 'normaliseCode'), () => validation.normaliseCode(text));
attempt(f('validation', 'notFound'), () => { const e = validation.notFound('x'); return [e.status, e.code, e.message]; });

// The API, against a real database that is reset before every session.
const { default: pg } = await import('pg');
const { buildApp } = await import(new URL('./src/server/app.ts', import.meta.url));
const url = process.env.DATABASE_URL;
const seed = readFileSync(new URL('./prisma/seed.sql', import.meta.url), 'utf8');
const client = new pg.Client({ connectionString: url });
await client.connect();
const tables = (await client.query("SELECT tablename FROM pg_tables WHERE schemaname = 'public' ORDER BY 1")).rows.map((row) => row.tablename);
const dump = async () => {
  const out = {};
  for (const table of tables) out[table] = (await client.query(`SELECT to_jsonb(x)::text AS t FROM "${table}" x ORDER BY 1`)).rows.map((row) => row.t);
  return out;
};
const PATTERNS = [
  ['GET', '/api/products/:sku'], ['GET', '/api/products'], ['GET', '/api/categories'], ['GET', '/api/health'],
  ['POST', '/api/carts/:id/discount'], ['PUT', '/api/carts/:id/items/:sku'], ['GET', '/api/carts/:id'], ['POST', '/api/carts'],
  ['POST', '/api/orders/:id/cancel'], ['GET', '/api/orders/:id/invoice'], ['GET', '/api/orders/:id'], ['GET', '/api/orders'], ['POST', '/api/orders'],
  ['GET', '/api/invoices'], ['POST', '/api/inventory/:sku/adjust'], ['GET', '/api/inventory'], ['PATCH', '/api/customers/:id'], ['GET', '/api/customers/:id'],
  ['GET', '/api/reports/sales'], ['GET', '/api/reports/tax'], ['GET', '/api/reports/low-stock'],
];
const routeFor = (method, path) => {
  const found = PATTERNS.find(([m, p]) => m === method && new RegExp(`^${p.replace(/:\w+/g, '[^/]+')}$`).test(path.split('?')[0]));
  return found ? `route:${found[0]} ${found[1]}` : `route:${method} ${path}`;
};
const get = (path) => ['GET', path];
const reads = ['/api/products', '/api/products?sort=price-asc', '/api/products?sort=price-desc', '/api/categories', '/api/orders', '/api/invoices', '/api/inventory', '/api/reports/sales', '/api/reports/tax', '/api/reports/low-stock'].map(get);
const sessions = [[...reads, ...['MUG-01', 'BLK-01', 'OLD-01', 'NOPE'].map((sku) => get(`/api/products/${sku}`)), ...[1, 2, 3, 4, 9, 'x'].map((id) => get(`/api/customers/${id}`)), ...[1, 2, 3, 4, 99].flatMap((id) => [get(`/api/orders/${id}`), get(`/api/orders/${id}/invoice`)]), get('/api/orders?customerId=1'), get('/api/health'), get('/api/products?sort=zzz')]];
const skus = ['MUG-01', 'MUG-02', 'TEA-01', 'TEA-02', 'LMP-01', 'BLK-01', 'BOK-01', 'BOK-02', 'PEN-01', 'OLD-01'];
for (let customer = 1; customer <= 4; customer++) {
  for (const [i, sku] of skus.entries()) {
    for (const quantity of [1, 2, 3, 98, 99]) {
      if (quantity > 3 && i % 4 !== 0) continue;
      const other = skus[(i + 3) % skus.length];
      const code = [null, 'tide10', 'WELCOME5', 'big15 ', 'SUMMER', 'nope'][(i + quantity + customer) % 6];
      sessions.push([
        ['POST', '/api/carts', { customerId: customer }],
        ['PUT', `/api/carts/4/items/${sku}`, { quantity }],
        ['PUT', `/api/carts/4/items/${other}`, { quantity: 1 }],
        ...(code ? [['POST', '/api/carts/4/discount', { code }]] : []),
        get('/api/carts/4'),
        ['POST', '/api/orders', { cartId: 4 }],
        get('/api/orders/5'), get('/api/orders/5/invoice'),
        ...(i % 2 ? [['POST', '/api/orders/5/cancel']] : []),
        ...reads,
      ]);
    }
  }
}
sessions.push([['POST', '/api/inventory/BLK-01/adjust', { delta: 5 }], ['POST', '/api/inventory/BLK-01/adjust', { delta: -5 }], ['POST', '/api/inventory/MUG-01/adjust', { delta: -38 }], ['POST', '/api/inventory/MUG-01/adjust', { delta: -1 }], ['POST', '/api/inventory/NOPE/adjust', { delta: 1 }], ['POST', '/api/inventory/BLK-01/adjust', { delta: 1.5 }], ...reads]);
sessions.push([['PATCH', '/api/customers/2', { company: null }], get('/api/customers/2'), ['PATCH', '/api/customers/2', { company: '  Padded ' }], get('/api/customers/2'), ['PATCH', '/api/customers/1', { company: '' }], get('/api/orders/2/invoice')]);
sessions.push([['PUT', '/api/carts/1/items/MUG-01', { quantity: 100 }], ['PUT', '/api/carts/1/items/MUG-01', { quantity: 0 }], ['POST', '/api/orders', { cartId: 1 }], ['POST', '/api/orders', { cartId: 1 }], ['POST', '/api/carts', { customerId: 77 }], ['POST', '/api/carts/1/discount', {}], ['POST', '/api/orders/1/cancel'], ['POST', '/api/orders/2/cancel'], ['POST', '/api/orders/3/cancel'], ...reads]);
sessions.push([['PUT', '/api/carts/1/items/BLK-01', { quantity: 1 }], ['PUT', '/api/carts/1/items/MUG-01', { quantity: 0 }], ['PUT', '/api/carts/1/items/PEN-01', { quantity: 0 }], get('/api/carts/1'), ['PUT', '/api/carts/1/items/BLK-01', { quantity: 2 }]]);

for (const [i, session] of sessions.entries()) {
  clock = FIXED[i % 2];
  await client.query(`TRUNCATE ${tables.map((name) => `"${name}"`).join(', ')} RESTART IDENTITY CASCADE`);
  await client.query(seed);
  const app = await buildApp(url);
  for (const [method, path, body] of session) {
    const response = await app.inject({ method, url: path, ...(body ? { payload: body } : {}) });
    note(routeFor(method, path), `${i} ${method} ${path} ${response.statusCode} ${response.payload}`);
  }
  await app.close();
  for (const [table, rows] of Object.entries(await dump())) note(`table:${table}`, `${i} ${rows.join('\n')}`);
}
await client.end();
const out = Object.fromEntries([...results].map(([key, list]) => [key, { count: list.length, hash: createHash('sha256').update(list.join('\0')).digest('hex') }]));
writeFileSync(process.argv[2], JSON.stringify(out));
console.log(`${results.size} targets, ${sessions.length} sessions`);
process.exit(0);
