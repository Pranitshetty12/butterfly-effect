import { formatCents } from '../../domain/money.ts';

export function Price({ cents }: { cents: number }) {
  return <span className="price">{formatCents(cents)}</span>;
}
