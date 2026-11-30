export interface ProductSummary {
  sku: string;
  name: string;
  category: string;
  priceCents: number;
  stock: string;
}

export interface CartView {
  id: number;
  discountCode: string | null;
  quote: {
    lines: { sku: string; quantity: number; lineCents: number }[];
    subtotalCents: number;
    discountCents: number;
    shippingCents: number;
    taxCents: number;
    totalCents: number;
    discountRefused: string | null;
  };
}

export interface OrderView {
  id: number;
  status: string;
  totalCents: number;
  invoiceNumber: string | null;
  items: { sku: string; name: string; quantity: number; lineCents: number }[];
}

export interface InvoiceView {
  number: string;
  billTo: string;
  issuedOn: string;
  dueOn: string;
  lines: { description: string; quantity: number; net: string; tax: string }[];
  tax: string;
  total: string;
}

async function request<T>(method: string, url: string, body?: unknown): Promise<T> {
  const init: RequestInit = { method };
  if (body !== undefined) {
    init.headers = { 'content-type': 'application/json' };
    init.body = JSON.stringify(body);
  }
  const response = await fetch(url, init);
  const data = await response.json();
  if (!response.ok) throw new Error(data.message);
  return data as T;
}

export const getProducts = (sort: string) => request<ProductSummary[]>('GET', `/api/products?sort=${sort}`);
export const getCategories = () => request<string[]>('GET', '/api/categories');
export const getProduct = (sku: string) =>
  request<ProductSummary & { available: number }>('GET', `/api/products/${sku}`);
export const createCart = (customerId: number) => request<{ id: number }>('POST', '/api/carts', { customerId });
export const getCart = (id: number) => request<CartView>('GET', `/api/carts/${id}`);
export const setCartItem = (id: number, sku: string, quantity: number) =>
  request<CartView>('PUT', `/api/carts/${id}/items/${sku}`, { quantity });
export const applyDiscount = (id: number, code: string) =>
  request<CartView>('POST', `/api/carts/${id}/discount`, { code });
export const placeOrder = (cartId: number) => request<OrderView>('POST', '/api/orders', { cartId });
export const getOrders = (customerId: number) =>
  request<{ id: number; status: string; totalCents: number }[]>('GET', `/api/orders?customerId=${customerId}`);
export const getOrder = (id: number) => request<OrderView>('GET', `/api/orders/${id}`);
export const cancelOrder = (id: number) => request<OrderView>('POST', `/api/orders/${id}/cancel`);
export const getInvoice = (orderId: number) => request<InvoiceView>('GET', `/api/orders/${orderId}/invoice`);
export const getInvoices = () => request<{ number: string; issuedOn: string; total: string }[]>('GET', '/api/invoices');
export const getInventory = () =>
  request<{ sku: string; available: number; status: string; reorder: number }[]>('GET', '/api/inventory');
export const adjustInventory = (sku: string, delta: number) =>
  request<{ available: number }>('POST', `/api/inventory/${sku}/adjust`, { delta });
export const getCustomer = (id: number) =>
  request<{ displayName: string; loyalty: string; orderCount: number }>('GET', `/api/customers/${id}`);
export const updateCustomer = (id: number, company: string | null) =>
  request<{ displayName: string }>('PATCH', `/api/customers/${id}`, { company });
export const getSales = () =>
  request<{ days: { day: string; orders: number; totalCents: number }[]; averageOrder: string }>('GET', '/api/reports/sales');
export const getTax = () =>
  request<{ regions: { month: string; region: string; taxCents: number }[] }>('GET', '/api/reports/tax');
export const getLowStock = () => request<{ sku: string; status: string }[]>('GET', '/api/reports/low-stock');
