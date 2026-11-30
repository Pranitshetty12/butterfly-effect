import { getLowStock, getSales, getTax } from '../api.ts';
import { Price } from '../components/Price.tsx';
import { useLoad } from '../components/useLoad.ts';

export function ReportsPage() {
  const sales = useLoad(getSales, 'sales');
  const tax = useLoad(getTax, 'tax');
  const lowStock = useLoad(getLowStock, 'low-stock');
  return (
    <main>
      <h1>Reports</h1>
      <p>Average order {sales.data?.averageOrder}</p>
      <ul>
        {sales.data?.days.map((day) => (
          <li key={day.day}>
            {day.day} {day.orders} <Price cents={day.totalCents} />
          </li>
        ))}
      </ul>
      <ul>
        {tax.data?.regions.map((row) => (
          <li key={`${row.month} ${row.region}`}>
            {row.month} {row.region} <Price cents={row.taxCents} />
          </li>
        ))}
      </ul>
      <p>{lowStock.data?.map((row) => row.sku).join(', ')}</p>
    </main>
  );
}
