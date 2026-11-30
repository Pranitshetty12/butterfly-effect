import type { FastifyInstance } from 'fastify';
import { ShopError, parseId } from '../../domain/validation.ts';
import type { Db } from '../db.ts';
import { customerDetail, updateCompany } from '../services/customers.ts';
import { lowStockReport, salesReport, taxReport } from '../services/reporting.ts';
import { adjustStock, inventoryList } from '../services/stock.ts';

export function adminRoutes(app: FastifyInstance, db: Db): void {
  app.get('/api/inventory', async () => inventoryList(db));

  app.post<{ Params: { sku: string }; Body: { delta: number } }>('/api/inventory/:sku/adjust', async (request) => {
    const delta = request.body?.delta;
    if (!Number.isInteger(delta) || Math.abs(delta) > 10_000) {
      throw new ShopError(400, 'bad-delta', 'Delta must be a whole number between -10000 and 10000');
    }
    return adjustStock(db, request.params.sku, delta);
  });

  app.get<{ Params: { id: string } }>('/api/customers/:id', async (request) =>
    customerDetail(db, parseId(request.params.id)),
  );

  app.patch<{ Params: { id: string }; Body: { company: string | null } }>('/api/customers/:id', async (request) => {
    const company = request.body?.company ?? null;
    if (company !== null && typeof company !== 'string') {
      throw new ShopError(400, 'bad-company', 'Company must be text or null');
    }
    return updateCompany(db, parseId(request.params.id), company);
  });

  app.get('/api/reports/sales', async () => salesReport(db));
  app.get('/api/reports/tax', async () => taxReport(db));
  app.get('/api/reports/low-stock', async () => lowStockReport(db));
}
