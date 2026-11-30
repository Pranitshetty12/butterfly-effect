import { available, stockStatus } from '../../domain/inventory.ts';
import { sortProducts } from '../../domain/sorting.ts';
import type { ProductSort } from '../../domain/sorting.ts';
import { notFound } from '../../domain/validation.ts';
import type { Db } from '../db.ts';

export async function listProducts(db: Db, category: string | undefined, sort: ProductSort) {
  const products = await db.product.findMany({
    where: { active: true, ...(category ? { category } : {}) },
    include: { stock: true },
  });
  return sortProducts(products, sort).map((product) => ({
    sku: product.sku,
    name: product.name,
    category: product.category,
    priceCents: product.priceCents,
    stock: product.stock ? stockStatus(product.stock) : 'out',
  }));
}

export async function productDetail(db: Db, sku: string) {
  const product = await db.product.findUnique({ where: { sku }, include: { stock: true } });
  if (!product) throw notFound(`Product ${sku}`);
  return {
    sku: product.sku,
    name: product.name,
    category: product.category,
    priceCents: product.priceCents,
    taxClass: product.taxClass,
    available: product.stock ? available(product.stock) : 0,
  };
}

export async function listCategories(db: Db) {
  const rows = await db.product.findMany({ where: { active: true }, select: { category: true } });
  return [...new Set(rows.map((row) => row.category))].sort();
}
