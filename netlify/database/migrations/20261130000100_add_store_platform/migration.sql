CREATE TABLE IF NOT EXISTS admin_users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  display_name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('owner', 'admin', 'staff')),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at BIGINT NOT NULL,
  updated_at BIGINT NOT NULL
);

CREATE INDEX IF NOT EXISTS admin_users_active_role_idx ON admin_users(is_active, role);

CREATE TABLE IF NOT EXISTS product_categories (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  slug TEXT NOT NULL UNIQUE,
  description TEXT NOT NULL DEFAULT '',
  parent_id TEXT REFERENCES product_categories(id) ON DELETE SET NULL,
  display_order INTEGER NOT NULL DEFAULT 0,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at BIGINT NOT NULL,
  updated_at BIGINT NOT NULL
);

CREATE TABLE IF NOT EXISTS products (
  id TEXT PRIMARY KEY,
  sku TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  category_id TEXT REFERENCES product_categories(id) ON DELETE SET NULL,
  price NUMERIC(12,2) NOT NULL CHECK (price >= 0),
  stock_quantity INTEGER,
  image_url TEXT NOT NULL DEFAULT '',
  attributes JSONB NOT NULL DEFAULT '[]'::jsonb,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_by TEXT REFERENCES admin_users(id) ON DELETE SET NULL,
  updated_by TEXT REFERENCES admin_users(id) ON DELETE SET NULL,
  created_at BIGINT NOT NULL,
  updated_at BIGINT NOT NULL
);

CREATE INDEX IF NOT EXISTS products_category_active_idx ON products(category_id, is_active, name);

CREATE TABLE IF NOT EXISTS store_orders (
  id TEXT PRIMARY KEY,
  order_code TEXT NOT NULL UNIQUE,
  customer_name TEXT NOT NULL,
  customer_phone TEXT NOT NULL,
  customer_email TEXT NOT NULL DEFAULT '',
  shipping_address TEXT NOT NULL,
  subtotal NUMERIC(12,2) NOT NULL CHECK (subtotal >= 0),
  shipping_fee NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (shipping_fee >= 0),
  total NUMERIC(12,2) NOT NULL CHECK (total >= 0),
  order_status TEXT NOT NULL DEFAULT 'pending_review' CHECK (order_status IN ('pending_review', 'confirmed', 'preparing', 'shipped', 'delivered', 'rejected', 'cancelled')),
  payment_status TEXT NOT NULL DEFAULT 'pending_review' CHECK (payment_status IN ('pending_review', 'confirmed', 'rejected', 'unpaid')),
  shipping_provider TEXT NOT NULL DEFAULT '',
  tracking_number TEXT NOT NULL DEFAULT '',
  slip_asset_key TEXT NOT NULL DEFAULT '',
  slip_mime_type TEXT NOT NULL DEFAULT '',
  slip_ocr_text TEXT NOT NULL DEFAULT '',
  slip_ocr_confidence NUMERIC(5,2),
  slip_review_note TEXT NOT NULL DEFAULT '',
  reviewed_by TEXT REFERENCES admin_users(id) ON DELETE SET NULL,
  reviewed_at BIGINT,
  created_at BIGINT NOT NULL,
  updated_at BIGINT NOT NULL
);

CREATE INDEX IF NOT EXISTS store_orders_status_created_idx ON store_orders(order_status, created_at DESC);
CREATE INDEX IF NOT EXISTS store_orders_tracking_idx ON store_orders(tracking_number);

CREATE TABLE IF NOT EXISTS store_order_lines (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL REFERENCES store_orders(id) ON DELETE CASCADE,
  product_id TEXT REFERENCES products(id) ON DELETE SET NULL,
  sku_snapshot TEXT NOT NULL,
  product_name_snapshot TEXT NOT NULL,
  unit_price NUMERIC(12,2) NOT NULL CHECK (unit_price >= 0),
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  line_total NUMERIC(12,2) NOT NULL CHECK (line_total >= 0)
);

CREATE INDEX IF NOT EXISTS store_order_lines_order_idx ON store_order_lines(order_id);

CREATE TABLE IF NOT EXISTS audit_logs (
  id TEXT PRIMARY KEY,
  actor_id TEXT REFERENCES admin_users(id) ON DELETE SET NULL,
  actor_label TEXT NOT NULL,
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  before_data JSONB,
  after_data JSONB,
  created_at BIGINT NOT NULL
);

CREATE INDEX IF NOT EXISTS audit_logs_entity_idx ON audit_logs(entity_type, entity_id, created_at DESC);
CREATE INDEX IF NOT EXISTS audit_logs_actor_idx ON audit_logs(actor_id, created_at DESC);

CREATE TABLE IF NOT EXISTS social_channels (
  id TEXT PRIMARY KEY,
  channel TEXT NOT NULL CHECK (channel IN ('instagram', 'facebook', 'x', 'line')),
  account_name TEXT NOT NULL DEFAULT '',
  external_account_id TEXT NOT NULL DEFAULT '',
  connection_state TEXT NOT NULL DEFAULT 'not_connected' CHECK (connection_state IN ('not_connected', 'connected', 'needs_setup', 'error')),
  last_error TEXT NOT NULL DEFAULT '',
  connected_at BIGINT,
  updated_at BIGINT NOT NULL
);

CREATE TABLE IF NOT EXISTS social_conversations (
  id TEXT PRIMARY KEY,
  channel TEXT NOT NULL CHECK (channel IN ('instagram', 'facebook', 'x', 'line')),
  external_conversation_id TEXT NOT NULL,
  external_customer_id TEXT NOT NULL DEFAULT '',
  customer_name TEXT NOT NULL DEFAULT '',
  customer_avatar_url TEXT NOT NULL DEFAULT '',
  state TEXT NOT NULL DEFAULT 'open' CHECK (state IN ('open', 'pending', 'closed')),
  assigned_to TEXT REFERENCES admin_users(id) ON DELETE SET NULL,
  linked_order_id TEXT REFERENCES store_orders(id) ON DELETE SET NULL,
  last_message_at BIGINT NOT NULL DEFAULT 0,
  created_at BIGINT NOT NULL,
  updated_at BIGINT NOT NULL,
  UNIQUE(channel, external_conversation_id)
);

CREATE INDEX IF NOT EXISTS social_conversations_inbox_idx ON social_conversations(state, last_message_at DESC);

CREATE TABLE IF NOT EXISTS social_messages (
  id TEXT PRIMARY KEY,
  conversation_id TEXT NOT NULL REFERENCES social_conversations(id) ON DELETE CASCADE,
  external_message_id TEXT NOT NULL DEFAULT '',
  direction TEXT NOT NULL CHECK (direction IN ('inbound', 'outbound')),
  body TEXT NOT NULL DEFAULT '',
  attachments JSONB NOT NULL DEFAULT '[]'::jsonb,
  delivery_state TEXT NOT NULL DEFAULT 'received',
  sent_by TEXT REFERENCES admin_users(id) ON DELETE SET NULL,
  created_at BIGINT NOT NULL
);

CREATE INDEX IF NOT EXISTS social_messages_conversation_idx ON social_messages(conversation_id, created_at);

CREATE TABLE IF NOT EXISTS social_posts (
  id TEXT PRIMARY KEY,
  caption TEXT NOT NULL DEFAULT '',
  media_url TEXT NOT NULL DEFAULT '',
  post_kind TEXT NOT NULL CHECK (post_kind IN ('feed', 'story')),
  scheduled_at BIGINT,
  created_by TEXT REFERENCES admin_users(id) ON DELETE SET NULL,
  created_at BIGINT NOT NULL
);

CREATE TABLE IF NOT EXISTS social_post_targets (
  id TEXT PRIMARY KEY,
  post_id TEXT NOT NULL REFERENCES social_posts(id) ON DELETE CASCADE,
  channel TEXT NOT NULL CHECK (channel IN ('instagram', 'facebook', 'x')),
  state TEXT NOT NULL DEFAULT 'queued' CHECK (state IN ('queued', 'published', 'failed', 'unsupported')),
  external_post_id TEXT NOT NULL DEFAULT '',
  error_message TEXT NOT NULL DEFAULT '',
  published_at BIGINT,
  UNIQUE(post_id, channel)
);

CREATE TABLE IF NOT EXISTS shipping_tracking_events (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL REFERENCES store_orders(id) ON DELETE CASCADE,
  provider TEXT NOT NULL,
  status_code TEXT NOT NULL DEFAULT '',
  status_text TEXT NOT NULL DEFAULT '',
  location TEXT NOT NULL DEFAULT '',
  event_at BIGINT NOT NULL DEFAULT 0,
  recorded_at BIGINT NOT NULL
);

CREATE INDEX IF NOT EXISTS shipping_events_order_idx ON shipping_tracking_events(order_id, event_at DESC);

CREATE TABLE IF NOT EXISTS public_order_submissions (
  id TEXT PRIMARY KEY,
  ip_hash TEXT NOT NULL,
  created_at BIGINT NOT NULL
);

CREATE INDEX IF NOT EXISTS public_order_submissions_ip_time_idx ON public_order_submissions(ip_hash, created_at DESC);

ALTER TABLE admin_users ADD COLUMN IF NOT EXISTS must_change_password BOOLEAN NOT NULL DEFAULT FALSE;

CREATE UNIQUE INDEX IF NOT EXISTS shipping_events_dedup_idx ON shipping_tracking_events(order_id,provider,status_code,event_at,status_text);
CREATE UNIQUE INDEX IF NOT EXISTS social_messages_external_id_idx ON social_messages(external_message_id) WHERE external_message_id <> '';
