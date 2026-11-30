import { adjustInventory, getInventory } from '../api.ts';
import { useLoad } from '../components/useLoad.ts';

export function InventoryPage() {
  const { data, reload } = useLoad(getInventory, 'inventory');
  return (
    <main>
      <h1>Inventory</h1>
      <ul>
        {data?.map((row) => (
          <li key={row.sku}>
            {row.sku} {row.available} {row.status}
            <button onClick={() => void adjustInventory(row.sku, 1).then(reload)}>Add one</button>
          </li>
        ))}
      </ul>
    </main>
  );
}
