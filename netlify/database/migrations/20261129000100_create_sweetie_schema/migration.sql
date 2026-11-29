CREATE TABLE IF NOT EXISTS master_sync_runs (
  id TEXT PRIMARY KEY,
  source_title TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('running', 'completed', 'failed')),
  started_at BIGINT NOT NULL,
  finished_at BIGINT,
  sheet_count INTEGER NOT NULL DEFAULT 0,
  row_count INTEGER NOT NULL DEFAULT 0,
  order_count INTEGER NOT NULL DEFAULT 0,
  line_count INTEGER NOT NULL DEFAULT 0,
  image_count INTEGER NOT NULL DEFAULT 0,
  summary JSONB NOT NULL DEFAULT '{}'::jsonb
);

CREATE TABLE IF NOT EXISTS master_tabs (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  source_sheet_id TEXT,
  source_position INTEGER NOT NULL DEFAULT 0,
  headers JSONB NOT NULL DEFAULT '[]'::jsonb,
  image_columns JSONB NOT NULL DEFAULT '{}'::jsonb,
  app_sheet_id TEXT,
  sync_run_id TEXT NOT NULL REFERENCES master_sync_runs(id),
  updated_at BIGINT NOT NULL
);

CREATE TABLE IF NOT EXISTS master_rows (
  tab_id TEXT NOT NULL REFERENCES master_tabs(id) ON DELETE CASCADE,
  row_number INTEGER NOT NULL,
  cells JSONB NOT NULL DEFAULT '[]'::jsonb,
  images JSONB NOT NULL DEFAULT '[]'::jsonb,
  sync_run_id TEXT NOT NULL REFERENCES master_sync_runs(id),
  PRIMARY KEY (tab_id, row_number)
);

CREATE TABLE IF NOT EXISTS app_sheets (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  title_key TEXT NOT NULL DEFAULT '',
  kind TEXT NOT NULL CHECK (kind IN ('sales', 'haul')),
  month_key TEXT NOT NULL,
  year INTEGER NOT NULL,
  custom_name TEXT,
  source_tab_id TEXT REFERENCES master_tabs(id) ON DELETE SET NULL,
  display_order INTEGER NOT NULL DEFAULT 0,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  next_row INTEGER NOT NULL DEFAULT 2,
  updated_at BIGINT NOT NULL
);

CREATE TABLE IF NOT EXISTS orders (
  id TEXT PRIMARY KEY,
  sheet_id TEXT NOT NULL REFERENCES app_sheets(id) ON DELETE CASCADE,
  source_tab_id TEXT REFERENCES master_tabs(id) ON DELETE SET NULL,
  source_key TEXT UNIQUE,
  source_type TEXT NOT NULL CHECK (source_type IN ('master', 'app', 'override')),
  sheet_row INTEGER NOT NULL,
  day TEXT NOT NULL DEFAULT '',
  line_name TEXT NOT NULL DEFAULT '',
  line_user_id TEXT,
  customer_name TEXT NOT NULL DEFAULT '',
  payment_status TEXT NOT NULL DEFAULT '',
  shipping_status TEXT NOT NULL DEFAULT '',
  exchange_rate NUMERIC,
  is_campaign BOOLEAN NOT NULL DEFAULT FALSE,
  campaign_discount NUMERIC NOT NULL DEFAULT 0,
  gross_sales NUMERIC NOT NULL DEFAULT 0,
  total_sales NUMERIC NOT NULL DEFAULT 0,
  bank_total NUMERIC NOT NULL DEFAULT 0,
  deposit_total NUMERIC NOT NULL DEFAULT 0,
  profit_amount NUMERIC,
  profit_percent NUMERIC,
  quantity NUMERIC NOT NULL DEFAULT 0,
  sync_run_id TEXT REFERENCES master_sync_runs(id),
  created_at BIGINT NOT NULL,
  updated_at BIGINT NOT NULL
);

CREATE INDEX IF NOT EXISTS orders_sheet_row_idx ON orders(sheet_id, sheet_row);
CREATE INDEX IF NOT EXISTS orders_source_sync_idx ON orders(source_type, sync_run_id);

CREATE TABLE IF NOT EXISTS order_lines (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  line_index INTEGER NOT NULL,
  source_tab_id TEXT REFERENCES master_tabs(id) ON DELETE SET NULL,
  source_row INTEGER,
  item_name TEXT NOT NULL DEFAULT '',
  image_name TEXT,
  quantity NUMERIC NOT NULL DEFAULT 0,
  sale_price NUMERIC NOT NULL DEFAULT 0,
  bank_amount NUMERIC NOT NULL DEFAULT 0,
  deposit_amount NUMERIC NOT NULL DEFAULT 0,
  profit_amount NUMERIC,
  profit_percent NUMERIC,
  cost_rmb NUMERIC,
  cost_thb NUMERIC,
  images JSONB,
  attributes JSONB NOT NULL DEFAULT '[]'::jsonb,
  UNIQUE(order_id, line_index)
);

CREATE INDEX IF NOT EXISTS order_lines_order_idx ON order_lines(order_id, line_index);

CREATE TABLE IF NOT EXISTS app_state (
  id TEXT PRIMARY KEY,
  snapshot JSONB NOT NULL,
  updated_at BIGINT NOT NULL
);

CREATE TABLE IF NOT EXISTS line_contacts (
  line_user_id TEXT PRIMARY KEY,
  display_name TEXT NOT NULL DEFAULT '',
  picture_url TEXT NOT NULL DEFAULT '',
  updated_at BIGINT NOT NULL
);

CREATE TABLE IF NOT EXISTS line_messages (
  message_id TEXT PRIMARY KEY,
  line_user_id TEXT NOT NULL DEFAULT '',
  sender TEXT NOT NULL DEFAULT '',
  text TEXT NOT NULL DEFAULT '',
  timestamp BIGINT NOT NULL DEFAULT 0,
  unsent BOOLEAN NOT NULL DEFAULT FALSE
);

CREATE INDEX IF NOT EXISTS line_messages_user_time_idx ON line_messages(line_user_id, timestamp DESC);
