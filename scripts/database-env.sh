#!/usr/bin/env bash
# Возвращает JSON с переменными только для указанного получателя.
set -euo pipefail
target=$1
config=$2
legacy=${3:-$(dirname -- "$config")/env.list}
case "$target" in
    postgres|client) section=postgres ;;
    redis) section=redis ;;
    *) exit 2 ;;
esac

if jq -e --arg section "$section" 'has($section)' "$config" >/dev/null; then
    legacy=/dev/null
elif [[ ! -f "$legacy" ]]; then
    if [[ "$target" != client ]]; then
        echo "Заполните блок $section в $config (прежний файл $legacy отсутствует)." >&2
        exit 1
    fi
    legacy=/dev/null
fi

jq -ce --arg target "$target" --rawfile legacy "$legacy" '
  def legacy_env:
    reduce ($legacy | split("\n")[] | rtrimstr("\r") | select(test("^\\s*(#|$)") | not)) as $line
      ({}; if ($line | test("^[A-Za-z_][A-Za-z0-9_]*="))
           then ($line | index("=")) as $i | .[$line[:$i]] = $line[$i+1:]
           else error("Некорректная строка в env.list, ожидается KEY=VALUE") end);
  def setting($field):
    .[$field] | if type == "string" and length > 0 and
      (explode | all(. != 0 and . != 10 and . != 13))
    then . else error("Заполните " + $field + " однострочным значением") end;
  def opt_int($field; $def; $min; $max):
    (.[$field] // $def)
    | if type == "number" and . >= $min and . <= $max and . == floor
      then (. | tostring)
      else error("postgres." + $field + " должен быть целым числом от " + ($min | tostring) + " до " + ($max | tostring)) end;
  if $target == "redis" then
    (if has("redis") then .redis else {password: legacy_env.REDIS_PASSWORD} end)
    | {REDIS_PASSWORD: setting("password")}
  else
    has("postgres") as $modern
    | (if $modern then .postgres
       else legacy_env + (if $target == "client" then
              (first(.projects[]? | .backend_l2.env? // empty) // {}) | with_entries(select(.value != null and .value != ""))
            else {} end)
       | {
           adminPassword:.POSTGRES_PASSWORD,
           appUser:.PG_USER,
           appPassword:.PG_PWD,
           database:.PG_DB,
           poolMax:.PG_POOL_MAX,
           poolIdleTimeoutMs:.PG_POOL_IDLE_TIMEOUT_MS,
           workMemMb:.PG_WORK_MEM_MB
         }
       end) as $pg
    | $pg
    | (if $target == "client" and ($modern | not) then
         {
           PG_USER:.appUser,
           PG_PWD:.appPassword,
           PG_DB:.database,
           PG_POOL_MAX:(if .poolMax != null then (.poolMax | tostring) else null end),
           PG_POOL_IDLE_TIMEOUT_MS:(if .poolIdleTimeoutMs != null then (.poolIdleTimeoutMs | tostring) else null end)
         } | with_entries(select(.value != null))
       elif $target == "client" then
         {
           PG_USER:setting("appUser"),
           PG_PWD:setting("appPassword"),
           PG_DB:setting("database"),
           PG_POOL_MAX:opt_int("poolMax"; 40; 1; 500),
           PG_POOL_IDLE_TIMEOUT_MS:opt_int("poolIdleTimeoutMs"; 300000; 0; 86400000)
         }
       else
         {
           PG_USER:setting("appUser"),
           PG_PWD:setting("appPassword"),
           PG_DB:setting("database"),
           POSTGRES_PASSWORD:setting("adminPassword"),
           PG_WORK_MEM_MB:(if $modern then opt_int("workMemMb"; 32; 1; 65536) else ((.workMemMb // 32) | tostring) end)
         }
       end)
    | if ($modern or $target == "postgres") and
        ((.PG_USER | test("^[A-Za-z_][A-Za-z0-9_]{0,62}$") | not) or (.PG_USER | test("^(postgres$|pg_)")) or
         (.PG_DB | test("^[A-Za-z_][A-Za-z0-9_]{0,62}$") | not) or (.PG_DB | IN("postgres","template0","template1")))
      then error("Задайте отдельные имена postgres.appUser и postgres.database: до 63 латинских букв, цифр или подчёркиваний, первая не цифра")
      else . end
  end
' "$config"
