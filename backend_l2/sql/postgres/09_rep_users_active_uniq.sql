/*Миграция уже существующей БД (для новой БД индексы создаются в 02_createtable.sql):
  частичные уникальные индексы активных пользователей (rep_users.status = 4) по lower(login) и lower(email) без учёта регистра.
  CONCURRENTLY - без блокировки записи в rep_users (запускать без -1/--single-transaction).
  Выполнить один раз под пользователем приложения (владельцем таблиц), повторный запуск безопасен:
    psql -v ON_ERROR_STOP=1 -U <PG_USER> -d <PG_DB> -f 09_rep_users_active_uniq.sql
*/

CREATE UNIQUE INDEX CONCURRENTLY IF NOT EXISTS ui_rep_users_active_login
  ON rep_users USING btree (lower(login::text))
  WHERE (status = 4);

CREATE UNIQUE INDEX CONCURRENTLY IF NOT EXISTS ui_rep_users_active_email
  ON rep_users USING btree (lower(email::text))
  WHERE ((status = 4) AND (email IS NOT NULL) AND (email <> ''));
