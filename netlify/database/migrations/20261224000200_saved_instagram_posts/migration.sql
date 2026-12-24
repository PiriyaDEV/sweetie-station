-- Instagram posts the post-to-x skill saved from the browser, so the shop can review them without an access token.
CREATE TABLE IF NOT EXISTS instagram_posts (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  post JSONB NOT NULL,
  saved_at BIGINT NOT NULL
);

CREATE TABLE IF NOT EXISTS instagram_photos (
  id TEXT PRIMARY KEY,
  post_id TEXT NOT NULL REFERENCES instagram_posts(id) ON DELETE CASCADE,
  type TEXT NOT NULL,
  data BYTEA NOT NULL
);
CREATE INDEX IF NOT EXISTS instagram_photos_post_idx ON instagram_photos (post_id);
