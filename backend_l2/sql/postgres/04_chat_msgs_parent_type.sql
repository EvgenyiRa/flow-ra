/*Миграция уже существующей БД (для новой БД всё создаётся в 02_createtable.sql):
  колонка chat_msgs.parent_type (ответ/пересылка) - используется chat.getMsgs, chat.setMsgTxt, chat.forwardMsgs,
  но в 02_createtable.sql её не было. Если колонка уже есть - ничего не меняется.
  Выполнить один раз под пользователем приложения (владельцем таблиц), повторный запуск безопасен:
    psql -v ON_ERROR_STOP=1 -U <PG_USER> -d <PG_DB> -f 04_chat_msgs_parent_type.sql
*/

ALTER TABLE chat_msgs ADD COLUMN IF NOT EXISTS parent_type numeric(1,0);
COMMENT ON COLUMN chat_msgs.parent_type IS 'Связь с parent_id: 1 - ответ на сообщение, 2 - пересланное (копия) сообщение';
