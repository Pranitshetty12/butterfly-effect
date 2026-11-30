import type { FastifyInstance } from 'fastify';
import { ShopError } from '../../domain/validation.ts';
import type { ProductSort } from '../../domain/sorting.ts';
import type { Db } from '../db.ts';
import { listCategories, listProducts, productDetail } from '../services/catalog.ts';

const SORTS: readonly string[] = ['name', 'price-asc', 'price-desc'];

export function catalogRoutes(app: FastifyInstance, db: Db): void {
  app.get<{ Querystring: { category?: string; sort?: string } }>('/api/products', async (request) => {
    const sort = request.query.sort ?? 'name';
    if (!SORTS.includes(sort)) throw new ShopError(400, 'bad-sort', 'Sort must be name, price-asc or price-desc');
    return listProducts(db, request.query.category, sort as ProductSort);
  });

  app.get('/api/categories', async () => listCategories(db));

  app.get<{ Params: { sku: string } }>('/api/products/:sku', async (request) => productDetail(db, request.params.sku));
}
