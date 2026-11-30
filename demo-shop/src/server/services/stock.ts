import { available, reorderQuantity, stockStatus } from '../../domain/inventory.ts';
import { ShopError, notFound } from '../../domain/validation.ts';
import type { Db } from '../db.ts';

export async function inventoryList(db: Db) {
  const rows = await db.stock.findMany({ include: { product: true }, orderBy: { productId: 'asc' } });
  return rows.map((row) => ({
    sku: row.product.sku,
    available: available(row),
    status: stockStatus(row),
    reorder: reorderQuantity(row),
  }));
}

export async function adjustStock(db: Db, sku: string, delta: number) {
  const product = await db.product.findUnique({ where: { sku }, include: { stock: true } });
  if (!product?.stock) throw notFound(`Stock for ${sku}`);
  const onHand = product.stock.onHand + delta;
  if (onHand < product.stock.reserved) {
    throw new ShopError(409, 'reserved', 'Stock cannot drop below what is already reserved');
  }
  const stock = await db.stock.update({ where: { productId: product.id }, data: { onHand } });
  return { sku, available: available(stock), status: stockStatus(stock) };
}
