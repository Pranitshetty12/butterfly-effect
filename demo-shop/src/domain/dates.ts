export const SHOP_TIME_ZONE = 'America/New_York';
export const PAYMENT_TERM_DAYS = 14;
const DAY_MS = 86_400_000;

const dayFormat = new Intl.DateTimeFormat('en-CA', {
  timeZone: SHOP_TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

/** The calendar day in the shop's own time zone, as YYYY-MM-DD. */
export function shopDay(at: Date): string {
  return dayFormat.format(at);
}

export function shopMonth(at: Date): string {
  return shopDay(at).slice(0, 7);
}

export function addDays(at: Date, days: number): Date {
  return new Date(at.getTime() + days * DAY_MS);
}

export function dueDay(issuedAt: Date): string {
  return shopDay(addDays(issuedAt, PAYMENT_TERM_DAYS));
}
