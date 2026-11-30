import { portion } from './money.ts';

export type TaxClass = 'standard' | 'food' | 'exempt';
export type Region = 'NY' | 'CA' | 'TX' | 'OR';

/** Rates per 100,000, so 8.875% is 8875. */
const STANDARD_RATES: Record<Region, number> = { NY: 8875, CA: 7250, TX: 6250, OR: 0 };
const FOOD_RATES: Record<Region, number> = { NY: 0, CA: 0, TX: 0, OR: 0 };

export function taxRate(region: Region, taxClass: TaxClass): number {
  switch (taxClass) {
    case 'exempt':
      return 0;
    case 'food':
      return FOOD_RATES[region] ?? 0;
    default:
      return STANDARD_RATES[region] ?? 0;
  }
}

export function lineTax(netCents: number, region: Region, taxClass: TaxClass): number {
  return portion(netCents, taxRate(region, taxClass));
}

export function isTaxable(region: Region, taxClass: TaxClass): boolean {
  return taxRate(region, taxClass) > 0;
}
