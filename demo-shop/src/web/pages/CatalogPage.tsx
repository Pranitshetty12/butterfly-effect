import { useState } from 'react';
import { getCategories, getProducts } from '../api.ts';
import { Price } from '../components/Price.tsx';
import { useLoad } from '../components/useLoad.ts';

export function CatalogPage() {
  const [sort, setSort] = useState('name');
  const products = useLoad(() => getProducts(sort), sort);
  const categories = useLoad(getCategories, 'categories');
  return (
    <main>
      <h1>Everything for the shoreline</h1>
      <p>{categories.data?.join(', ')}</p>
      <label>
        Sort by
        <select value={sort} onChange={(event) => setSort(event.target.value)}>
          <option value="name">Name</option>
          <option value="price-asc">Cheapest first</option>
          <option value="price-desc">Most expensive first</option>
        </select>
      </label>
      {products.error && <p role="alert">{products.error}</p>}
      <ul>
        {products.data?.map((product) => (
          <li key={product.sku}>
            <a href={`/products/${product.sku}`}>{product.name}</a> <Price cents={product.priceCents} /> {product.stock}
          </li>
        ))}
      </ul>
    </main>
  );
}
