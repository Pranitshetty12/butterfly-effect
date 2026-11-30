import { cancelOrder, getInvoice, getOrder } from '../api.ts';
import { Price } from '../components/Price.tsx';
import { useLoad } from '../components/useLoad.ts';

export function OrderPage({ orderId }: { orderId: number }) {
  const order = useLoad(() => getOrder(orderId), `order-${orderId}`);
  const invoice = useLoad(() => getInvoice(orderId), `invoice-${orderId}`);
  if (!order.data) return <p>Loading the order</p>;
  return (
    <main>
      <h1>Order {order.data.id}</h1>
      <p>
        {order.data.status} <Price cents={order.data.totalCents} />
      </p>
      {invoice.data && (
        <section>
          <h2>Invoice {invoice.data.number}</h2>
          <p>{invoice.data.billTo}</p>
          <table>
            <tbody>
              {invoice.data.lines.map((line) => (
                <tr key={line.description}>
                  <td>{line.description}</td>
                  <td>{line.quantity}</td>
                  <td>{line.net}</td>
                  <td>{line.tax}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p>Total {invoice.data.total}</p>
        </section>
      )}
      <button onClick={() => void cancelOrder(orderId).then(order.reload)}>Cancel order</button>
    </main>
  );
}
