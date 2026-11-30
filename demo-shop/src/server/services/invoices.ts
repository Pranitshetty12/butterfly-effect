import { dueDay, shopDay } from '../../domain/dates.ts';
import { billingName, invoiceNumber, lineDescription } from '../../domain/invoice.ts';
import { formatCents } from '../../domain/money.ts';
import type { Quote } from '../../domain/pricing.ts';
import { notFound } from '../../domain/validation.ts';
import { now } from '../clock.ts';
import type { Db } from '../db.ts';

export async function issueInvoice(db: Db, orderId: number, quote: Quote) {
  const issuedAt = now();
  const products = await db.product.findMany({ where: { sku: { in: quote.lines.map((line) => line.sku) } } });
  const names = new Map(products.map((product) => [product.sku, product.name]));
  return db.invoice.create({
    data: {
      orderId,
      number: invoiceNumber(orderId, issuedAt),
      issuedOn: shopDay(issuedAt),
      dueOn: dueDay(issuedAt),
      taxCents: quote.taxCents,
      totalCents: quote.totalCents,
      lines: {
        create: quote.lines.map((line, i) => ({
          position: i + 1,
          description: lineDescription(line.sku, names.get(line.sku) ?? line.sku),
          quantity: line.quantity,
          netCents: line.netCents,
          taxCents: line.taxCents,
        })),
      },
    },
  });
}

export async function invoiceForOrder(db: Db, orderId: number) {
  const invoice = await db.invoice.findUnique({
    where: { orderId },
    include: { lines: { orderBy: { position: 'asc' } }, order: { include: { customer: true } } },
  });
  if (!invoice) throw notFound(`Invoice for order ${orderId}`);
  const customer = invoice.order.customer;
  return {
    number: invoice.number,
    billTo: billingName(customer.name, customer.company),
    issuedOn: invoice.issuedOn,
    dueOn: invoice.dueOn,
    lines: invoice.lines.map((line) => ({
      description: line.description,
      quantity: line.quantity,
      net: formatCents(line.netCents),
      tax: formatCents(line.taxCents),
    })),
    tax: formatCents(invoice.taxCents),
    total: formatCents(invoice.totalCents),
  };
}

export async function listInvoices(db: Db) {
  const invoices = await db.invoice.findMany({ orderBy: { id: 'desc' } });
  return invoices.map((invoice) => ({
    number: invoice.number,
    issuedOn: invoice.issuedOn,
    total: formatCents(invoice.totalCents),
  }));
}
