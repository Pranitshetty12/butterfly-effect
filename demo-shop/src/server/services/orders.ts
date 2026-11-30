import { canFulfil } from '../../domain/inventory.ts';
import { ShopError, notFound } from '../../domain/validation.ts';
import { now } from '../clock.ts';
import type { Db } from '../db.ts';
import { loadCart, quoteCart } from './carts.ts';
import { issueInvoice } from './invoices.ts';

export async function checkout(db: Db, cartId: number) {
  const cart = await loadCart(db, cartId);
  if (cart.items.length === 0) throw new ShopError(409, 'empty-cart', 'The cart is empty');
  for (const item of cart.items) {
    const stock = await db.stock.findUnique({ where: { productId: item.productId } });
    if (!stock || !canFulfil(stock, item.quantity)) {
      throw new ShopError(409, 'out-of-stock', `${item.product.name} is not available in that quantity`);
    }
  }
  const quote = await quoteCart(db, cart);
  const order = await db.order.create({
    data: {
      customerId: cart.customerId,
      discountCode: quote.discountRefused ? null : cart.discountCode,
      subtotalCents: quote.subtotalCents,
      discountCents: quote.discountCents,
      shippingCents: quote.shippingCents,
      taxCents: quote.taxCents,
      totalCents: quote.totalCents,
      placedAt: now(),
      items: {
        create: cart.items.map((item, i) => ({
          productId: item.productId,
          quantity: item.quantity,
          unitPriceCents: item.product.priceCents,
          lineCents: quote.lines[i]!.lineCents,
        })),
      },
    },
  });
  for (const item of cart.items) {
    await db.stock.update({
      where: { productId: item.productId },
      data: { reserved: { increment: item.quantity } },
    });
  }
  if (order.discountCode) {
    await db.discount.update({ where: { code: order.discountCode }, data: { usageCount: { increment: 1 } } });
  }
  await issueInvoice(db, order.id, quote);
  await db.cart.delete({ where: { id: cart.id } });
  return orderDetail(db, order.id);
}

export async function orderDetail(db: Db, id: number) {
  const order = await db.order.findUnique({
    where: { id },
    include: { items: { include: { product: true }, orderBy: { productId: 'asc' } }, invoice: true },
  });
  if (!order) throw notFound(`Order ${id}`);
  return {
    id: order.id,
    status: order.status,
    placedAt: order.placedAt,
    subtotalCents: order.subtotalCents,
    discountCents: order.discountCents,
    shippingCents: order.shippingCents,
    taxCents: order.taxCents,
    totalCents: order.totalCents,
    invoiceNumber: order.invoice?.number ?? null,
    items: order.items.map((item) => ({
      sku: item.product.sku,
      name: item.product.name,
      quantity: item.quantity,
      lineCents: item.lineCents,
    })),
  };
}

export async function listOrders(db: Db, customerId: number | undefined) {
  const orders = await db.order.findMany({
    where: customerId ? { customerId } : {},
    orderBy: { id: 'desc' },
  });
  return orders.map((order) => ({ id: order.id, status: order.status, totalCents: order.totalCents }));
}

export async function cancelOrder(db: Db, id: number) {
  const order = await db.order.findUnique({ where: { id }, include: { items: true } });
  if (!order) throw notFound(`Order ${id}`);
  if (order.status !== 'placed') throw new ShopError(409, 'not-cancellable', 'Only placed orders can be cancelled');
  for (const item of order.items) {
    await db.stock.update({
      where: { productId: item.productId },
      data: { reserved: { decrement: item.quantity } },
    });
  }
  await db.order.update({ where: { id }, data: { status: 'cancelled' } });
  return orderDetail(db, id);
}
