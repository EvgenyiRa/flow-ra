/*Миграция уже существующей БД (для новой БД индексы создаются в 02_createtable.sql):
  частичные уникальные индексы активных пользователей (rep_users.status = 4) по lower(login) и lower(email) без учёта регистра.
  CONCURRENTLY - без блокировки записи в rep_users (запускать без -1/--single-transaction).
  Выполнить один раз под пользователем приложения (владельцем таблиц), после ошибки проверить состояние обоих индексов:
    psql -v ON_ERROR_STOP=1 -U <PG_USER> -d <PG_DB> -f 09_rep_users_active_uniq.sql
*/

DO $$
BEGIN
  IF EXISTS (SELECT FROM rep_users WHERE status=4 AND login IS NOT NULL GROUP BY lower(login) HAVING count(*)>1)
    OR EXISTS (SELECT FROM rep_users WHERE status=4 AND email<>'' GROUP BY lower(email) HAVING count(*)>1) THEN
    RAISE EXCEPTION 'Обнаружены дубли активных логинов или email. Устраните их перед созданием индексов.';
  END IF;
END $$;

CREATE UNIQUE INDEX CONCURRENTLY IF NOT EXISTS ui_rep_users_active_login
  ON rep_users USING btree (lower(login::text))
  WHERE (status = 4);

CREATE UNIQUE INDEX CONCURRENTLY IF NOT EXISTS ui_rep_users_active_email
  ON rep_users USING btree (lower(email::text))
  WHERE ((status = 4) AND (email IS NOT NULL) AND (email <> ''));

DO $$
BEGIN
  -- IF NOT EXISTS сверяет только имя. Сравниваем выражение и предикат с эталонами,
  -- построенными тем же сервером на пустой таблице с теми же типами колонок.
  CREATE TEMP TABLE expected_rep_users (LIKE rep_users) ON COMMIT DROP;
  CREATE UNIQUE INDEX expected_login ON expected_rep_users (lower(login::text)) WHERE status=4;
  CREATE UNIQUE INDEX expected_email ON expected_rep_users (lower(email::text))
    WHERE status=4 AND email IS NOT NULL AND email<>'';
  IF (SELECT count(*) FROM (VALUES
        (to_regclass('ui_rep_users_active_login'), 'pg_temp.expected_login'::regclass),
        (to_regclass('ui_rep_users_active_email'), 'pg_temp.expected_email'::regclass)
      ) pair(actual,expected)
      JOIN pg_index a ON a.indexrelid=pair.actual
      JOIN pg_index e ON e.indexrelid=pair.expected
      WHERE a.indrelid='rep_users'::regclass AND a.indisvalid AND a.indisunique AND a.indisready
        AND a.indnkeyatts=1 AND a.indclass=e.indclass AND a.indcollation=e.indcollation
        AND pg_get_indexdef(a.indexrelid,1,false)=pg_get_indexdef(e.indexrelid,1,false)
        AND pg_get_expr(a.indpred,a.indrelid)=pg_get_expr(e.indpred,e.indrelid))<>2 THEN
    RAISE EXCEPTION 'Проверьте определения и состояние индексов ui_rep_users_active_login / ui_rep_users_active_email';
  END IF;
END $$;
