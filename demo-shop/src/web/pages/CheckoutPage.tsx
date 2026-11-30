import { useState } from 'react';
import { getCart, placeOrder } from '../api.ts';
import type { OrderView } from '../api.ts';
import { Price } from '../components/Price.tsx';
import { useLoad } from '../components/useLoad.ts';

export function CheckoutPage({ cartId }: { cartId: number }) {
  const cart = useLoad(() => getCart(cartId), String(cartId));
  const [order, setOrder] = useState<OrderView | null>(null);
  if (order) return <p>Thank you. Your order number is {order.id}.</p>;
  if (!cart.data) return <p>Loading the checkout</p>;
  return (
    <main>
      <h1>Checkout</h1>
      <p>
        Tax <Price cents={cart.data.quote.taxCents} />
      </p>
      <p>
        Shipping <Price cents={cart.data.quote.shippingCents} />
      </p>
      <p>
        To pay <Price cents={cart.data.quote.totalCents} />
      </p>
      <button onClick={() => void placeOrder(cartId).then(setOrder)}>Place order</button>
    </main>
  );
}
