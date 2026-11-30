import { useState } from 'react';
import { applyDiscount, getCart, setCartItem } from '../api.ts';
import { Price } from '../components/Price.tsx';
import { useLoad } from '../components/useLoad.ts';

export function CartPage({ cartId }: { cartId: number }) {
  const { data, error, reload } = useLoad(() => getCart(cartId), String(cartId));
  const [code, setCode] = useState('');
  if (error) return <p role="alert">{error}</p>;
  if (!data) return <p>Loading your cart</p>;
  return (
    <main>
      <h1>Your cart</h1>
      <ul>
        {data.quote.lines.map((line) => (
          <li key={line.sku}>
            {line.sku} × {line.quantity} <Price cents={line.lineCents} />
            <button onClick={() => void setCartItem(cartId, line.sku, 0).then(reload)}>Remove</button>
          </li>
        ))}
      </ul>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void applyDiscount(cartId, code).then(reload);
        }}
      >
        <input aria-label="Discount code" value={code} onChange={(event) => setCode(event.target.value)} />
        <button>Apply code</button>
      </form>
      {data.quote.discountRefused && <p role="status">This code does not apply: {data.quote.discountRefused}</p>}
      <p>
        Total <Price cents={data.quote.totalCents} />
      </p>
    </main>
  );
}
