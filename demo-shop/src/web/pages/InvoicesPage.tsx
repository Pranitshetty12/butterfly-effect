import { getInvoices } from '../api.ts';
import { useLoad } from '../components/useLoad.ts';

export function InvoicesPage() {
  const { data } = useLoad(getInvoices, 'invoices');
  return (
    <main>
      <h1>Invoices</h1>
      <ul>
        {data?.map((invoice) => (
          <li key={invoice.number}>
            {invoice.number} {invoice.issuedOn} {invoice.total}
          </li>
        ))}
      </ul>
    </main>
  );
}
