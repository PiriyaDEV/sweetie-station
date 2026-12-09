-- Each item is ready to ship (cost known when the order is made) or a preorder (cost added once it is bought).
ALTER TABLE order_lines ADD COLUMN IF NOT EXISTS fulfillment TEXT NOT NULL DEFAULT 'preorder';
ALTER TABLE order_lines DROP CONSTRAINT IF EXISTS order_lines_fulfillment_check;
ALTER TABLE order_lines ADD CONSTRAINT order_lines_fulfillment_check CHECK (fulfillment IN ('ready', 'preorder'));
-- Parcel tracking number, set when the order is shipped.
ALTER TABLE orders ADD COLUMN IF NOT EXISTS tracking_no TEXT NOT NULL DEFAULT '';
