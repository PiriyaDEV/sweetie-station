-- Post to X: account connections and the shop's closing post, one JSON value per id.
CREATE TABLE IF NOT EXISTS social_settings (
  id TEXT PRIMARY KEY,
  value JSONB NOT NULL,
  updated_at BIGINT NOT NULL
);

-- One X thread per Instagram post. `parts` records what is already on X, so a thread can be resumed without posting twice.
CREATE TABLE IF NOT EXISTS x_threads (
  instagram_id TEXT PRIMARY KEY,
  parts JSONB NOT NULL,
  done BOOLEAN NOT NULL DEFAULT FALSE,
  locked_until BIGINT NOT NULL DEFAULT 0,
  updated_at BIGINT NOT NULL
);
