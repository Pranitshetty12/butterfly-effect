import { stockStatus } from '../../domain/inventory.ts';
import { formatCents } from '../../domain/money.ts';
import { averageOrderCents, salesByDay, taxByRegion } from '../../domain/reports.ts';
import type { ReportOrder } from '../../domain/reports.ts';
import type { Db } from '../db.ts';

async function reportOrders(db: Db): Promise<ReportOrder[]> {
  const orders = await db.order.findMany({ include: { customer: true }, orderBy: { id: 'asc' } });
  return orders.map((order) => ({
    placedAt: order.placedAt,
    status: order.status,
    region: order.customer.region,
    totalCents: order.totalCents,
    taxCents: order.taxCents,
  }));
}

export async function salesReport(db: Db) {
  const orders = await reportOrders(db);
  return { days: salesByDay(orders), averageOrder: formatCents(averageOrderCents(orders)) };
}

export async function taxReport(db: Db) {
  return { regions: taxByRegion(await reportOrders(db)) };
}

export async function lowStockReport(db: Db) {
  const rows = await db.stock.findMany({ include: { product: true }, orderBy: { productId: 'asc' } });
  return rows
    .filter((row) => stockStatus(row) !== 'in-stock')
    .map((row) => ({ sku: row.product.sku, status: stockStatus(row) }));
}
