import type { FastifyInstance } from 'fastify';
import { ShopError, parseId, parseQuantity } from '../../domain/validation.ts';
import type { Db } from '../db.ts';
import { applyDiscount, createCart, setItem, viewCart } from '../services/carts.ts';

export function cartRoutes(app: FastifyInstance, db: Db): void {
  app.post<{ Body: { customerId: number } }>('/api/carts', async (request, reply) => {
    const cart = await createCart(db, parseId(String(request.body?.customerId)));
    return reply.status(201).send(cart);
  });

  app.get<{ Params: { id: string } }>('/api/carts/:id', async (request) => viewCart(db, parseId(request.params.id)));

  app.put<{ Params: { id: string; sku: string }; Body: { quantity: number } }>(
    '/api/carts/:id/items/:sku',
    async (request) =>
      setItem(db, parseId(request.params.id), request.params.sku, parseQuantity(request.body?.quantity)),
  );

  app.post<{ Params: { id: string }; Body: { code: string } }>('/api/carts/:id/discount', async (request) => {
    if (typeof request.body?.code !== 'string') throw new ShopError(400, 'bad-code', 'A discount code is required');
    return applyDiscount(db, parseId(request.params.id), request.body.code);
  });
}
