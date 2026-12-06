#!/bin/bash
set -e

PGPASSWORD=$POSTGRES_PASSWORD psql -v ON_ERROR_STOP=1 <<-EOSQL
    CREATE DATABASE $PG_DB;
    CREATE USER $PG_USER WITH PASSWORD '$PG_PWD';    
    GRANT CONNECT ON DATABASE $PG_DB TO $PG_USER;
    \c $PG_DB;
    GRANT ALL PRIVILEGES ON ALL TABLES IN SCHEMA public TO $PG_USER;
    GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO $PG_USER; 
    ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL PRIVILEGES ON TABLES TO $PG_USER;
    ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE ON SEQUENCES TO $PG_USER;
    GRANT USAGE ON SCHEMA public TO $PG_USER;
    GRANT CREATE ON SCHEMA public TO $PG_USER;
EOSQL
echo "success create db $PG_DB and add user $PG_USER and add rights"

# Выполнение дополнительного SQL скрипта под созданным пользователем
PGPASSWORD=$PG_PWD psql -v ON_ERROR_STOP=1 -U $PG_USER -d $PG_DB -f /tmp/02_createtable.sql
echo "success apply 02_createtable.sql"

#ограничиваем подключения внешним подключением от хостового ПК и контейнером backend_l2
cp /tmp/pg_hba.conf /var/lib/postgresql/data/pg_hba.conf
echo "success add pg_hba.conf"
#подставляем свой конфиг
cp /tmp/postgresql.conf /var/lib/postgresql/data/postgresql.conf
echo "success add postgresql.conf"
echo "reload pg..."
pg_ctl reload 