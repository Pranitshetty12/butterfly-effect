export type ProductSort = 'name' | 'price-asc' | 'price-desc';

export interface Sortable {
  sku: string;
  name: string;
  priceCents: number;
}

export function byName(a: Sortable, b: Sortable): number {
  if (a.name === b.name) return a.sku < b.sku ? -1 : a.sku > b.sku ? 1 : 0;
  return a.name < b.name ? -1 : 1;
}

/** Cheapest first. Equal prices fall back to the name so pages are stable. */
export function byPrice(a: Sortable, b: Sortable): number {
  return a.priceCents - b.priceCents || byName(a, b);
}

const COMPARATORS: Record<ProductSort, (a: Sortable, b: Sortable) => number> = {
  name: byName,
  'price-asc': byPrice,
  'price-desc': (a, b) => b.priceCents - a.priceCents || byName(a, b),
};

export function sortProducts<T extends Sortable>(products: readonly T[], sort: ProductSort): T[] {
  return [...products].sort(COMPARATORS[sort]);
}
