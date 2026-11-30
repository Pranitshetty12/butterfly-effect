import { allocate, sumCents } from './money.ts';
import { discountAmount, loyaltyPercent, refusal } from './discount.ts';
import type { DiscountRefusal, DiscountRule } from './discount.ts';
import { shippingCost } from './shipping.ts';
import { lineTax } from './tax.ts';
import type { Region, TaxClass } from './tax.ts';

export interface PricingLine {
  sku: string;
  unitPriceCents: number;
  quantity: number;
  taxClass: TaxClass;
}

export interface PricedLine extends PricingLine {
  lineCents: number;
  discountCents: number;
  netCents: number;
  taxCents: number;
}

export interface Quote {
  lines: PricedLine[];
  subtotalCents: number;
  discountCents: number;
  shippingCents: number;
  taxCents: number;
  totalCents: number;
  discountRefused: DiscountRefusal | null;
}

export function lineTotal(unitPriceCents: number, quantity: number): number {
  return unitPriceCents * quantity;
}

/** The order discount: a code if it applies, otherwise the loyalty discount. */
export function orderDiscount(
  subtotalCents: number,
  tier: string,
  rule: DiscountRule | null,
  at: Date,
): { cents: number; refused: DiscountRefusal | null } {
  const loyalty = discountAmount('percent', loyaltyPercent(tier), subtotalCents);
  if (!rule) return { cents: loyalty, refused: null };
  const refused = refusal(rule, subtotalCents, at);
  if (refused) return { cents: loyalty, refused };
  const coded = discountAmount(rule.kind, rule.value, subtotalCents);
  return { cents: Math.max(coded, loyalty), refused: null };
}

export function priceOrder(
  lines: readonly PricingLine[],
  region: Region,
  tier: string,
  rule: DiscountRule | null,
  at: Date,
): Quote {
  const lineCents = lines.map((line) => lineTotal(line.unitPriceCents, line.quantity));
  const subtotalCents = sumCents(lineCents);
  const discount = orderDiscount(subtotalCents, tier, rule, at);
  const shares = allocate(discount.cents, lineCents);
  const priced = lines.map((line, i): PricedLine => {
    const gross = lineCents[i]!;
    const netCents = gross - shares[i]!;
    const taxCents = lineTax(netCents, region, line.taxClass);
    return { ...line, lineCents: gross, discountCents: shares[i]!, netCents, taxCents };
  });
  const netCents = subtotalCents - discount.cents;
  const itemCount = sumCents(lines.map((line) => line.quantity));
  const shippingCents = shippingCost(netCents, itemCount);
  const taxCents = sumCents(priced.map((line) => line.taxCents));
  return {
    lines: priced,
    subtotalCents,
    discountCents: discount.cents,
    shippingCents,
    taxCents,
    totalCents: netCents + shippingCents + taxCents,
    discountRefused: discount.refused,
  };
}
