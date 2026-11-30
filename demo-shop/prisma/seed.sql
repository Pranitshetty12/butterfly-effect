INSERT INTO "Customer" ("name", "email", "company", "region", "loyalty") VALUES
  ('Ada Marsh', 'ada@example.test', NULL, 'NY', 'standard'),
  ('Ben Oduya', 'ben@example.test', 'Oduya Studio', 'CA', 'silver'),
  ('Cleo Tran', 'cleo@example.test', NULL, 'TX', 'gold'),
  ('Dov Adler', 'dov@example.test', 'Adler & Sons', 'OR', 'standard');

INSERT INTO "Product" ("sku", "name", "category", "priceCents", "taxClass", "active") VALUES
  ('MUG-01', 'Harbor mug', 'kitchen', 1400, 'standard', true),
  ('MUG-02', 'Anchor mug', 'kitchen', 1400, 'standard', true),
  ('TEA-01', 'Smoked tea', 'pantry', 950, 'food', true),
  ('TEA-02', 'Salted caramel tea', 'pantry', 1125, 'food', true),
  ('LMP-01', 'Dock lamp', 'home', 6800, 'standard', true),
  ('BLK-01', 'Wool blanket', 'home', 7500, 'standard', true),
  ('BOK-01', 'Tide tables', 'books', 400, 'standard', true),
  ('BOK-02', 'Knots, illustrated', 'books', 2600, 'exempt', true),
  ('PEN-01', 'Chart pencil', 'books', 260, 'standard', true),
  ('OLD-01', 'Retired lantern', 'home', 5200, 'standard', false);

INSERT INTO "Stock" ("productId", "onHand", "reserved", "reorderPoint") VALUES
  (1, 40, 2, 5), (2, 12, 8, 5), (3, 60, 0, 10), (4, 9, 0, 10), (5, 6, 1, 2),
  (6, 3, 3, 2), (7, 100, 0, 5), (8, 15, 0, 5), (9, 200, 4, 20), (10, 0, 0, 0);

INSERT INTO "Discount" ("code", "kind", "value", "minSpendCents", "expiresAt", "usageCount") VALUES
  ('TIDE10', 'percent', 10, 5000, NULL, 3),
  ('WELCOME5', 'fixed', 500, 0, NULL, 12),
  ('BIG15', 'percent', 15, 15000, NULL, 0),
  ('SUMMER', 'percent', 20, 0, '2025-09-01T00:00:00Z', 41);

INSERT INTO "Order" ("customerId", "status", "subtotalCents", "discountCents", "shippingCents", "taxCents", "totalCents", "placedAt") VALUES
  (1, 'placed', 2800, 0, 720, 249, 3769, '2025-12-31T23:30:00Z'),
  (2, 'placed', 6800, 136, 595, 483, 7742, '2026-01-01T02:15:00Z'),
  (3, 'cancelled', 1400, 70, 595, 83, 2008, '2026-01-01T15:00:00Z'),
  (1, 'placed', 400, 0, 595, 36, 1031, '2026-01-02T04:59:00Z');

INSERT INTO "OrderItem" ("orderId", "productId", "quantity", "unitPriceCents", "lineCents") VALUES
  (1, 1, 2, 1400, 2800), (2, 5, 1, 6800, 6800), (3, 2, 1, 1400, 1400), (4, 7, 1, 400, 400);

INSERT INTO "Invoice" ("orderId", "number", "issuedOn", "dueOn", "taxCents", "totalCents") VALUES
  (1, 'INV-202512-00001', '2025-12-31', '2026-01-14', 249, 3769),
  (2, 'INV-202512-00002', '2025-12-31', '2026-01-14', 483, 7742);

INSERT INTO "InvoiceLine" ("invoiceId", "position", "description", "quantity", "netCents", "taxCents") VALUES
  (1, 1, 'Harbor mug [MUG-01]', 2, 2800, 249),
  (2, 1, 'Dock lamp [LMP-01]', 1, 6664, 483);

INSERT INTO "Cart" ("customerId", "discountCode") VALUES (1, NULL), (2, 'TIDE10'), (3, NULL);

INSERT INTO "CartItem" ("cartId", "productId", "quantity") VALUES
  (1, 1, 1), (1, 9, 2), (2, 5, 1), (2, 3, 2), (3, 8, 1);
