-- Product stock: the catalog the admin picks from when creating an order.
CREATE TABLE IF NOT EXISTS stock_products (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  image TEXT NOT NULL DEFAULT '',
  price NUMERIC NOT NULL DEFAULT 0,
  cost_rmb NUMERIC,
  stock INTEGER NOT NULL DEFAULT 0,
  note TEXT NOT NULL DEFAULT '',
  created_at BIGINT NOT NULL,
  updated_at BIGINT NOT NULL
);

CREATE INDEX IF NOT EXISTS stock_products_name_idx ON stock_products(name);
