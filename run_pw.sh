#!/bin/bash
# Запуск контейнера автотестов Playwright (Chromium и noVNC)
# Версия для Ubuntu 24 с уже развёрнутым веб-приложением в сети nw-r-chat
set -e

CURRENT_DIR=$(cd -- "$(dirname -- "$0")" && pwd)
. "$CURRENT_DIR/scripts/docker-container-names.sh"
PW_DIR="${CURRENT_DIR}/playwright"

BASE_ARCHIVE="$PW_DIR/playwright-novnc-base-v1.0.tar.gz"
BASE_DOCKERFILE="$PW_DIR/Dockerfile.playwright-novnc-base"
BASE_IMAGE="playwright-novnc-base:v1.0"

ensure_playwright_base() {
  if docker image inspect "$BASE_IMAGE" >/dev/null 2>&1; then
    return 0
  fi

  if [[ -f "$BASE_ARCHIVE" ]]; then
    echo "Загружаю $BASE_IMAGE из $BASE_ARCHIVE..."
    if docker image load --input "$BASE_ARCHIVE" && docker image inspect "$BASE_IMAGE" >/dev/null 2>&1; then
      return 0
    fi
    echo "⚠️ Не удалось получить $BASE_IMAGE из архива. Перехожу к сборке." >&2
  fi

  echo "Собираю $BASE_IMAGE из $BASE_DOCKERFILE..."
  docker build -f "$BASE_DOCKERFILE" -t "$BASE_IMAGE" "$PW_DIR"
}

if ! command -v docker &> /dev/null; then
    echo "❌ Ошибка: Docker не установлен. Установите Docker и повторите попытку."
    exit 1
fi

# Проверка зависимостей и конфигурации
echo "Проверка установки jq..."
if ! command -v jq &> /dev/null; then
    echo "jq не установлен. Установите!"
    exit 1
else
    echo "jq уже установлен."
fi
CONFIG_FILE="$CURRENT_DIR/configs.json"
if [ ! -f "$CONFIG_FILE" ]; then
    echo "Файл configs.json не найден в $CONFIG_FILE"
    exit 1
else
    echo "Файл configs.json найден в $CONFIG_FILE"
fi
# Проверяем, что файл configs.json существует и доступен для чтения
if [ ! -f "$CONFIG_FILE" ] || [ ! -r "$CONFIG_FILE" ]; then
    echo "Ошибка: файл $CONFIG_FILE не существует или недоступен для чтения"
    exit 1
fi
# 4) Чтение значений из configs.json
echo "Чтение конфигурации из $CONFIG_FILE..."
RUNTIME_DIR=$(mktemp -d)
trap 'rm -rf -- "$RUNTIME_DIR"' EXIT
ENV_FILE="$RUNTIME_DIR/playwright.env"
bash "$CURRENT_DIR/scripts/database-env.sh" client "$CONFIG_FILE" > "$RUNTIME_DIR/pg-client.json"
# Считываем имена проектов в массив
mapfile -t PROJECT_NAMES < <(jq -r '.projects[] | keys[]' "$CONFIG_FILE")
# 5) Запускаем цикл по проектам
# Проверяем, что что-то получили
if [ ${#PROJECT_NAMES[@]} -eq 0 ]; then
    echo "В файле не найдено ни одного проекта."
    exit 0
fi
# Цикл по массиву
for PROJECT_NAME in "${PROJECT_NAMES[@]}"; do    
    echo "--$PROJECT_NAME---"
    # Получаем конфигурацию проекта
    PROJECT_CONFIG=$(jq -r ".projects[] | .\"$PROJECT_NAME\" // empty" "$CONFIG_FILE" 2>/dev/null)
    if [ -z "$PROJECT_CONFIG" ] || [ "$PROJECT_CONFIG" = "null" ]; then
        echo "Ошибка: не удалось прочитать конфигурацию для проекта $PROJECT_NAME"
        continue
    fi
    if [[ "$PROJECT_NAME" = "backend_l2" ]]; then        
        # Получаем переменные окружения
        ENV_VARS=$(jq -c --slurpfile pg "$RUNTIME_DIR/pg-client.json" '(.env // {}) | del(.POSTGRES_PASSWORD) | . + $pg[0]' <<< "$PROJECT_CONFIG")
        # тесты понимают режим входа по тем же LDAP_*, что у backend_l2 (run_docker_dev.sh): включает его только LDAP_RUN=1
        # в env backend_l2. Тестовый каталог d-ldap (configs.json ldap.run=1 и ldap.forBackendL2=1) заменяет адрес
        # и добавляет LDAP_TEST_* - администратора каталога для создания пользователей тестов
        LDAP_ENV=$(CONFIG_FILE="$CONFIG_FILE" sh "$CURRENT_DIR/run_docker_ldap_dev.sh" --env-test)
        if [ -n "$LDAP_ENV" ] && [ "$LDAP_ENV" != "{}" ]; then
            ENV_VARS=$(echo "$ENV_VARS" | jq --argjson l "$LDAP_ENV" '. + $l')
            echo "Автотесты - в режиме входа через LDAP (тестовый каталог d-ldap)"
        elif [ "$(echo "$ENV_VARS" | jq -r '(((.LDAP_RUN? // 0) | tostring | tonumber?) // 0) == 1' 2>/dev/null)" = "true" ]; then
            echo "Автотесты - в режиме входа через LDAP (каталог из env backend_l2: $(echo "$ENV_VARS" | jq -r '.LDAP_URL // ""'))"
        else
            echo "Автотесты - обычный вход (в env backend_l2 LDAP_RUN не 1)"
        fi
        # Создаем файл с переменными окружения
        echo "Создание файла переменных окружения: $ENV_FILE"
        jq -r -f "$CURRENT_DIR/scripts/docker-env.jq" <<< "$ENV_VARS" > "$ENV_FILE"
    fi
done        

aliasForD="r-chat";
NETWORK_NAME="nw-$aliasForD";
networkIpBeg="172.18.0.";
pwIp="${networkIpBeg}11";

# В контейнер тестов кладём корневой CA, а не серверный сертификат:
# selfsigned.crt nginx-dev подписан этим CA (CA:FALSE) и сам доверенным корнем быть не может
cp "$CURRENT_DIR/nginx-dev/certs/ca/rootCA.crt" "$PW_DIR/cert.pem"
echo "Корневой CA для HTTPS nginx-dev скопирован в playwright/cert.pem"

# Копируем папку с вспомогательными модулями в директорию тестов
MODULES_SRC="${CURRENT_DIR}/backend_l2/services"          # откуда копируем
MODULES_DST="$PW_DIR/src/services"     # куда (внутри ./src/utils)
if [ -d "$MODULES_SRC" ]; then
    echo "📋 Копирование модулей из $MODULES_SRC -> $MODULES_DST"
    # Удаляем старую копию (чтобы подхватывались изменения)
    rm -rf "$MODULES_DST"
    cp -r "$MODULES_SRC" "$MODULES_DST"
    rm -rf "$PW_DIR/src/configs"
    cp -r "${CURRENT_DIR}/backend_l2/configs" "$PW_DIR/src/configs"
    rm -rf "$PW_DIR/src/db_apis"
    cp -r "${CURRENT_DIR}/backend_l2/db_apis" "$PW_DIR/src/db_apis"
    # Исходники узлов и скриптов конфигурации для изолированных модульных тестов (tests/isolatedBackend.spec.ts)
    REPO_MIRROR="$PW_DIR/src/repo_src"
    rm -rf "$REPO_MIRROR"
    mkdir -p "$REPO_MIRROR/backend_l1" "$REPO_MIRROR/backend_l2" "$REPO_MIRROR/files" "$REPO_MIRROR/scripts"
    cp -r "${CURRENT_DIR}/backend_l1/services" "${CURRENT_DIR}/backend_l1/controllers" "${CURRENT_DIR}/backend_l1/configs" "$REPO_MIRROR/backend_l1/"
    cp -r "${CURRENT_DIR}/backend_l2/services" "${CURRENT_DIR}/backend_l2/configs" "${CURRENT_DIR}/backend_l2/db_apis" "${CURRENT_DIR}/backend_l2/forApi" "${CURRENT_DIR}/backend_l2/api" "$REPO_MIRROR/backend_l2/"
    cp -r "${CURRENT_DIR}/files/controllers" "$REPO_MIRROR/files/"
    cp "$CURRENT_DIR/scripts/database-env.sh" "$CURRENT_DIR/scripts/docker-service-resources.jq" "$CURRENT_DIR/scripts/docker-env.jq" "$REPO_MIRROR/scripts/"
else
    echo "⚠️ Папка модулей не найдена: $MODULES_SRC (пропускаем копирование)"
fi

# -------------------- Настройки --------------------
TARGET_URL="${1:-https://nginx-dev}"   # URL вашего фронтенда
cd "$PW_DIR"
OUTPUT_DIR="./src"         # Папка для сгенерированных тестов
NETWORK_NAME="nw-r-chat"                  # Сеть вашего приложения
PLAYWRIGHT_VERSION="1.60.0"   # фиксируем версию

CONTAINER_NAME="${FLOW_RA_CONTAINER_PREFIX}playwright"

# --------------------------------------------------
echo "=== Автотесты Playwright в Docker (Chromium) ==="

# 1. Проверка существования сети
if ! docker network inspect "$NETWORK_NAME" &> /dev/null; then
    echo "❌ Ошибка: сеть '$NETWORK_NAME' не найдена."
    echo "   Сначала запустите ваше приложение основным скриптом."
    exit 1
fi

# 3. Создание выходной папки
mkdir -p "$OUTPUT_DIR"
echo "📁 Папка для тестов: $(realpath "$OUTPUT_DIR")"

# ===Создание томов для кэша VS Code и Playwright =====
echo "🔄 Проверка и создание томов для кэша..."
if ! docker volume inspect vscode-server-cache >/dev/null 2>&1; then
    echo "   Создаю том vscode-server-cache..."
    docker volume create vscode-server-cache
else
    echo "   Том vscode-server-cache уже существует."
fi

if ! docker volume inspect playwright-cache >/dev/null 2>&1; then
    echo "   Создаю том playwright-cache..."
    docker volume create playwright-cache
else
    echo "   Том playwright-cache уже существует."
fi

ensure_playwright_base
docker build -t playwright -f Dockerfile.playwright-novnc .

echo "🚀 Запуск контейнера $CONTAINER_NAME..."
echo "   Целевой URL:    $TARGET_URL"

adopt_dev_container_name playwright "$NETWORK_NAME" || exit 1
if running=$(docker container inspect --format '{{.State.Running}}' "$CONTAINER_NAME" 2>/dev/null); then
  # После ошибки привязки порта Docker может оставить контейнер в состоянии created.
  if [[ "$running" == true ]]; then
    docker stop "$CONTAINER_NAME"
  fi
  docker rm "$CONTAINER_NAME"
fi

create_playwright_container() {
  local host_port="$1"
  docker create \
    --name "$CONTAINER_NAME" \
    --net "$NETWORK_NAME" --network-alias playwright --ip "${pwIp}" \
    --add-host="localhost:172.18.0.12" \
    --shm-size=2gb \
    --ipc=host \
    -p "127.0.0.1:$host_port:7900" \
    -e DISPLAY=:99 \
    -e TARGET_URL="$TARGET_URL" \
    -e CONTAINER_NAME="$CONTAINER_NAME" \
    -v "$(pwd)/$OUTPUT_DIR:/output" \
    -v vscode-server-cache:/root/.vscode-server \
    -v playwright-cache:/root/.cache/ms-playwright \
    --env-file "$ENV_FILE" \
    playwright \
    bash -c "
        bash /usr/local/bin/ensure-playwright-extension.sh &
        export NODE_PATH=/usr/lib/node_modules
        Xvfb :99 -screen 0 1920x1080x24 & \
        sleep 2 && \
        openbox --replace & \
        sleep 1 && \
        x11vnc -display :99 -forever -nopw -quiet -repeat -xrandr & \
        websockify --web /usr/share/novnc 0.0.0.0:7900 127.0.0.1:5900 & \
        /usr/local/bin/import-cert.sh && \
        sleep infinity
    "
}

# Порт резервирует сам Docker при старте. При конфликте оставляем порт хоста пустым,
# чтобы Docker назначил свободный порт на том же 127.0.0.1.
for host_port in 7900 ""; do
  container_id=$(create_playwright_container "$host_port")
  if start_error=$(docker start "$container_id" 2>&1); then
    break
  fi

  # Удаляем только созданный этой попыткой контейнер, без принудительной остановки.
  docker rm "$container_id" >/dev/null || { echo "$start_error" >&2; exit 1; }
  if [[ "$host_port" == 7900 && "$start_error" == *:7900* &&
        ( "${start_error,,}" == *"address already in use"* || "${start_error,,}" == *"port is already allocated"* ) ]]; then
    echo "Порт 127.0.0.1:7900 занят. Docker выберет свободный локальный порт для noVNC."
    continue
  fi
  echo "$start_error" >&2
  exit 1
done
VNC_ADDRESS=$(docker port "$container_id" 7900/tcp)

# /output в контейнере — это playwright/src на хосте. Установленные пакеты сохраняются между запусками.
PW_TEST_PACKAGE="$OUTPUT_DIR/node_modules/@playwright/test/package.json"
if [[ ! -f "$OUTPUT_DIR/node_modules/.package-lock.json" || ! -f "$PW_TEST_PACKAGE" ]]; then
    echo "Установка зависимостей Playwright в /output..."
    docker exec -w /output "$CONTAINER_NAME" npm ci --include=dev
elif PW_LOCAL_VERSION=$(jq -r '.version // empty' "$PW_TEST_PACKAGE" 2>/dev/null) &&
     [[ -n "$PW_LOCAL_VERSION" && "$PW_LOCAL_VERSION" != "$PLAYWRIGHT_VERSION" ]]; then
    echo "⚠️ В playwright/src/node_modules @playwright/test $PW_LOCAL_VERSION, а образ - для $PLAYWRIGHT_VERSION."
    echo "   В контейнере $CONTAINER_NAME выполните: cd /output && npm ci  (npm update и npm install ...@latest не запускайте)"
fi

echo "✅ Контейнер $CONTAINER_NAME успешно запущен."
echo "   Рекомендуем в VS Code выбрать Dev Containers: Attach to Running Container... → $CONTAINER_NAME и открыть /output."
echo "   Проверка и установка ms-playwright.playwright идут в фоне при наличии VS Code Server. Журнал: docker logs $CONTAINER_NAME"
echo "   Для просмотра браузера включите Show Browser и откройте http://$VNC_ADDRESS/vnc.html"
echo "   Для остановки используйте: docker stop $CONTAINER_NAME"
