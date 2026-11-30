import { priceOrder } from '../../domain/pricing.ts';
import type { PricingLine, Quote } from '../../domain/pricing.ts';
import type { DiscountKind, DiscountRule } from '../../domain/discount.ts';
import type { Region, TaxClass } from '../../domain/tax.ts';
import { normaliseCode, notFound } from '../../domain/validation.ts';
import { now } from '../clock.ts';
import type { Db } from '../db.ts';

export async function findRule(db: Db, code: string | null): Promise<DiscountRule | null> {
  if (!code) return null;
  const row = await db.discount.findUnique({ where: { code } });
  if (!row) return null;
  return { ...row, kind: row.kind as DiscountKind };
}

export async function loadCart(db: Db, id: number) {
  const cart = await db.cart.findUnique({
    where: { id },
    include: { customer: true, items: { include: { product: true }, orderBy: { productId: 'asc' } } },
  });
  if (!cart) throw notFound(`Cart ${id}`);
  return cart;
}

export type LoadedCart = Awaited<ReturnType<typeof loadCart>>;

export function cartLines(cart: LoadedCart): PricingLine[] {
  return cart.items.map((item) => ({
    sku: item.product.sku,
    unitPriceCents: item.product.priceCents,
    quantity: item.quantity,
    taxClass: item.product.taxClass as TaxClass,
  }));
}

export async function quoteCart(db: Db, cart: LoadedCart): Promise<Quote> {
  const rule = await findRule(db, cart.discountCode);
  return priceOrder(cartLines(cart), cart.customer.region as Region, cart.customer.loyalty, rule, now());
}

export async function viewCart(db: Db, id: number) {
  const cart = await loadCart(db, id);
  const quote = await quoteCart(db, cart);
  return { id: cart.id, customerId: cart.customerId, discountCode: cart.discountCode, quote };
}

export async function createCart(db: Db, customerId: number) {
  const customer = await db.customer.findUnique({ where: { id: customerId } });
  if (!customer) throw notFound(`Customer ${customerId}`);
  return db.cart.create({ data: { customerId } });
}

export async function setItem(db: Db, cartId: number, sku: string, quantity: number) {
  await loadCart(db, cartId);
  const product = await db.product.findUnique({ where: { sku } });
  if (!product) throw notFound(`Product ${sku}`);
  const key = { cartId_productId: { cartId, productId: product.id } };
  if (quantity === 0) {
    await db.cartItem.deleteMany({ where: { cartId, productId: product.id } });
  } else {
    await db.cartItem.upsert({
      where: key,
      create: { cartId, productId: product.id, quantity },
      update: { quantity },
    });
  }
  return viewCart(db, cartId);
}

export async function applyDiscount(db: Db, cartId: number, code: string) {
  await loadCart(db, cartId);
  const rule = await findRule(db, normaliseCode(code));
  if (!rule) throw notFound(`Discount ${normaliseCode(code)}`);
  await db.cart.update({ where: { id: cartId }, data: { discountCode: rule.code } });
  return viewCart(db, cartId);
}
