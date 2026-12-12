-- Применить перед обновлением L2. Старые коды без назначения потребуется запросить заново.
BEGIN;
ALTER TABLE rep_users_email
  ADD COLUMN IF NOT EXISTS purpose text CHECK (purpose IN ('register','reset','change')),
  ADD COLUMN IF NOT EXISTS auth_id numeric(20),
  ADD COLUMN IF NOT EXISTS used_at timestamptz;
UPDATE rep_users_email SET used_at=clock_timestamp(),code='' WHERE purpose IS NULL AND used_at IS NULL;
CREATE INDEX IF NOT EXISTS i_rep_users_email_latest ON rep_users_email(lower(email),purpose,insdate DESC);
CREATE INDEX IF NOT EXISTS i_rep_users_auth_key ON rep_users_auth(key_socket) WHERE key_socket IS NOT NULL;
COMMIT;
