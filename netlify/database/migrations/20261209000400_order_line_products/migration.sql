-- Order items picked from stock remember their product, so saving an order can adjust stock.
ALTER TABLE order_lines ADD COLUMN IF NOT EXISTS product_id TEXT;
CREATE INDEX IF NOT EXISTS order_lines_product_idx ON order_lines(product_id) WHERE product_id IS NOT NULL;
