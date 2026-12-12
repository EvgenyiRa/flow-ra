-- Применить перед обновлением L2. Таблица хранит только ещё не опубликованные вложения.
BEGIN;
CREATE TABLE IF NOT EXISTS chat_pending_uploads (
  ticket text PRIMARY KEY,
  group_id numeric NOT NULL,
  user_id numeric NOT NULL,
  files jsonb NOT NULL,
  expires_at timestamptz NOT NULL,
  retry_at timestamptz
);
CREATE INDEX IF NOT EXISTS i_pending_expiry ON chat_pending_uploads (expires_at);
COMMIT;
