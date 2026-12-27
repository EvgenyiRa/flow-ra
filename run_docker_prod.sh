#!/usr/bin/env bash
set -Eeuo pipefail
umask 077

log() {
  printf '\n==> %s\n' "$*"
}

die() {
  printf 'Ошибка: %s\n' "$*" >&2
  exit 1
}

(($#==0)) || die 'Укажите проект в restartOneProject файла configs.json. Скрипт запускается без аргументов.'
((EUID!=0)) || die 'Не запускайте сценарий от root: нужен пользователь HestiaCP с доступом к Docker'

CURRENT_USER=$(id -un)
CURRENT_UID=$(id -u)
CURRENT_GID=$(id -g)
SCRIPT_DIR=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)
PROJECT_ROOT=$(realpath -m -- "${PROJECT_ROOT:-$SCRIPT_DIR}")
CONFIG_FILE=$(realpath -m -- "${CONFIG_FILE:-$PROJECT_ROOT/configs.json}")
RUNTIME_DIR=$(mktemp -d /tmp/flow-ra-prod.XXXXXX)
FRONTEND_CID=''
FRONTEND_WORK=''
FRONTEND_BACKUP=''
DOCROOT=''

sync_frontend() {
  # Сначала передаём новые файлы, затем заменяем старые и удаляем устаревшие.
  rsync -rltpc --delay-updates --delete-delay --exclude='/.well-known' -- "$1/" "$2/"
}

cleanup() {
  local rc=$?
  if [[ -n "$FRONTEND_CID" ]] && command -v docker >/dev/null 2>&1; then
    docker rm -f "$FRONTEND_CID" >/dev/null 2>&1 || true
  fi
  if [[ -n "$FRONTEND_BACKUP" ]]; then
    if sync_frontend "$FRONTEND_BACKUP" "$DOCROOT"; then
      printf 'Прежняя версия frontend восстановлена.\n' >&2
    else
      printf 'Не удалось восстановить frontend. Резервная копия сохранена в %s\n' "$FRONTEND_BACKUP" >&2
      FRONTEND_WORK=''
    fi
  fi
  if [[ -n "$FRONTEND_WORK" ]]; then
    rm -rf -- "$FRONTEND_WORK"
  fi
  rm -rf -- "$RUNTIME_DIR"
  if ((rc!=0)); then
    printf 'Развёртывание завершилось с ошибкой (код %d). Временный каталог %s удалён.\n' "$rc" "$RUNTIME_DIR" >&2
  fi
}
trap cleanup EXIT

for cmd in jq docker git realpath stat; do
  command -v "$cmd" >/dev/null 2>&1 || die "Не найдена команда: $cmd"
done
docker info >/dev/null 2>&1 || die 'Docker недоступен для текущего пользователя'
[[ -f "$CONFIG_FILE" && -r "$CONFIG_FILE" ]] || die "Нет читаемого файла $CONFIG_FILE"
[[ "$(stat -c %u "$CONFIG_FILE")" == "$CURRENT_UID" ]] || die "Файл $CONFIG_FILE должен принадлежать $CURRENT_USER"
chmod 600 "$CONFIG_FILE"
jq -e . "$CONFIG_FILE" >/dev/null 2>&1 || die "Некорректный JSON: $CONFIG_FILE"

# Как в dev, 0 означает полный запуск. Опечатка не должна перезапустить все сервисы.
RESTART_ONE_PROJECT=$(jq -er '
  if has("restartOneProject") then .restartOneProject else 0 end
  | select(. == 0 or . == "0" or . == "frontend" or . == "backend_l1" or . == "backend_l2" or . == "files")
' "$CONFIG_FILE") || die 'restartOneProject должен быть 0, "frontend", "backend_l1", "backend_l2" или "files"'

selected() {
  [[ "$RESTART_ONE_PROJECT" == 0 || "$RESTART_ONE_PROJECT" == "$1" ]]
}

BRANCH=$(jq -r '.branch // empty' "$CONFIG_FILE")
[[ -n "$BRANCH" ]] || die 'В configs.json не задана branch'
[[ "$(git -C "$PROJECT_ROOT" rev-parse --is-inside-work-tree 2>/dev/null)" == 'true' ]] || die "Не найден git-репозиторий: $PROJECT_ROOT"
[[ "$(git -C "$PROJECT_ROOT" symbolic-ref --quiet --short HEAD 2>/dev/null)" == "$BRANCH" ]] || die "Текущая ветка должна быть $BRANCH; переключите её до запуска"
[[ -z "$(git -C "$PROJECT_ROOT" status --porcelain)" ]] || die 'В репозитории есть изменённые или неотслеживаемые файлы; production-сборка из них запрещена'

NODE_IMAGE=$(jq -r '.nodeImage // "node:26-trixie"' "$CONFIG_FILE")
[[ "$NODE_IMAGE" =~ ^[A-Za-z0-9][A-Za-z0-9./:@_-]+$ ]] || die 'Некорректный nodeImage'

project_config() {
  jq -c --arg project "$1" 'first(.projects[] | .[$project] // empty) // {}' "$CONFIG_FILE"
}

NODE_PROJECTS=(backend_l1 backend_l2 files frontend)
if [[ "$RESTART_ONE_PROJECT" != 0 ]]; then
  NODE_PROJECTS=("$RESTART_ONE_PROJECT")
  log "Обновление только $RESTART_ONE_PROJECT"
fi
for project in "${NODE_PROJECTS[@]}"; do
  jq -e --arg project "$project" 'any(.projects[]; .[$project].run == 1)' "$CONFIG_FILE" >/dev/null \
    || die "Для production $project.run должен быть равен 1"
done

RESOURCES_FILTER="$SCRIPT_DIR/scripts/docker-service-resources.jq"
NETWORK='nw-flow-ra-prod'
NETWORK_PREFIX='172.20.0.'
GATEWAY_IP="${NETWORK_PREFIX}1"
REDIS_IP="${NETWORK_PREFIX}2"
L1_IP="${NETWORK_PREFIX}10"
L2_IP="${NETWORK_PREFIX}20"
FILES_IP="${NETWORK_PREFIX}30"
PG_IP="${NETWORK_PREFIX}40"
REDIS_NAME='flow-ra_prod-redis'
PG_NAME='flow-ra_prod-pg'
REDIS_VOLUME='flow-ra-prod-redis-data'
PG_VOLUME='flow-ra-prod-pg-data'

get_port() {
  local json=$1
  local name=$2
  local def=$3
  local value
  value=$(jq -r --arg name "$name" --arg def "$def" '.env[$name] // $def' <<< "$json")
  [[ "$value" =~ ^[0-9]+$ && "$value" -ge 1024 && "$value" -le 65535 ]] || die "Некорректный порт $name: $value"
  printf '%s' "$value"
}

write_env() {
  local project=$1
  local config=$2
  local overrides=$3
  local output=$4
  local strip_pg=${5:-0}
  jq -e '.env // {} | type=="object" and all(to_entries[];
    (.key | test("^[A-Za-z_][A-Za-z0-9_]*$")) and
    ((.value | type) as $type | ["string","number","boolean"] | index($type) != null) and
    ((.value | tostring | test("[\\r\\n]")) | not))' <<< "$config" >/dev/null \
    || die "Некорректные ключи или значения env у $project"
  jq -c '(.env // {}) | del(.REDIS_PASSWORD,.POSTGRES_PASSWORD)' <<< "$config" > "$RUNTIME_DIR/$project.base.json"
  if ((strip_pg==1)); then
    jq -c 'del(.PG_USER,.PG_PWD,.PG_DB,.PG_PORT,.PG_POOL_MAX,.PG_POOL_IDLE_TIMEOUT_MS)' "$RUNTIME_DIR/$project.base.json" > "$RUNTIME_DIR/$project.base.tmp"
    mv -- "$RUNTIME_DIR/$project.base.tmp" "$RUNTIME_DIR/$project.base.json"
  fi
  jq -c -s '.[0] * .[1]' "$RUNTIME_DIR/$project.base.json" "$overrides" \
    | jq -r 'to_entries[] | .key + "=" + (.value | tostring)' > "$output"
  if ((strip_pg==1)); then
    printf 'PG_USER=%s\nPG_PWD=%s\nPG_DB=%s\nPG_PORT=5432\nPG_POOL_MAX=%s\nPG_POOL_IDLE_TIMEOUT_MS=%s\n' \
      "$PG_USER" "$PG_PWD" "$PG_DB" "$PG_POOL_MAX" "$PG_POOL_IDLE_TIMEOUT_MS" >> "$output"
  fi
  chmod 600 "$output"
}

if selected frontend; then
  for cmd in find rsync; do
    command -v "$cmd" >/dev/null 2>&1 || die "Не найдена команда: $cmd"
  done
  FRONTEND_CONFIG=$(project_config frontend)
  DOCROOT=$(realpath -e -- "${FRONTEND_DOCROOT:-$(jq -r '.docroot // empty' <<< "$FRONTEND_CONFIG")}" 2>/dev/null) \
    || die 'Укажите существующий frontend.docroot: /home/<user>/web/<domain>/public_html'
  case "$DOCROOT" in
    "/home/$CURRENT_USER/web/"*'/public_html') ;;
    *) die "frontend.docroot должен находиться в /home/$CURRENT_USER/web/<domain>/public_html" ;;
  esac
  DOCROOT_DOMAIN=${DOCROOT#"/home/$CURRENT_USER/web/"}
  DOCROOT_DOMAIN=${DOCROOT_DOMAIN%'/public_html'}
  [[ -n "$DOCROOT_DOMAIN" && "$DOCROOT_DOMAIN" != */* ]] || die 'Некорректный frontend.docroot'
  [[ -d "$DOCROOT" ]] || die "frontend.docroot не является директорией: $DOCROOT"
  [[ "$(stat -c %u "$DOCROOT")" == "$CURRENT_UID" ]] || die "frontend.docroot должен принадлежать $CURRENT_USER"
  [[ -r "$DOCROOT" && -w "$DOCROOT" && -x "$DOCROOT" ]] || die "Нет доступа для чтения и записи в $DOCROOT"
fi

# Оба сервиса backend используют Redis и порты backend_l1.
if selected backend_l1 || selected backend_l2; then
  L1_CONFIG=$(project_config backend_l1)
  L1_PORT=$(get_port "$L1_CONFIG" SERVER_PORT 7777)
  EXPORT_PORT=$(get_port "$L1_CONFIG" SERVER_EXPORT_PORT 7779)
  PG_ENV_SOURCE=$(realpath -m -- "${PG_ENV_SOURCE:-$PROJECT_ROOT/env.list}")
  if ! jq -e --arg target "$RESTART_ONE_PROJECT" 'has("redis") and ($target == "backend_l1" or has("postgres"))' "$CONFIG_FILE" >/dev/null; then
    [[ -f "$PG_ENV_SOURCE" && -r "$PG_ENV_SOURCE" ]] || die "Заполните блоки postgres и redis в $CONFIG_FILE или укажите прежний $PG_ENV_SOURCE"
    [[ "$(stat -c %u "$PG_ENV_SOURCE")" == "$CURRENT_UID" ]] || die "Файл $PG_ENV_SOURCE должен принадлежать $CURRENT_USER"
    chmod 600 "$PG_ENV_SOURCE"
  fi
  REDIS_PASSWORD=$(bash "$SCRIPT_DIR/scripts/database-env.sh" redis "$CONFIG_FILE" "$PG_ENV_SOURCE" | jq -er '.REDIS_PASSWORD')
  [[ "$REDIS_PASSWORD" =~ ^[A-Za-z0-9_-]{32,128}$ && "$REDIS_PASSWORD" != 'redis_pwd' ]] \
    || die 'REDIS_PASSWORD: 32–128 символов A–Z, a–z, 0–9, _ или - (например, openssl rand -hex 32)'
fi

if selected backend_l1; then
  L1_RESOURCES=$(jq -c --arg project backend_l1 -f "$RESOURCES_FILTER" <<< "$L1_CONFIG")
  L1_CPUS=$(jq -r '.cpus' <<< "$L1_RESOURCES")
  ANNOUNCED_IP=$(jq -r '.env.ANNOUNCED_IP // empty' <<< "$L1_CONFIG")
  [[ -n "$ANNOUNCED_IP" && "$ANNOUNCED_IP" != '0.0.0.0' && "$ANNOUNCED_IP" != '192.168.1.10' ]] \
    || die 'Задайте публичный IP или домен сервера в backend_l1.env.ANNOUNCED_IP'
  VAPID_PUBLIC=$(jq -r '.env.VAPID_PUBLIC_KEY // empty' <<< "$L1_CONFIG")
  VAPID_PRIVATE=$(jq -r '.env.VAPID_PRIVATE_KEY // empty' <<< "$L1_CONFIG")
  [[ -n "$VAPID_PUBLIC" && "$VAPID_PUBLIC" != 'your_public_key' ]] || die 'Задайте VAPID_PUBLIC_KEY'
  [[ -n "$VAPID_PRIVATE" && "$VAPID_PRIVATE" != 'your_private_key' ]] || die 'Задайте VAPID_PRIVATE_KEY'
  FILES_PORT=$(get_port "$L1_CONFIG" SERVER_FILES_PORT 7778)
  [[ "$L1_PORT" != "$FILES_PORT" && "$L1_PORT" != "$EXPORT_PORT" && "$FILES_PORT" != "$EXPORT_PORT" ]] \
    || die 'Порты SERVER_PORT, SERVER_FILES_PORT и SERVER_EXPORT_PORT должны различаться'
  RTC_PORT=$(get_port "$L1_CONFIG" RTC_PORT 44444)
  RTC_WORKERS=$(jq -er --argjson resources "$L1_RESOURCES" '
    (.env.RTC_WORKERS // $resources.workers.RTC_WORKERS)
    | tostring | select(test("^[0-9]+$")) | tonumber | select(. >= 1 and . <= 64)
  ' <<< "$L1_CONFIG") || die 'RTC_WORKERS: нужно целое от 1 до 64'
  ((RTC_PORT+RTC_WORKERS-1<=65535)) || die 'Диапазон RTC-портов выходит за 65535'
  RTC_BIND_IP=$(jq -r '.rtcBindIp // "0.0.0.0"' <<< "$L1_CONFIG")
  [[ "$RTC_BIND_IP" =~ ^([0-9]{1,3}\.){3}[0-9]{1,3}$ ]] || die 'rtcBindIp должен быть IPv4-адресом'

  jq -n --arg announced "$ANNOUNCED_IP" --arg gateway "$GATEWAY_IP" --arg l1Port "$L1_PORT" \
    --arg filesPort "$FILES_PORT" --arg exportPort "$EXPORT_PORT" --arg rtcPort "$RTC_PORT" --argjson resources "$L1_RESOURCES" \
    '{APPLICATION_ENV:"prod",FILES_SERVER:"http://files:3778",REDISHOST:"flow-ra-prod-redis",REDISPORT:"6379",SERVER_IP:"0.0.0.0",
      CLIENT_IP:"172.20.0.",TRUSTED_PROXY_IPS:$gateway,ANNOUNCED_IP:$announced,SERVER_PORT:$l1Port,
      SERVER_FILES_PORT:$filesPort,SERVER_EXPORT_PORT:$exportPort,RTC_PORT:$rtcPort} + $resources.workers' \
    > "$RUNTIME_DIR/backend_l1.overrides.json"
  write_env backend_l1 "$L1_CONFIG" "$RUNTIME_DIR/backend_l1.overrides.json" "$RUNTIME_DIR/backend_l1.env"
  printf 'REDIS_PASSWORD=%s\n' "$REDIS_PASSWORD" >> "$RUNTIME_DIR/backend_l1.env"
fi

if selected backend_l2; then
  L2_CONFIG=$(project_config backend_l2)
  L2_RESOURCES=$(jq -c --arg project backend_l2 -f "$RESOURCES_FILTER" <<< "$L2_CONFIG")
  L2_CPUS=$(jq -r '.cpus' <<< "$L2_RESOURCES")
  EMAIL_HOST=$(jq -r '.env.EMAIL_HOST // empty' <<< "$L2_CONFIG")
  [[ -n "$EMAIL_HOST" ]] || die 'Задайте backend_l2.env.EMAIL_HOST для кодов входа'
  HOST_NAME=$(jq -r '.env.HOST_NAME // empty' <<< "$L2_CONFIG")
  [[ -n "$HOST_NAME" ]] || die 'Задайте backend_l2.env.HOST_NAME'

  client_pg_env=$(bash "$SCRIPT_DIR/scripts/database-env.sh" client "$CONFIG_FILE" "$PG_ENV_SOURCE")
  # Для старых env.list берём реквизиты той же базы, что и при полном запуске.
  if [[ "$RESTART_ONE_PROJECT" == 0 ]] || ! jq -e 'has("postgres")' "$CONFIG_FILE" >/dev/null; then
    postgres_env=$(bash "$SCRIPT_DIR/scripts/database-env.sh" postgres "$CONFIG_FILE" "$PG_ENV_SOURCE")
  else
    postgres_env="$client_pg_env"
  fi
  PG_USER=$(jq -r '.PG_USER' <<< "$postgres_env")
  PG_PWD=$(jq -r '.PG_PWD' <<< "$postgres_env")
  PG_DB=$(jq -r '.PG_DB' <<< "$postgres_env")
  PG_POOL_MAX=$(jq -r '.PG_POOL_MAX // "40"' <<< "$client_pg_env")
  PG_POOL_IDLE_TIMEOUT_MS=$(jq -r '.PG_POOL_IDLE_TIMEOUT_MS // "300000"' <<< "$client_pg_env")
  [[ "$PG_USER" =~ ^[A-Za-z_][A-Za-z0-9_]*$ ]] || die 'PG_USER: только латиница, цифры и подчёркивание'
  [[ "$PG_DB" =~ ^[A-Za-z_][A-Za-z0-9_]*$ ]] || die 'PG_DB: только латиница, цифры и подчёркивание'
  [[ "$PG_POOL_MAX" =~ ^[0-9]+$ && "$PG_POOL_MAX" -ge 1 && "$PG_POOL_MAX" -le 500 ]] || die 'postgres.poolMax: нужно целое от 1 до 500'
  [[ "$PG_POOL_IDLE_TIMEOUT_MS" =~ ^[0-9]+$ && "$PG_POOL_IDLE_TIMEOUT_MS" -le 86400000 ]] || die 'postgres.poolIdleTimeoutMs: нужно целое от 0 до 86400000'
  [[ ${#PG_PWD} -ge 12 && "$PG_PWD" != 'user_pwd' ]] || die 'PG_PWD: задайте новый пароль длиной не менее 12 символов'
  [[ "$PG_PWD" != *"'"* ]] || die "Для production укажите postgres.appPassword без одинарной кавычки"

  jq -n --arg l1Port "$L1_PORT" --arg exportPort "$EXPORT_PORT" --arg hostName "$HOST_NAME" --argjson resources "$L2_RESOURCES" \
    '{APPLICATION_ENV:"prod",FILES_SERVER:"http://files:3778",REDISHOST:"flow-ra-prod-redis",REDISPORT:"6379",L1_ADDRESS:"backend_l1",
      L1_ADDRESS_PORT:$l1Port,L1_EXPORT_PORT:$exportPort,PG_HOST:"flow-ra-prod-pg",HOST_NAME:$hostName} + $resources.workers' \
    > "$RUNTIME_DIR/backend_l2.overrides.json"
  write_env backend_l2 "$L2_CONFIG" "$RUNTIME_DIR/backend_l2.overrides.json" "$RUNTIME_DIR/backend_l2.env" 1
  printf 'REDIS_PASSWORD=%s\n' "$REDIS_PASSWORD" >> "$RUNTIME_DIR/backend_l2.env"
fi

if [[ "$RESTART_ONE_PROJECT" == 0 ]]; then
  REDIS_IMAGE=$(jq -r '.redisImage // "redis:7-alpine"' "$CONFIG_FILE")
  [[ "$REDIS_IMAGE" =~ ^[A-Za-z0-9][A-Za-z0-9./:@_-]+$ ]] || die 'Некорректный redisImage'
  PG_RESOURCES=$(jq -ce --arg project postgres -f "$RESOURCES_FILTER" "$CONFIG_FILE")
  PG_CPUS=$(jq -er '.cpus' <<< "$PG_RESOURCES")
  PG_MEMORY_MB=$(jq -er '.memoryMb' <<< "$PG_RESOURCES")
  PG_WORK_MEM_MB=$(jq -er '.workMemMb' <<< "$PG_RESOURCES")
  POSTGRES_PASSWORD=$(jq -r '.POSTGRES_PASSWORD' <<< "$postgres_env")
  [[ ${#POSTGRES_PASSWORD} -ge 12 && "$POSTGRES_PASSWORD" != 'postgres_pwd' ]] || die 'POSTGRES_PASSWORD: задайте новый пароль длиной не менее 12 символов'
  printf 'POSTGRES_PASSWORD=%s\nPG_PORT=5432\nPG_USER=%s\nPG_PWD=%s\nPG_DB=%s\nPG_WORK_MEM_MB=%s\n' \
    "$POSTGRES_PASSWORD" "$PG_USER" "$PG_PWD" "$PG_DB" "$PG_WORK_MEM_MB" > "$RUNTIME_DIR/postgres.env"
  printf 'REDIS_PASSWORD=%s\nREDISCLI_AUTH=%s\n' "$REDIS_PASSWORD" "$REDIS_PASSWORD" > "$RUNTIME_DIR/redis.env"
fi

if selected files; then
  FILES_CONFIG=$(project_config files)
  FILES_RESOURCES=$(jq -c --arg project files -f "$RESOURCES_FILTER" <<< "$FILES_CONFIG")
  FILES_CPUS=$(jq -r '.cpus' <<< "$FILES_RESOURCES")
  FILES_PATH=$(realpath -m -- "$(jq -r '.pathFilesMount // empty' <<< "$FILES_CONFIG")")
  case "$FILES_PATH" in
    ''|/|/home|/etc|/var|/usr|/opt|/root) die 'Задайте отдельный files.pathFilesMount для пользовательских файлов' ;;
  esac
  [[ "$FILES_PATH" != *$'\n'* && "$FILES_PATH" != *,* ]] || die 'files.pathFilesMount не должен содержать перевод строки или запятую'
  mkdir -p -- "$FILES_PATH"
  FILES_PATH=$(realpath -e -- "$FILES_PATH")
  [[ "$(stat -c %u "$FILES_PATH")" == "$CURRENT_UID" ]] || die "Каталог $FILES_PATH должен принадлежать $CURRENT_USER"
  [[ -w "$FILES_PATH" ]] || die "Нет записи в каталог $FILES_PATH"
  jq -n --argjson resources "$FILES_RESOURCES" \
    '{HTTP_BIND_IP:"0.0.0.0",PATH_FILES_SERVER:"/data/files"} + $resources.workers' > "$RUNTIME_DIR/files.overrides.json"
  write_env files "$FILES_CONFIG" "$RUNTIME_DIR/files.overrides.json" "$RUNTIME_DIR/files.env"
fi

# Кэш BuildKit сохраняет уже скачанные пакеты между попытками и сборками.
for project in "${NODE_PROJECTS[@]}"; do
  npm_deps=--omit=dev
  if [[ "$project" == frontend ]]; then npm_deps=--include=dev; fi
  {
    printf 'ARG NODE_IMAGE=%s\n' "$NODE_IMAGE"
    cat <<'EOF'
FROM ${NODE_IMAGE} AS build
ENV NODE_ENV=production
WORKDIR /app
EOF
    if [[ "$project" == backend_l1 ]]; then
      cat <<'EOF'
ENV PIP_BREAK_SYSTEM_PACKAGES=1
RUN apt-get update && apt-get install -y --no-install-recommends python3-pip \
    && rm -rf /var/lib/apt/lists/*
EOF
    fi
    cat <<EOF
COPY package.json package-lock.json ./
RUN --mount=type=cache,id=flow-ra-prod-npm,target=/root/.npm <<'NPM_CI'
set -eu
set -- $npm_deps --legacy-peer-deps --prefer-offline --maxsockets=5 --color=false
EOF
    cat <<'EOF'
# При обрыве во время загрузки архива npm может завершить ci даже с fetch-retries.
log=$(mktemp)
trap 'rm -f "$log"' EXIT
for delay in 5 15 0; do
  rc=0
  npm ci "$@" --fetch-retries=3 --fetch-retry-factor=2 --fetch-retry-mintimeout=2000 2>"$log" || rc=$?
  cat "$log" >&2
  if [ "$rc" -eq 0 ]; then break; fi
  if [ "$delay" -eq 0 ] || ! grep -Eq '^npm (error|ERR!) code (ECONNRESET|ETIMEDOUT|ESOCKETTIMEDOUT|ECONNREFUSED|EAI_AGAIN|EPIPE|E50[0234])$' "$log"; then
    exit "$rc"
  fi
  echo "Сетевая ошибка npm. Повтор npm ci через $delay с." >&2
  sleep "$delay"
done
NPM_CI
EOF
  } > "$RUNTIME_DIR/Dockerfile.$project"
  case "$project" in
    backend_l1)
      cat <<'EOF'
FROM ${NODE_IMAGE}
ENV NODE_ENV=production
WORKDIR /app
COPY package.json package-lock.json ./
COPY --from=build /app/node_modules ./node_modules
COPY index.js ./
COPY configs/configs.js ./configs/configs.js
COPY controllers ./controllers
COPY libsOverride ./libsOverride
COPY services ./services
RUN node -e "require('./services/patchModules.js').applyPatches()"
CMD ["node", "index.js"]
EOF
      ;;
    backend_l2)
      cat <<'EOF'
COPY index.js ./
COPY api ./api
COPY configs/configs.js ./configs/configs.js
COPY db_apis ./db_apis
COPY forApi ./forApi
COPY services ./services
CMD ["node", "index.js"]
EOF
      ;;
    files)
      cat <<'EOF'
COPY index.js ./
COPY config ./config
COPY controllers ./controllers
COPY services ./services
CMD ["node", "index.js"]
EOF
      ;;
    frontend)
      cat <<'EOF'
COPY index.html vite.config.js ./
COPY public ./public
COPY src ./src
ARG VITE_PERSONAL_USE_NOTICE=1
ARG FLOW_RA_PUBLIC_CONTACTS
RUN npm run build
FROM scratch
COPY --from=build /app/dist /dist
CMD ["/dist"]
EOF
      ;;
  esac >> "$RUNTIME_DIR/Dockerfile.$project"
done

build_node_image() {
  local project=$1
  local image=$2
  local dockerfile=$3
  shift 3
  local node_image
  node_image=$(jq -r --arg def "$NODE_IMAGE" '.nodeImage // $def' <<< "$(project_config "$project")")
  [[ "$node_image" =~ ^[A-Za-z0-9][A-Za-z0-9./:@_-]+$ ]] || die "Некорректный nodeImage у $project"
  log "Сборка $image"
  docker build --pull --build-arg NODE_IMAGE="$node_image" "$@" -f "$dockerfile" -t "$image" "$PROJECT_ROOT/$project"
}

if selected backend_l1; then
  build_node_image backend_l1 flow-ra-prod-backend-l1:latest "$RUNTIME_DIR/Dockerfile.backend_l1"
fi
if selected backend_l2; then
  build_node_image backend_l2 flow-ra-prod-backend-l2:latest "$RUNTIME_DIR/Dockerfile.backend_l2"
fi
if selected files; then
  build_node_image files flow-ra-prod-files:latest "$RUNTIME_DIR/Dockerfile.files"
fi
if selected frontend; then
  build_node_image frontend flow-ra-prod-frontend:latest "$RUNTIME_DIR/Dockerfile.frontend" \
    --build-arg "VITE_PERSONAL_USE_NOTICE=$(jq -r '.env.VITE_PERSONAL_USE_NOTICE // 1' <<< "$FRONTEND_CONFIG")" \
    --build-arg "FLOW_RA_PUBLIC_CONTACTS=$(jq -c '{contactTelegram,contactVk,contactEmail}' "$CONFIG_FILE")"
fi
if [[ "$RESTART_ONE_PROJECT" == 0 ]]; then
  log 'Сборка образа PostgreSQL'
  docker build --pull -t flow-ra-prod-postgres:latest "$PROJECT_ROOT/backend_l2/sql/postgres"
  docker pull "$REDIS_IMAGE"
fi

ensure_network() {
  if docker network inspect "$NETWORK" >/dev/null 2>&1; then
    [[ "$(docker network inspect -f '{{index .Labels "flow-ra.environment"}}' "$NETWORK")" == 'production' ]] \
      || die "Сеть $NETWORK уже существует и не принадлежит production-развёртыванию"
    return
  fi
  [[ "$RESTART_ONE_PROJECT" == 0 ]] || die "Для обновления $RESTART_ONE_PROJECT нужна существующая сеть $NETWORK. Выполните полный запуск с restartOneProject=0."
  docker network create --driver bridge --subnet="${NETWORK_PREFIX}0/24" --gateway="$GATEWAY_IP" \
    --opt com.docker.network.bridge.name=br-flow-ra-prod --label flow-ra.environment=production "$NETWORK" >/dev/null
}

ensure_volume() {
  local name=$1
  if docker volume inspect "$name" >/dev/null 2>&1; then
    [[ "$(docker volume inspect -f '{{index .Labels "flow-ra.environment"}}' "$name")" == 'production' ]] \
      || die "Volume $name уже существует и не принадлежит production-развёртыванию"
  else
    docker volume create --label flow-ra.environment=production "$name" >/dev/null
  fi
}

container_exists() {
  [[ -n "$(docker ps -aq --filter "name=^/$1$")" ]]
}

remove_previous_prod_container() {
  local name=$1
  local timeout=$2
  local legacy_name=${name/#flow-ra_/flow-ra-}
  if container_exists "$legacy_name"; then
    if container_exists "$name"; then
      die "Найдены оба контейнера $legacy_name и $name. Проверьте развёртывание"
    fi
    name=$legacy_name
  fi
  container_exists "$name" || return 0
  [[ "$(docker container inspect -f '{{index .Config.Labels "flow-ra.environment"}}' "$name")" == 'production' ]] \
    || die "Имя $name занято чужим контейнером"
  docker stop --time "$timeout" "$name" >/dev/null
  docker rm "$name" >/dev/null
}

wait_healthy() {
  local name=$1
  local deadline=$((SECONDS+120))
  local status
  while ((SECONDS<deadline)); do
    status=$(docker inspect -f '{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}' "$name")
    case "$status" in
      healthy|running) return 0 ;;
      unhealthy|dead|exited|removing) die "Контейнер $name: состояние $status" ;;
    esac
    sleep 2
  done
  die "Контейнер $name не стал готов за 120 секунд"
}

ensure_redis() {
  remove_previous_prod_container "$REDIS_NAME" 30
  docker run --name "$REDIS_NAME" --network "$NETWORK" --network-alias flow-ra-prod-redis --ip "$REDIS_IP" \
    --label flow-ra.environment=production --restart unless-stopped -m 1g --cpus 2 \
    --user redis --cap-drop ALL --security-opt no-new-privileges:true \
    --read-only --tmpfs /tmp:rw,noexec,nosuid,nodev,size=32m,mode=1777 \
    --mount "type=volume,source=$REDIS_VOLUME,target=/data" \
    --env-file "$RUNTIME_DIR/redis.env" \
    --health-cmd='redis-cli ping' --health-interval=5s --health-timeout=3s --health-retries=12 \
    --entrypoint sh -d "$REDIS_IMAGE" -c 'umask 077; printf "requirepass %s\nappendonly yes\n" "$REDIS_PASSWORD" > /tmp/redis.conf; exec redis-server /tmp/redis.conf' >/dev/null
  wait_healthy "$REDIS_NAME"
}

ensure_postgres() {
  local pg_dir="$PROJECT_ROOT/backend_l2/sql/postgres"
  remove_previous_prod_container "$PG_NAME" 60
  docker run --name "$PG_NAME" --network "$NETWORK" --network-alias flow-ra-prod-pg --ip "$PG_IP" \
    --label flow-ra.environment=production --restart unless-stopped -m "${PG_MEMORY_MB}m" --cpus "$PG_CPUS" \
    --mount "type=volume,source=$PG_VOLUME,target=/var/lib/postgresql/data" \
    --mount "type=bind,source=$pg_dir/01_add_user_db.sh,target=/docker-entrypoint-initdb.d/01_add_user_db.sh,readonly" \
    --mount "type=bind,source=$pg_dir/02_createtable.sql,target=/tmp/02_createtable.sql,readonly" \
    --mount "type=bind,source=$pg_dir/postgresql.conf,target=/tmp/postgresql.conf,readonly" \
    --mount "type=bind,source=$pg_dir/pg_hba.prod.conf,target=/tmp/pg_hba.conf,readonly" \
    --env-file "$RUNTIME_DIR/postgres.env" \
    --health-cmd='pg_isready -U "$PG_USER" -d "$PG_DB"' --health-interval=5s --health-timeout=3s --health-retries=24 \
    -d flow-ra-prod-postgres:latest -c "work_mem=${PG_WORK_MEM_MB}MB" >/dev/null
  wait_healthy "$PG_NAME"
}

replace_app() {
  local project=$1
  local name=$2
  local image=$3
  local env_file=$4
  local ip=$5
  local memory=$6
  local cpus=$7
  shift 7
  remove_previous_prod_container "$name" 30
  docker run --name "$name" --network "$NETWORK" --ip "$ip" --network-alias "$project" --network-alias "${name/#flow-ra_/flow-ra-}" \
    --label flow-ra.environment=production --restart unless-stopped --init \
    --user "$CURRENT_UID:$CURRENT_GID" --cap-drop ALL --security-opt no-new-privileges:true \
    --read-only --tmpfs /tmp:rw,noexec,nosuid,nodev,size=128m,mode=1777 \
    --env-file "$env_file" --env NODE_ENV=production --env NODE_OPTIONS= --env HOME=/tmp \
    --pids-limit 512 -m "$memory" --cpus "$cpus" "$@" -d "$image" >/dev/null
}

if [[ "$RESTART_ONE_PROJECT" != frontend ]]; then
  ensure_network
fi
if [[ "$RESTART_ONE_PROJECT" == 0 ]]; then
  ensure_volume "$REDIS_VOLUME"
  ensure_volume "$PG_VOLUME"
  ensure_redis
  ensure_postgres
fi

if selected backend_l1; then
  RTC_RANGE="$RTC_PORT"
  if ((RTC_WORKERS>1)); then
    RTC_RANGE="$RTC_PORT-$((RTC_PORT+RTC_WORKERS-1))"
  fi

  log 'Запуск backend_l1'
  replace_app backend_l1 flow-ra_prod-backend-l1 flow-ra-prod-backend-l1:latest "$RUNTIME_DIR/backend_l1.env" "$L1_IP" 12g "$L1_CPUS" \
    --publish "127.0.0.1:$L1_PORT:$L1_PORT/tcp" \
    --publish "127.0.0.1:$FILES_PORT:$FILES_PORT/tcp" \
    --publish "127.0.0.1:$EXPORT_PORT:$EXPORT_PORT/tcp" \
    --publish "$RTC_BIND_IP:$RTC_RANGE:$RTC_RANGE/udp" \
    --publish "$RTC_BIND_IP:$RTC_RANGE:$RTC_RANGE/tcp"
fi

if selected files; then
  log 'Запуск files'
  replace_app files flow-ra_prod-files flow-ra-prod-files:latest "$RUNTIME_DIR/files.env" "$FILES_IP" 2g "$FILES_CPUS" \
    --mount "type=bind,source=$FILES_PATH,target=/data/files"
fi

if selected backend_l2; then
  log 'Запуск backend_l2'
  replace_app backend_l2 flow-ra_prod-backend-l2 flow-ra-prod-backend-l2:latest "$RUNTIME_DIR/backend_l2.env" "$L2_IP" 2g "$L2_CPUS"
fi

if selected frontend; then
  log 'Публикация production-сборки frontend'
  FRONTEND_CID=$(docker create --name "flow-ra_prod-frontend-export-$$" flow-ra-prod-frontend:latest)
  FRONTEND_WORK=$(mktemp -d /tmp/flow-ra-frontend.XXXXXX)
  FRONTEND_STAGE="$FRONTEND_WORK/new"
  mkdir -- "$FRONTEND_STAGE"
  docker cp "$FRONTEND_CID:/dist/." "$FRONTEND_STAGE/"
  docker rm "$FRONTEND_CID" >/dev/null
  FRONTEND_CID=''
  [[ -s "$FRONTEND_STAGE/index.html" && -s "$FRONTEND_STAGE/sw.js" && -d "$FRONTEND_STAGE/assets" ]] \
    || die 'В сборке frontend нет index.html, sw.js или assets'
  if [[ -n "$(find "$FRONTEND_STAGE" -type l -print -quit)" ]]; then
    die 'В сборке frontend обнаружены символические ссылки; публикация отклонена'
  fi
  # Абсолютные адреса карты изображений зависят от домена этой установки.
  (
    cd -- "$FRONTEND_STAGE"
    origin="https://$DOCROOT_DOMAIN"
    xml_origin=$(jq -nr --arg origin "$origin" '$origin | @html')
    {
      printf '%s\n' '<?xml version="1.0" encoding="UTF-8"?>' \
        '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">' \
        "  <url><loc>$xml_origin/book.html</loc>"
      for image in illustrations/*.svg; do
        [[ -f "$image" ]] || die 'В сборке нет SVG-иллюстраций книги'
        grep -Fq "src=\"/$image\"" book.html || continue
        printf '    <image:image><image:loc>%s/%s</image:loc></image:image>\n' "$xml_origin" "$image"
      done
      printf '%s\n' '  </url>' '</urlset>'
    } > book-sitemap.xml
    printf '\r\nSitemap: %s/book-sitemap.xml\r\n' "$origin" >> robots.txt
  )
  # HestiaCP по умолчанию запрещает запись в каталог домена. Сохраняем сам public_html и его права.
  chmod --reference="$DOCROOT" "$FRONTEND_STAGE"
  find "$FRONTEND_STAGE" -mindepth 1 -type d -exec chmod 755 {} +
  find "$FRONTEND_STAGE" -type f -exec chmod 644 {} +
  sync_frontend "$DOCROOT" "$FRONTEND_WORK/previous"
  FRONTEND_BACKUP="$FRONTEND_WORK/previous"
  sync_frontend "$FRONTEND_STAGE" "$DOCROOT"
  FRONTEND_BACKUP=''
  printf 'Frontend: %s\n' "$DOCROOT"
fi

if [[ "$RESTART_ONE_PROJECT" != 0 ]]; then
  log "Обновление $RESTART_ONE_PROJECT завершено"
  exit 0
fi

log 'Production-развёртывание завершено'
printf 'API, файлы и выгрузки слушают только 127.0.0.1:%s, 127.0.0.1:%s и 127.0.0.1:%s.\n' "$L1_PORT" "$FILES_PORT" "$EXPORT_PORT"
printf 'WebRTC: %s:%s (UDP/TCP). Разрешите только этот диапазон в межсетевом экране.\n' "$RTC_BIND_IP" "$RTC_RANGE"
printf 'В HestiaCP выберите proxy-шаблон flow-ra и включите HTTPS. Порты в шаблоне: 7777/7778/7779.\n'
docker ps --filter label=flow-ra.environment=production --format 'table {{.Names}}\t{{.Status}}'
