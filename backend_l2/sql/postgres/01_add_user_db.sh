#!/bin/bash
set -e

PGPASSWORD="$POSTGRES_PASSWORD" psql -X -v ON_ERROR_STOP=1 -U postgres -d postgres <<'EOSQL'
    \getenv app_db PG_DB
    \getenv app_user PG_USER
    \getenv app_password PG_PWD
    CREATE DATABASE :"app_db";
    CREATE USER :"app_user" WITH PASSWORD :'app_password';
    GRANT CONNECT ON DATABASE :"app_db" TO :"app_user";
EOSQL
PGPASSWORD="$POSTGRES_PASSWORD" psql -X -v ON_ERROR_STOP=1 -U postgres -d "$PG_DB" <<'EOSQL'
    \getenv app_user PG_USER
    GRANT ALL PRIVILEGES ON ALL TABLES IN SCHEMA public TO :"app_user";
    GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO :"app_user";
    ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL PRIVILEGES ON TABLES TO :"app_user";
    ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE ON SEQUENCES TO :"app_user";
    GRANT USAGE, CREATE ON SCHEMA public TO :"app_user";
EOSQL
echo "success create db $PG_DB and add user $PG_USER and add rights"

# Выполнение дополнительного SQL скрипта под созданным пользователем
PGPASSWORD="$PG_PWD" psql -X -v ON_ERROR_STOP=1 -U "$PG_USER" -d "$PG_DB" -f /tmp/02_createtable.sql
echo "success apply 02_createtable.sql"

#ограничиваем подключения внешним подключением от хостового ПК и контейнером backend_l2
cp /tmp/pg_hba.conf /var/lib/postgresql/data/pg_hba.conf
echo "success add pg_hba.conf"
#подставляем свой конфиг
cp /tmp/postgresql.conf /var/lib/postgresql/data/postgresql.conf
if [[ "${PG_WORK_MEM_MB:-}" =~ ^[0-9]+$ ]] && ((PG_WORK_MEM_MB >= 1)); then
    awk -v val="work_mem = ${PG_WORK_MEM_MB}MB" '
        /^[[:space:]]*work_mem[[:space:]]*=/ { if (!done) { print val; done=1 } next }
        !done && /^[[:space:]]*#[[:space:]]*work_mem[[:space:]]*=/ { print val; done=1; next }
        { print }
        END { if (!done) print val }
    ' /tmp/postgresql.conf > /var/lib/postgresql/data/postgresql.conf
fi
echo "success add postgresql.conf"
echo "reload pg..."
pg_ctl reload
