-- LINE OA chat: keep every customer and admin message, and remember what the admin has read.
ALTER TABLE line_messages ADD COLUMN IF NOT EXISTS message_type TEXT NOT NULL DEFAULT 'text';
ALTER TABLE line_messages ADD COLUMN IF NOT EXISTS payload JSONB NOT NULL DEFAULT '{}'::jsonb;

CREATE TABLE IF NOT EXISTS line_chat_reads (
  line_user_id TEXT PRIMARY KEY,
  last_read_at BIGINT NOT NULL DEFAULT 0
);

-- Messages imported before this migration count as already read, so the inbox does not start full of old unread chats.
INSERT INTO line_chat_reads (line_user_id, last_read_at)
SELECT line_user_id, MAX(timestamp) FROM line_messages WHERE line_user_id <> '' GROUP BY line_user_id
ON CONFLICT (line_user_id) DO NOTHING;

CREATE INDEX IF NOT EXISTS line_messages_time_idx ON line_messages(timestamp DESC);
