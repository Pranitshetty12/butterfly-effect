import Fastify from 'fastify';
import type { FastifyInstance } from 'fastify';
import { ShopError } from '../domain/validation.ts';
import { connect } from './db.ts';
import { adminRoutes } from './routes/admin.ts';
import { cartRoutes } from './routes/carts.ts';
import { catalogRoutes } from './routes/catalog.ts';
import { orderRoutes } from './routes/orders.ts';

/** Builds one independent app with its own database connection. */
export async function buildApp(databaseUrl = process.env.DATABASE_URL ?? ''): Promise<FastifyInstance> {
  const db = connect(databaseUrl);
  const app = Fastify();
  app.setErrorHandler((error, _request, reply) => {
    if (error instanceof ShopError) return reply.status(error.status).send({ code: error.code, message: error.message });
    const status = (error as { statusCode?: number }).statusCode ?? 500;
    if (status < 500) return reply.status(status).send({ code: 'bad-request', message: (error as Error).message });
    return reply.status(500).send({ code: 'internal', message: 'Something went wrong' });
  });
  app.addHook('onClose', async () => db.$disconnect());
  app.get('/api/health', async () => ({ ok: true }));
  catalogRoutes(app, db);
  cartRoutes(app, db);
  orderRoutes(app, db);
  adminRoutes(app, db);
  return app;
}
