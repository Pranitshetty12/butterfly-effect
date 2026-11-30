import { BrowserRouter, Link, Route, Routes, useParams } from 'react-router';
import { AccountPage } from './pages/AccountPage.tsx';
import { CartPage } from './pages/CartPage.tsx';
import { CatalogPage } from './pages/CatalogPage.tsx';
import { CheckoutPage } from './pages/CheckoutPage.tsx';
import { InventoryPage } from './pages/InventoryPage.tsx';
import { InvoicesPage } from './pages/InvoicesPage.tsx';
import { OrderPage } from './pages/OrderPage.tsx';
import { ProductPage } from './pages/ProductPage.tsx';
import { ReportsPage } from './pages/ReportsPage.tsx';

const CART_ID = 1;
const CUSTOMER_ID = 1;

function ProductRoute() {
  return <ProductPage sku={useParams().sku ?? ''} cartId={CART_ID} />;
}

function OrderRoute() {
  return <OrderPage orderId={Number(useParams().id)} />;
}

export function App() {
  return (
    <BrowserRouter>
      <nav>
        <Link to="/">Shop</Link> <Link to="/cart">Cart</Link> <Link to="/account">Account</Link>{' '}
        <Link to="/invoices">Invoices</Link> <Link to="/inventory">Inventory</Link> <Link to="/reports">Reports</Link>
      </nav>
      <Routes>
        <Route path="/" element={<CatalogPage />} />
        <Route path="/products/:sku" element={<ProductRoute />} />
        <Route path="/cart" element={<CartPage cartId={CART_ID} />} />
        <Route path="/checkout" element={<CheckoutPage cartId={CART_ID} />} />
        <Route path="/orders/:id" element={<OrderRoute />} />
        <Route path="/invoices" element={<InvoicesPage />} />
        <Route path="/account" element={<AccountPage customerId={CUSTOMER_ID} />} />
        <Route path="/inventory" element={<InventoryPage />} />
        <Route path="/reports" element={<ReportsPage />} />
      </Routes>
    </BrowserRouter>
  );
}
