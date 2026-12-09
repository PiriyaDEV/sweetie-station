-- LINE's read token for each customer message: marking a chat read in the app marks it read in LINE OA too.
ALTER TABLE line_messages ADD COLUMN IF NOT EXISTS mark_as_read_token TEXT;
