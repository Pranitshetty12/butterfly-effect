import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { call, freshApp } from './helpers.ts';

let app: FastifyInstance;
beforeEach(async () => {
  app = await freshApp();
});
afterEach(async () => {
  await app.close();
});

describe('catalog api', () => {
  test('lists active products', async () => {
    const { status, body } = await call(app, 'GET', '/api/products');
    expect(status).toBe(200);
    expect(body).toHaveLength(9);
    expect(body[0].name).toBe('Anchor mug');
  });

  test('refuses an unknown sort', async () => {
    expect((await call(app, 'GET', '/api/products?sort=random')).status).toBe(400);
  });

  test('shows a product or 404', async () => {
    expect((await call(app, 'GET', '/api/products/MUG-01')).body.available).toBe(38);
    expect((await call(app, 'GET', '/api/products/NOPE')).status).toBe(404);
    expect((await call(app, 'GET', '/api/categories')).body).toContain('pantry');
  });
});

describe('cart api', () => {
  test('builds a cart', async () => {
    const created = await call(app, 'POST', '/api/carts', { customerId: 4 });
    expect(created.status).toBe(201);
    const url = `/api/carts/${created.body.id}`;
    const updated = await call(app, 'PUT', `${url}/items/BOK-02`, { quantity: 2 });
    expect(updated.body.quote.subtotalCents).toBe(5200);
    const removed = await call(app, 'PUT', `${url}/items/BOK-02`, { quantity: 0 });
    expect(removed.body.quote.lines).toEqual([]);
  });

  test('applies a code', async () => {
    const { body } = await call(app, 'POST', '/api/carts/1/discount', { code: 'welcome5' });
    expect(body.quote.discountCents).toBe(500);
    expect((await call(app, 'POST', '/api/carts/1/discount', { code: 'nope' })).status).toBe(404);
  });

  test('views a cart', async () => {
    expect((await call(app, 'GET', '/api/carts/2')).body.discountCode).toBe('TIDE10');
    expect((await call(app, 'GET', '/api/carts/0')).status).toBe(400);
  });
});

describe('orders api', () => {
  test('checks out, invoices and reserves stock', async () => {
    const placed = await call(app, 'POST', '/api/orders', { cartId: 2 });
    expect(placed.status).toBe(201);
    const invoice = await call(app, 'GET', `/api/orders/${placed.body.id}/invoice`);
    expect(invoice.body.billTo).toBe('Ben Oduya (Oduya Studio)');
    expect(invoice.body.lines).toHaveLength(2);
    expect((await call(app, 'GET', '/api/products/LMP-01')).body.available).toBe(4);
    expect((await call(app, 'GET', '/api/invoices')).body).toHaveLength(3);
  });

  test('refuses an empty cart', async () => {
    const created = await call(app, 'POST', '/api/carts', { customerId: 1 });
    expect((await call(app, 'POST', '/api/orders', { cartId: created.body.id })).body.code).toBe('empty-cart');
  });

  test('cancels once', async () => {
    expect((await call(app, 'POST', '/api/orders/1/cancel')).body.status).toBe('cancelled');
    expect((await call(app, 'POST', '/api/orders/1/cancel')).status).toBe(409);
    expect((await call(app, 'GET', '/api/orders?customerId=1')).body).toHaveLength(2);
    expect((await call(app, 'GET', '/api/orders/99')).status).toBe(404);
  });
});

describe('admin api', () => {
  test('adjusts stock', async () => {
    expect((await call(app, 'POST', '/api/inventory/BLK-01/adjust', { delta: 10 })).body.available).toBe(10);
    expect((await call(app, 'POST', '/api/inventory/BLK-01/adjust', { delta: -50 })).status).toBe(409);
    expect((await call(app, 'GET', '/api/inventory')).body).toHaveLength(10);
  });

  test('updates a customer', async () => {
    expect((await call(app, 'PATCH', '/api/customers/2', { company: 'New Co' })).body.displayName).toBe('Ben Oduya (New Co)');
    expect((await call(app, 'GET', '/api/customers/2')).body.orderCount).toBe(1);
  });

  test('reports', async () => {
    expect((await call(app, 'GET', '/api/reports/sales')).body.days.length).toBeGreaterThan(0);
    expect((await call(app, 'GET', '/api/reports/tax')).body.regions.length).toBeGreaterThan(0);
    expect((await call(app, 'GET', '/api/reports/low-stock')).body.map((row: { sku: string }) => row.sku)).toContain('TEA-02');
    expect((await call(app, 'GET', '/api/health')).body.ok).toBe(true);
  });
});
