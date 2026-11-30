export interface StockLevel {
  onHand: number;
  reserved: number;
  reorderPoint: number;
}

export type StockStatus = 'in-stock' | 'low' | 'out';

export function available(level: StockLevel): number {
  return Math.max(0, level.onHand - level.reserved);
}

export function stockStatus(level: StockLevel): StockStatus {
  const left = available(level);
  if (left === 0) return 'out';
  return left <= level.reorderPoint ? 'low' : 'in-stock';
}

export function canFulfil(level: StockLevel, quantity: number): boolean {
  return quantity <= available(level);
}

export function reorderQuantity(level: StockLevel): number {
  if (stockStatus(level) === 'in-stock') return 0;
  return level.reorderPoint * 3 - available(level);
}
