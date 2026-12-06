/*Миграция уже существующей БД (для новой БД всё создаётся в 02_createtable.sql):
  индекс chat_msgs (chat_groups_id, id) - выгрузка переписки группы/канала порциями по id
  (forms.admin.users.exportMsgs: WHERE chat_groups_id=... AND id>... ORDER BY id LIMIT ...) без сортировки всей группы на каждой порции.
  CONCURRENTLY - без блокировки записи в chat_msgs на время построения (нельзя внутри транзакции: запускать без -1/--single-transaction).
  Если построение было прервано, остаётся недействительный индекс (IF NOT EXISTS его пропустит): DROP INDEX i_chat_msgs_gid_id; и запустить снова.
  Выполнить один раз под пользователем приложения (владельцем таблиц), повторный запуск безопасен:
    psql -v ON_ERROR_STOP=1 -U <PG_USER> -d <PG_DB> -f 06_chat_msgs_gid_id_idx.sql
*/

CREATE INDEX CONCURRENTLY IF NOT EXISTS i_chat_msgs_gid_id ON chat_msgs USING btree (chat_groups_id, id);
