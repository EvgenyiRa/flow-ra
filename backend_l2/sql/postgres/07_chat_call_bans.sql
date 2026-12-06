/*Миграция уже существующей БД (для новой БД всё создаётся в 02_createtable.sql):
  запреты аудио/видео чата, которые выдаёт администратор (форма администрирования, "Отключить аудио/видео чат").
  Выполнить один раз под пользователем приложения (владельцем таблиц), повторный запуск безопасен:
    psql -v ON_ERROR_STOP=1 -U <PG_USER> -d <PG_DB> -f 07_chat_call_bans.sql
*/

CREATE TABLE IF NOT EXISTS chat_call_bans
(
	target_type numeric(1,0) NOT NULL,
	target_id numeric(17,0) NULL,
	creator_id numeric(17,0) NOT NULL,
	insdate timestamp with time zone NOT NULL DEFAULT CURRENT_TIMESTAMP,
	CONSTRAINT chat_call_bans_uk UNIQUE NULLS NOT DISTINCT (target_type, target_id),
	CONSTRAINT chat_call_bans_type_chk CHECK (target_type IN (1,2,3))
);
COMMENT ON TABLE chat_call_bans IS 'Запреты аудио/видео чата, выданные администратором (снимаются все сразу кнопкой "Включить аудио/видео чат")';
COMMENT ON COLUMN chat_call_bans.target_type IS '1 - пользователь (звонки с его участием), 2 - группа, 3 - канал (звонки в нём)';
COMMENT ON COLUMN chat_call_bans.target_id IS 'rep_users.user_id или chat_groups.id; NULL - все пользователи (аудио/видео чат отключён полностью), все группы или все каналы';
COMMENT ON COLUMN chat_call_bans.creator_id IS 'Администратор, выдавший запрет';
