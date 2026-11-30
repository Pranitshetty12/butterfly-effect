export const FREE_SHIPPING_CENTS = 7_500;
const BASE_CENTS = 595;
const PER_EXTRA_ITEM_CENTS = 125;
const MAX_CENTS = 1_995;

/** Shipping is free above the threshold, otherwise grows with the item count up to a cap. */
export function shippingCost(netCents: number, itemCount: number): number {
  if (itemCount === 0) return 0;
  if (netCents >= FREE_SHIPPING_CENTS) return 0;
  const cost = BASE_CENTS + (itemCount - 1) * PER_EXTRA_ITEM_CENTS;
  return Math.min(cost, MAX_CENTS);
}
