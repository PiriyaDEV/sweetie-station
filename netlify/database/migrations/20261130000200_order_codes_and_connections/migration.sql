-- Human-friendly public order codes (SS-XXXX-XXXX) shared by admin orders and storefront orders.
-- Codes avoid the confusable letters I, L, O and U, so customers can read them aloud or type them.
CREATE OR REPLACE FUNCTION sweetie_order_code(seed TEXT) RETURNS TEXT AS $$
DECLARE
  alphabet CONSTANT TEXT := '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
  digest TEXT := md5(seed);
  body TEXT := '';
  idx INTEGER;
BEGIN
  FOR idx IN 0..7 LOOP
    body := body || substr(alphabet, (get_byte(decode(digest, 'hex'), idx) % 32) + 1, 1);
  END LOOP;
  RETURN 'SS-' || substr(body, 1, 4) || '-' || substr(body, 5, 4);
END;
$$ LANGUAGE plpgsql IMMUTABLE;

ALTER TABLE orders ADD COLUMN IF NOT EXISTS order_code TEXT;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS shipping_provider TEXT NOT NULL DEFAULT '';
ALTER TABLE orders ADD COLUMN IF NOT EXISTS tracking_number TEXT NOT NULL DEFAULT '';

-- Codes are derived from the stable source key so master re-syncs keep the same code.
CREATE OR REPLACE FUNCTION sweetie_assign_order_code() RETURNS TRIGGER AS $$
DECLARE
  attempt INTEGER := 0;
  candidate TEXT;
BEGIN
  IF NEW.order_code IS NOT NULL AND NEW.order_code <> '' THEN RETURN NEW; END IF;
  LOOP
    candidate := sweetie_order_code(COALESCE(NEW.source_key, NEW.id) || CASE WHEN attempt = 0 THEN '' ELSE ':' || attempt END);
    EXIT WHEN NOT EXISTS (SELECT 1 FROM orders WHERE order_code = candidate)
          AND NOT EXISTS (SELECT 1 FROM store_orders WHERE order_code = candidate);
    attempt := attempt + 1;
  END LOOP;
  NEW.order_code := candidate;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS orders_assign_order_code ON orders;
CREATE TRIGGER orders_assign_order_code BEFORE INSERT ON orders FOR EACH ROW EXECUTE FUNCTION sweetie_assign_order_code();

DO $$
DECLARE
  row_record RECORD;
  attempt INTEGER;
  candidate TEXT;
BEGIN
  FOR row_record IN SELECT id, source_key FROM orders WHERE order_code IS NULL OR order_code = '' ORDER BY created_at, id LOOP
    attempt := 0;
    LOOP
      candidate := sweetie_order_code(COALESCE(row_record.source_key, row_record.id) || CASE WHEN attempt = 0 THEN '' ELSE ':' || attempt END);
      EXIT WHEN NOT EXISTS (SELECT 1 FROM orders WHERE order_code = candidate);
      attempt := attempt + 1;
    END LOOP;
    UPDATE orders SET order_code = candidate WHERE id = row_record.id;
  END LOOP;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS orders_order_code_idx ON orders(order_code);

-- Thai bank slip mini-QR data (Bank of Thailand slip-verify payload) for duplicate-slip detection.
ALTER TABLE store_orders ADD COLUMN IF NOT EXISTS slip_trans_ref TEXT NOT NULL DEFAULT '';
ALTER TABLE store_orders ADD COLUMN IF NOT EXISTS slip_sending_bank TEXT NOT NULL DEFAULT '';
ALTER TABLE store_orders ADD COLUMN IF NOT EXISTS slip_amount NUMERIC(12,2);
CREATE UNIQUE INDEX IF NOT EXISTS store_orders_slip_trans_ref_idx ON store_orders(slip_trans_ref) WHERE slip_trans_ref <> '';

-- Channel credentials entered from the admin Connections page, encrypted with AES-256-GCM.
ALTER TABLE social_channels ADD COLUMN IF NOT EXISTS credentials_encrypted TEXT NOT NULL DEFAULT '';
ALTER TABLE social_channels ADD COLUMN IF NOT EXISTS updated_by TEXT REFERENCES admin_users(id) ON DELETE SET NULL;
CREATE UNIQUE INDEX IF NOT EXISTS social_channels_channel_idx ON social_channels(channel);

ALTER TABLE social_conversations ADD COLUMN IF NOT EXISTS unread_count INTEGER NOT NULL DEFAULT 0;

CREATE INDEX IF NOT EXISTS audit_logs_created_idx ON audit_logs(created_at DESC);
