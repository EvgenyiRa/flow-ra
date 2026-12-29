-- Применить после 13_deleted_sessions.sql от имени владельца таблиц.
-- Криптографическая привязка сессии к браузеру (ECDSA P-256) и срок жизни сессии 30 дней с продлением.
BEGIN;
ALTER TABLE rep_users_auth
  ADD COLUMN IF NOT EXISTS pub_key text NULL,
  ADD COLUMN IF NOT EXISTS user_agent varchar(300) NULL,
  ADD COLUMN IF NOT EXISTS last_active timestamp with time zone NULL,
  ADD COLUMN IF NOT EXISTS expires_at timestamp with time zone NULL;

UPDATE rep_users_auth
   SET last_active = COALESCE(updstate, insdate)
 WHERE last_active IS NULL;

CREATE INDEX IF NOT EXISTS i_rep_users_auth_user_key
  ON rep_users_auth (user_id, last_active DESC)
  WHERE key_socket IS NOT NULL;

COMMENT ON COLUMN rep_users_auth.pub_key IS 'Открытый ключ браузера ECDSA P-256 (SPKI DER base64) для криптографической привязки сессии';
COMMENT ON COLUMN rep_users_auth.user_agent IS 'User-Agent браузера/устройства (отображается пользователю в списке активных сессий)';
COMMENT ON COLUMN rep_users_auth.last_active IS 'Дата и время последней активности или продления сессии';
COMMENT ON COLUMN rep_users_auth.expires_at IS 'Срок истечения сессии (30 дней от создания, продлевается при активности)';
COMMIT;
