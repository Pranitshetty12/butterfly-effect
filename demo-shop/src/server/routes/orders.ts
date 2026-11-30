import type { FastifyInstance } from 'fastify';
import { parseId } from '../../domain/validation.ts';
import type { Db } from '../db.ts';
import { invoiceForOrder, listInvoices } from '../services/invoices.ts';
import { cancelOrder, checkout, listOrders, orderDetail } from '../services/orders.ts';

export function orderRoutes(app: FastifyInstance, db: Db): void {
  app.post<{ Body: { cartId: number } }>('/api/orders', async (request, reply) => {
    const order = await checkout(db, parseId(String(request.body?.cartId)));
    return reply.status(201).send(order);
  });

  app.get<{ Querystring: { customerId?: string } }>('/api/orders', async (request) => {
    const { customerId } = request.query;
    return listOrders(db, customerId === undefined ? undefined : parseId(customerId));
  });

  app.get<{ Params: { id: string } }>('/api/orders/:id', async (request) =>
    orderDetail(db, parseId(request.params.id)),
  );

  app.post<{ Params: { id: string } }>('/api/orders/:id/cancel', async (request) =>
    cancelOrder(db, parseId(request.params.id)),
  );

  app.get<{ Params: { id: string } }>('/api/orders/:id/invoice', async (request) =>
    invoiceForOrder(db, parseId(request.params.id)),
  );

  app.get('/api/invoices', async () => listInvoices(db));
}
