import { shopDay, shopMonth } from './dates.ts';
import { sumCents } from './money.ts';

export interface ReportOrder {
  placedAt: Date;
  status: string;
  region: string;
  totalCents: number;
  taxCents: number;
}

export interface DailySales {
  day: string;
  orders: number;
  totalCents: number;
}

export interface TaxSummary {
  month: string;
  region: string;
  taxCents: number;
}

function counted(orders: readonly ReportOrder[]): ReportOrder[] {
  return orders.filter((order) => order.status !== 'cancelled');
}

export function salesByDay(orders: readonly ReportOrder[]): DailySales[] {
  const days = new Map<string, ReportOrder[]>();
  for (const order of counted(orders)) {
    const day = shopDay(order.placedAt);
    days.set(day, [...(days.get(day) ?? []), order]);
  }
  return [...days]
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([day, list]) => ({
      day,
      orders: list.length,
      totalCents: sumCents(list.map((order) => order.totalCents)),
    }));
}

export function taxByRegion(orders: readonly ReportOrder[]): TaxSummary[] {
  const groups = new Map<string, TaxSummary>();
  for (const order of counted(orders)) {
    const month = shopMonth(order.placedAt);
    const key = `${month} ${order.region}`;
    const group = groups.get(key) ?? { month, region: order.region, taxCents: 0 };
    group.taxCents += order.taxCents;
    groups.set(key, group);
  }
  return [...groups.values()].sort((a, b) =>
    `${a.month} ${a.region}` < `${b.month} ${b.region}` ? -1 : 1,
  );
}

export function averageOrderCents(orders: readonly ReportOrder[]): number {
  const list = counted(orders);
  if (list.length === 0) return 0;
  return Math.round(sumCents(list.map((order) => order.totalCents)) / list.length);
}
