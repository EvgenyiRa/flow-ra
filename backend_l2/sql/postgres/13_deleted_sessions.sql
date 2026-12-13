-- Применить после 12_session_sync.sql от имени владельца таблиц.
BEGIN;
-- Запоминаем ключи в той же транзакции, даже если удаляют сначала журнал, а затем пользователя.
CREATE OR REPLACE FUNCTION queue_deleted_sessions() RETURNS trigger
LANGUAGE plpgsql AS $body$
BEGIN
  IF TG_TABLE_NAME='rep_users_auth' THEN
    INSERT INTO rep_session_sync(user_id,revoked_keys)
      SELECT user_id,array_agg(key_socket::text) FROM removed
       WHERE key_socket IS NOT NULL GROUP BY user_id;
  ELSE
    INSERT INTO rep_session_sync(user_id,revoked_keys)
      SELECT a.user_id,array_agg(a.key_socket::text)
        FROM rep_users_auth a JOIN removed r ON r.user_id=a.user_id
       WHERE a.key_socket IS NOT NULL GROUP BY a.user_id;

    UPDATE rep_users_auth a SET state=false,updstate=CURRENT_TIMESTAMP,key_socket=NULL,pwa_endpoint=NULL
      FROM removed r WHERE a.user_id=r.user_id AND a.key_socket IS NOT NULL;
  END IF;
  RETURN NULL;
END;
$body$;

CREATE OR REPLACE TRIGGER queue_deleted_auth AFTER DELETE ON rep_users_auth
  REFERENCING OLD TABLE AS removed FOR EACH STATEMENT EXECUTE FUNCTION queue_deleted_sessions();
CREATE OR REPLACE TRIGGER queue_deleted_users AFTER DELETE ON rep_users
  REFERENCING OLD TABLE AS removed FOR EACH STATEMENT EXECUTE FUNCTION queue_deleted_sessions();
COMMIT;
