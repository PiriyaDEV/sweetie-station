-- Products can be sold as preorder, ready to ship, or both.
ALTER TABLE stock_products ADD COLUMN IF NOT EXISTS is_preorder BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE stock_products ADD COLUMN IF NOT EXISTS is_ready BOOLEAN NOT NULL DEFAULT TRUE;
-- Preorder price and a rough cost, kept only to show an estimated profit.
ALTER TABLE stock_products ADD COLUMN IF NOT EXISTS preorder_price NUMERIC;
ALTER TABLE stock_products ADD COLUMN IF NOT EXISTS preorder_est_cost NUMERIC;

-- Each time stock is added it is its own lot with its own rate and cost; orders take from the oldest lot first (FIFO).
CREATE TABLE IF NOT EXISTS stock_lots (
  id TEXT PRIMARY KEY,
  product_id TEXT NOT NULL REFERENCES stock_products(id) ON DELETE CASCADE,
  qty_in INTEGER NOT NULL CHECK (qty_in > 0),
  qty_left INTEGER NOT NULL CHECK (qty_left >= 0),
  cost_rmb NUMERIC,
  rate NUMERIC,
  cost_thb NUMERIC NOT NULL DEFAULT 0,
  china_ship NUMERIC NOT NULL DEFAULT 0,
  unit_cost NUMERIC NOT NULL DEFAULT 0,
  sale_price NUMERIC,
  note TEXT NOT NULL DEFAULT '',
  received_at BIGINT NOT NULL,
  created_at BIGINT NOT NULL
);
CREATE INDEX IF NOT EXISTS stock_lots_fifo_idx ON stock_lots(product_id, received_at, created_at);

-- Every unit taken out of a lot: by an order line, or by a manual adjustment with a reason.
CREATE TABLE IF NOT EXISTS stock_moves (
  id TEXT PRIMARY KEY,
  lot_id TEXT NOT NULL REFERENCES stock_lots(id) ON DELETE CASCADE,
  product_id TEXT NOT NULL,
  order_id TEXT,
  line_index INTEGER,
  qty INTEGER NOT NULL CHECK (qty > 0),
  unit_cost NUMERIC NOT NULL DEFAULT 0,
  reason TEXT NOT NULL DEFAULT '',
  at BIGINT NOT NULL
);
CREATE INDEX IF NOT EXISTS stock_moves_order_idx ON stock_moves(order_id) WHERE order_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS stock_moves_lot_idx ON stock_moves(lot_id);

-- Stock counted before lots existed becomes each product's first lot, costed at the shop's saved exchange rate.
INSERT INTO stock_lots (id, product_id, qty_in, qty_left, cost_rmb, rate, cost_thb, china_ship, unit_cost, sale_price, note, received_at, created_at)
SELECT 'lot-opening-' || p.id, p.id, p.stock, p.stock, p.cost_rmb, r.rate,
       COALESCE(p.cost_rmb * r.rate, 0), 0, COALESCE(p.cost_rmb * r.rate, 0), p.price, 'ยอดยกมา', p.created_at, p.updated_at
  FROM stock_products p
 CROSS JOIN (SELECT COALESCE((SELECT NULLIF(snapshot->>'exchangeRate', '')::numeric FROM app_state WHERE id = 'shared'), 5.02) AS rate) r
 WHERE p.stock > 0
ON CONFLICT (id) DO NOTHING;
UPDATE stock_products SET is_ready = TRUE WHERE is_ready IS DISTINCT FROM TRUE AND is_preorder = FALSE;

-- The order's flow: steps done, payments, deposit, shipping, gift wrap, address, purchase costs and cancellation.
ALTER TABLE orders ADD COLUMN IF NOT EXISTS flow JSONB;
-- Orders that took items from the old stock count keep that stock as it is when they are edited.
UPDATE orders o SET flow = jsonb_build_object('legacyStock', TRUE)
 WHERE o.flow IS NULL AND EXISTS (SELECT 1 FROM order_lines l WHERE l.order_id = o.id AND l.product_id IS NOT NULL);

-- A preorder item's rough cost, copied from the product when it is ordered.
ALTER TABLE order_lines ADD COLUMN IF NOT EXISTS est_cost NUMERIC;

-- The customer's latest delivery address, offered for their next order.
ALTER TABLE line_contacts ADD COLUMN IF NOT EXISTS address JSONB;
