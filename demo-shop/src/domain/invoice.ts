import { shopMonth } from './dates.ts';

export function invoiceNumber(orderId: number, issuedAt: Date): string {
  return `INV-${shopMonth(issuedAt).replace('-', '')}-${String(orderId).padStart(5, '0')}`;
}

/** The name printed on an invoice. Business customers get their company added. */
export function billingName(name: string, company: string | null): string {
  return company ? `${name} (${company.trim()})` : name;
}

export function lineDescription(sku: string, name: string): string {
  return `${name} [${sku}]`;
}
