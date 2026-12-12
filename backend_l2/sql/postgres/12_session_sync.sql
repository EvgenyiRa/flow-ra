-- Выполнить до запуска обновлённого L2 от имени владельца таблиц.
BEGIN;
ALTER TABLE rep_users ADD COLUMN IF NOT EXISTS rights_version bigint NOT NULL DEFAULT 0;
CREATE TABLE IF NOT EXISTS rep_session_sync (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id numeric(17) NOT NULL,
  revoked_keys text[] NOT NULL DEFAULT '{}',
  keep_key text,
  rights_version bigint
);
COMMIT;
