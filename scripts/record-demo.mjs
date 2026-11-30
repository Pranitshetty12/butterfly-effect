// Drives the running demo shop through real HTTP sessions while its recorder is on.
import { spawn } from 'node:child_process';

const PORT = '4177';
const server = spawn(process.execPath, ['src/server/server.ts'], {
  cwd: 'demo-shop',
  env: { ...process.env, PORT, RECORD_TO: 'recordings/storefront.json', RECORD_STDIN: '1' },
  stdio: ['pipe', 'inherit', 'inherit'],
});
const base = `http://127.0.0.1:${PORT}`;
for (let i = 0; i < 50; i++) {
  try {
    await fetch(`${base}/api/health`, { headers: { 'x-session': 'health check' } });
    break;
  } catch {
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
}
const hit = (session) => async (method, url, body) => {
  const response = await fetch(base + url, {
    method,
    headers: { 'x-session': session, ...(body ? { 'content-type': 'application/json' } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  return response.json();
};

let go = hit('browse and compare prices');
for (const sort of ['name', 'price-asc', 'price-desc']) await go('GET', `/api/products?sort=${sort}`);
await go('GET', '/api/products?category=books&sort=price-asc');
await go('GET', '/api/categories');
await go('GET', '/api/products/MUG-01');

go = hit('a new customer buys two tide tables');
const cart = await go('POST', '/api/carts', { customerId: 1 });
await go('PUT', `/api/carts/${cart.id}/items/BOK-01`, { quantity: 1 });
await go('PUT', `/api/carts/${cart.id}/items/PEN-01`, { quantity: 3 });
await go('GET', `/api/carts/${cart.id}`);
const order = await go('POST', '/api/orders', { cartId: cart.id });
await go('GET', `/api/orders/${order.id}`);
await go('GET', `/api/orders/${order.id}/invoice`);

go = hit('a silver member spends exactly the minimum');
await go('PUT', '/api/carts/2/items/LMP-01', { quantity: 0 });
await go('PUT', '/api/carts/2/items/TEA-01', { quantity: 0 });
await go('PUT', '/api/carts/2/items/BOK-02', { quantity: 1 });
await go('PUT', '/api/carts/2/items/TEA-02', { quantity: 1 });
await go('PUT', '/api/carts/2/items/MUG-01', { quantity: 1 });
await go('POST', '/api/carts/2/discount', { code: 'tide10' });
await go('POST', '/api/carts/2/discount', { code: 'summer' });
await go('POST', '/api/carts/2/discount', { code: 'welcome5' });

go = hit('checkout and change of mind');
const placed = await go('POST', '/api/orders', { cartId: 3 });
await go('POST', `/api/orders/${placed.id}/cancel`);
await go('POST', `/api/orders/${placed.id}/cancel`);
await go('GET', '/api/inventory');

go = hit('account page');
await go('GET', '/api/customers/1');
await go('GET', '/api/customers/2');
await go('PATCH', '/api/customers/2', { company: null });
await go('GET', '/api/customers/2');
await go('GET', '/api/orders?customerId=1');

go = hit('morning stock round');
await go('GET', '/api/reports/low-stock');
await go('POST', '/api/inventory/BLK-01/adjust', { delta: 4 });
await go('POST', '/api/inventory/TEA-02/adjust', { delta: -2 });
await go('GET', '/api/inventory');

go = hit('month end');
await go('GET', '/api/reports/sales');
await go('GET', '/api/reports/tax');
await go('GET', '/api/invoices');
await go('GET', '/api/orders/1/invoice');

go = hit('mistakes');
await go('GET', '/api/products/NOPE');
await go('GET', '/api/products?sort=random');
await go('PUT', '/api/carts/1/items/MUG-01', { quantity: 120 });
await go('POST', '/api/orders', { cartId: 999 });
await go('GET', '/api/orders/2/invoice/extra');

server.stdin.end();
await new Promise((resolve) => server.once('exit', resolve));
