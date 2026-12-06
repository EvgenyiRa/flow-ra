/*Миграция уже существующей БД (для новой БД всё создаётся в 02_createtable.sql):
  ключ личной комнаты аудио/видео звонков у пользователей и постоянные блокировки входа в комнату.
  Выполнить один раз под пользователем приложения (владельцем таблиц), повторный запуск безопасен:
    psql -v ON_ERROR_STOP=1 -U <PG_USER> -d <PG_DB> -f 03_room_key.sql
*/

--16 случайных байт (uuid v4, 122 бита случайности) в base64url без "=" - 22 символа
CREATE OR REPLACE FUNCTION gen_room_key() RETURNS varchar(22)
	LANGUAGE sql VOLATILE
	AS $f$ SELECT rtrim(translate(encode(uuid_send(gen_random_uuid()), 'base64'), '+/', '-_'), '=')::varchar(22) $f$;

ALTER TABLE rep_users ADD COLUMN IF NOT EXISTS room_key varchar(22);
--ключи существующим пользователям (функция вызывается для каждой строки - ключи разные)
UPDATE rep_users SET room_key=gen_room_key() WHERE room_key IS NULL;
ALTER TABLE rep_users ALTER COLUMN room_key SET DEFAULT gen_room_key();
ALTER TABLE rep_users ALTER COLUMN room_key SET NOT NULL;
DO $$
BEGIN
	IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='rep_users_room_key_unique') THEN
		ALTER TABLE rep_users ADD CONSTRAINT rep_users_room_key_unique UNIQUE (room_key);
	END IF;
END $$;
COMMENT ON COLUMN rep_users.room_key IS 'Ключ (идентификатор) личной комнаты аудио/видео звонков пользователя, заполняется автоматически';

CREATE TABLE IF NOT EXISTS chat_room_bans
(
	owner_id numeric(17,0) NOT NULL,
	user_id numeric(17,0) NOT NULL,
	creator_id numeric(17,0) NOT NULL,
	insdate timestamp with time zone NOT NULL DEFAULT CURRENT_TIMESTAMP,
	CONSTRAINT chat_room_bans_pkey PRIMARY KEY (owner_id, user_id)
);
COMMENT ON TABLE chat_room_bans IS 'Постоянные блокировки входа в личную комнату звонков: owner_id - владелец комнаты, user_id - заблокированный, creator_id - кто заблокировал (организатор звонка)';
