import { getProduct, setCartItem } from '../api.ts';
import { Price } from '../components/Price.tsx';
import { useLoad } from '../components/useLoad.ts';

export function ProductPage({ sku, cartId }: { sku: string; cartId: number }) {
  const { data, error } = useLoad(() => getProduct(sku), sku);
  if (error) return <p role="alert">{error}</p>;
  if (!data) return <p>Loading the product</p>;
  return (
    <main>
      <h1>{data.name}</h1>
      <Price cents={data.priceCents} />
      <p>{data.available} available</p>
      <button disabled={data.available === 0} onClick={() => void setCartItem(cartId, sku, 1)}>
        Add to cart
      </button>
    </main>
  );
}
