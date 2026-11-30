import { billingName } from '../../domain/invoice.ts';
import { notFound } from '../../domain/validation.ts';
import type { Db } from '../db.ts';

export async function customerDetail(db: Db, id: number) {
  const customer = await db.customer.findUnique({ where: { id }, include: { orders: true } });
  if (!customer) throw notFound(`Customer ${id}`);
  return {
    id: customer.id,
    displayName: billingName(customer.name, customer.company),
    region: customer.region,
    loyalty: customer.loyalty,
    orderCount: customer.orders.length,
  };
}

export async function updateCompany(db: Db, id: number, company: string | null) {
  const customer = await db.customer.findUnique({ where: { id } });
  if (!customer) throw notFound(`Customer ${id}`);
  await db.customer.update({ where: { id }, data: { company } });
  return customerDetail(db, id);
}
