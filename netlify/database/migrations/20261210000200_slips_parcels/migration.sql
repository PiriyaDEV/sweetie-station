-- Bank slips already checked, by bank reference, so the same slip cannot pay twice.
CREATE TABLE IF NOT EXISTS slip_checks (
  trans_ref TEXT PRIMARY KEY,
  message_id TEXT NOT NULL,
  line_user_id TEXT NOT NULL,
  amount NUMERIC NOT NULL DEFAULT 0,
  order_id TEXT,
  checked_at BIGINT NOT NULL
);

-- Latest Thailand Post status of each shipped parcel.
CREATE TABLE IF NOT EXISTS parcel_tracking (
  barcode TEXT PRIMARY KEY,
  status TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  location TEXT NOT NULL DEFAULT '',
  event_at TEXT NOT NULL DEFAULT '',
  delivered BOOLEAN NOT NULL DEFAULT FALSE,
  events JSONB NOT NULL DEFAULT '[]'::jsonb,
  checked_at BIGINT NOT NULL
);
CREATE INDEX IF NOT EXISTS orders_line_user_idx ON orders(line_user_id) WHERE line_user_id IS NOT NULL;
