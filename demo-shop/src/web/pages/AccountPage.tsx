import { getCustomer, getOrders, updateCustomer } from '../api.ts';
import { Price } from '../components/Price.tsx';
import { useLoad } from '../components/useLoad.ts';

export function AccountPage({ customerId }: { customerId: number }) {
  const customer = useLoad(() => getCustomer(customerId), `customer-${customerId}`);
  const orders = useLoad(() => getOrders(customerId), `orders-${customerId}`);
  return (
    <main>
      <h1>{customer.data?.displayName}</h1>
      <ul>
        {orders.data?.map((order) => (
          <li key={order.id}>
            Order {order.id} {order.status} <Price cents={order.totalCents} />
          </li>
        ))}
      </ul>
      <button onClick={() => void updateCustomer(customerId, null).then(customer.reload)}>Remove company</button>
    </main>
  );
}
