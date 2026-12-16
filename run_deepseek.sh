#!/usr/bin/env bash
set -euo pipefail

# ============================================
#  Сборка и запуск DeepSeek Harness в Docker
#  с сохранением сессий между перезапусками
# ============================================

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
LAUNCH_DIR="$(pwd)"

# Опциональная подгрузка переменных (например, DEEPSEEK_API_KEY)
ENV_FILE="${ENV_FILE:-${SCRIPT_DIR}/.env.deepseek}"
if [ -f "${ENV_FILE}" ]; then
    set -a
    # shellcheck disable=SC1090
    source "${ENV_FILE}"
    set +a
fi

# ---------- 1. Настраиваемые параметры ----------
IMAGE_NAME="${IMAGE_NAME:-my-deepseek-harness}"
IMAGE_TAG="${IMAGE_TAG:-latest}"
IMAGE_REF="${IMAGE_NAME}:${IMAGE_TAG}"
DSH_VERSION="${DSH_VERSION:-0.2.2-alpha.3}"
CONTAINER_NAME="${CONTAINER_NAME:-deepseek-harness}"
HOST_PORT="${HOST_PORT:-3080}"
DATA_DIR="${DATA_DIR:-${SCRIPT_DIR}/dsh-data}"
WORKSPACE_DIR="${WORKSPACE_DIR:-${LAUNCH_DIR}}"
WAIT_TIMEOUT="${WAIT_TIMEOUT:-30}"

REPO_URL="https://github.com/runzhliu/deepseek-harness-docker.git"
REPO_DIR="${SCRIPT_DIR}/deepseek-harness-docker"

GREEN='\033[0;32m'
YELLOW='\033[1;33m'
RED='\033[0;31m'
NC='\033[0m'

MODE="run"
REBUILD=0

usage() {
    cat <<EOF
Использование: $(basename "$0") [опции]

Опции:
  --url       Показать актуальную ссылку входа (с токеном) без перезапуска контейнера
  --rebuild   Принудительно пересобрать Docker-образ и перезапустить контейнер
  -h, --help  Показать эту справку

Переменные окружения (можно также задать в ${ENV_FILE}):
  DEEPSEEK_API_KEY  API-ключ DeepSeek (передаётся в контейнер, только если задан)
  HOST_PORT         Порт на 127.0.0.1 (по умолчанию: ${HOST_PORT})
  DSH_VERSION       Версия dsh для сборки (по умолчанию: ${DSH_VERSION})
  DATA_DIR          Каталог для сессий и настроек (по умолчанию: ${DATA_DIR})
  WORKSPACE_DIR     Рабочий каталог проекта (по умолчанию: ${WORKSPACE_DIR})
  CONTAINER_NAME    Имя контейнера (по умолчанию: ${CONTAINER_NAME})
EOF
}

for arg in "$@"; do
    case "${arg}" in
        --url)
            MODE="url"
            ;;
        --rebuild)
            REBUILD=1
            ;;
        -h|--help)
            usage
            exit 0
            ;;
        *)
            echo -e "${RED}Неизвестный аргумент: ${arg}${NC}" >&2
            usage >&2
            exit 1
            ;;
    esac
done

# ---------- 2. Вспомогательные функции ----------
detect_host_port() {
    local mapped
    mapped="$(docker port "${CONTAINER_NAME}" 3080/tcp 2>/dev/null | head -n 1 || true)"
    if [ -n "${mapped}" ]; then
        echo "${mapped##*:}"
    else
        echo "${HOST_PORT}"
    fi
}

get_auth_url() {
    local port="$1"
    local raw_url
    raw_url="$(
        docker logs "${CONTAINER_NAME}" 2>&1 \
            | sed -E $'s/\x1B\\[[0-9;]*[[:alpha:]]//g; s/\r//g' \
            | grep -Eo 'https?://[^[:space:]"'"'"'<>()]+([?&]token=[^[:space:]"'"'"'<>()]+)' \
            | tail -n 1 || true
    )"
    if [ -n "${raw_url}" ]; then
        printf '%s\n' "${raw_url}" | sed -E "s#^https?://[^/]+#http://127.0.0.1:${port}#"
    fi
}

# ---------- 3. Проверка Docker ----------
if ! command -v docker &> /dev/null; then
    echo -e "${YELLOW}Docker не найден. Установите Docker и повторите.${NC}"
    exit 1
fi

# Режим быстрого получения актуальной ссылки без пересоздания контейнера
if [ "${MODE}" = "url" ]; then
    if ! docker container inspect "${CONTAINER_NAME}" >/dev/null 2>&1; then
        echo -e "${RED}Контейнер ${CONTAINER_NAME} не найден. Запустите скрипт без --url.${NC}" >&2
        exit 1
    fi
    if [ "$(docker inspect -f '{{.State.Running}}' "${CONTAINER_NAME}")" != "true" ]; then
        echo -e "${RED}Контейнер ${CONTAINER_NAME} не запущен.${NC}" >&2
        exit 1
    fi
    ACTIVE_PORT="$(detect_host_port)"
    AUTH_URL="$(get_auth_url "${ACTIVE_PORT}")"
    if [ -n "${AUTH_URL}" ]; then
        echo "${AUTH_URL}"
        exit 0
    fi
    echo -e "${YELLOW}Ссылка с токеном не найдена в логах контейнера ${CONTAINER_NAME}.${NC}" >&2
    echo "Проверьте логи вручную: docker logs ${CONTAINER_NAME}" >&2
    exit 1
fi

# ---------- 4. Клонирование репозитория и сборка образа ----------
NEED_BUILD=0
if [ "${REBUILD}" -eq 1 ]; then
    NEED_BUILD=1
elif ! docker image inspect "${IMAGE_REF}" >/dev/null 2>&1; then
    NEED_BUILD=1
else
    BUILT_VERSION="$(docker image inspect -f '{{index .Config.Labels "dsh.version"}}' "${IMAGE_REF}" 2>/dev/null || true)"
    if [ -n "${BUILT_VERSION}" ] && [ "${BUILT_VERSION}" != "${DSH_VERSION}" ]; then
        echo -e "${YELLOW}Версия в образе (${BUILT_VERSION}) отличается от DSH_VERSION (${DSH_VERSION}), пересобираем...${NC}"
        NEED_BUILD=1
    fi
fi

if [ "${NEED_BUILD}" -eq 1 ]; then
    if [ ! -f "${REPO_DIR}/Dockerfile" ]; then
        if [ -d "${REPO_DIR}" ]; then
            echo -e "${RED}Директория ${REPO_DIR} существует, но в ней нет Dockerfile (возможно, прошлое клонирование прервалось).${NC}" >&2
            echo -e "${YELLOW}Удалите её (rm -rf \"${REPO_DIR}\") и повторите запуск.${NC}" >&2
            exit 1
        fi
        if ! command -v git &> /dev/null; then
            echo -e "${YELLOW}Git не найден. Установите Git и повторите.${NC}"
            exit 1
        fi
        echo -e "${GREEN}[1/4] Клонирование репозитория...${NC}"
        git clone --depth 1 "${REPO_URL}" "${REPO_DIR}"
    else
        echo -e "${GREEN}[1/4] Репозиторий уже существует, пропускаем клонирование.${NC}"
    fi

    echo -e "${GREEN}[2/4] Сборка Docker-образа ${IMAGE_REF} (dsh ${DSH_VERSION})...${NC}"
    docker build \
        --build-arg DSH_VERSION="${DSH_VERSION}" \
        --label "dsh.version=${DSH_VERSION}" \
        -t "${IMAGE_REF}" "${REPO_DIR}"
else
    echo -e "${GREEN}[1/4] Образ ${IMAGE_REF} уже собран, пропускаем клонирование.${NC}"
    echo -e "${GREEN}[2/4] Используем существующий образ (для пересборки запустите с --rebuild).${NC}"
fi

# ---------- 5. Подготовка постоянного хранилища и рабочего каталога ----------
echo -e "${GREEN}[3/4] Подготовка директорий для сессий и проекта...${NC}"
mkdir -p "${DATA_DIR}" "${WORKSPACE_DIR}"

if [ "$(id -u)" -ne 1000 ]; then
    echo -e "${YELLOW}Внимание: ваш UID ($(id -u)) отличается от UID пользователя node (1000) в контейнере.${NC}"
    echo -e "${YELLOW}Если возникнут ошибки доступа к ${DATA_DIR} или ${WORKSPACE_DIR}, выдайте права на запись для UID 1000.${NC}"
fi

# ---------- 6. Запуск контейнера ----------
echo -e "${GREEN}[4/4] Запуск DeepSeek Harness...${NC}"

if docker container inspect "${CONTAINER_NAME}" >/dev/null 2>&1; then
    echo "  Удаление старого контейнера ${CONTAINER_NAME}..."
    docker rm -f "${CONTAINER_NAME}" >/dev/null
fi

DOCKER_ARGS=(
    -d
    --name "${CONTAINER_NAME}"
    --restart unless-stopped
    -p "127.0.0.1:${HOST_PORT}:3080"
    -v "${DATA_DIR}:/home/node/.dsh"
    -v "${WORKSPACE_DIR}:/workspace"
)

# Передаём ключ только если он задан (без значения в argv, чтобы не светить в ps и не затирать сохранённый)
if [ -n "${DEEPSEEK_API_KEY:-}" ]; then
    export DEEPSEEK_API_KEY
    DOCKER_ARGS+=(-e DEEPSEEK_API_KEY)
fi

docker run "${DOCKER_ARGS[@]}" "${IMAGE_REF}" >/dev/null

# ---------- 7. Ожидание запуска и получение ссылки с токеном ----------
echo "  Ожидание ссылки авторизации от dsh (до ${WAIT_TIMEOUT} сек)..."
AUTH_URL=""
for ((i=1; i<=WAIT_TIMEOUT; i++)); do
    if [ "$(docker inspect -f '{{.State.Running}}' "${CONTAINER_NAME}" 2>/dev/null || echo false)" != "true" ]; then
        echo -e "${RED}Контейнер ${CONTAINER_NAME} аварийно остановился при запуске. Последние логи:${NC}" >&2
        docker logs --tail 40 "${CONTAINER_NAME}" >&2 || true
        exit 1
    fi
    AUTH_URL="$(get_auth_url "${HOST_PORT}")"
    if [ -n "${AUTH_URL}" ]; then
        break
    fi
    sleep 1
done

# ---------- 8. Информация для доступа ----------
echo ""
echo -e "${GREEN}============================================${NC}"
echo -e "${GREEN}DeepSeek Harness успешно запущен!${NC}"
echo -e "${GREEN}============================================${NC}"
echo ""
if [ -n "${AUTH_URL}" ]; then
    echo "Ссылка для входа (откройте её целиком, чтобы сохранить сессию в браузере):"
    echo -e "  ${GREEN}${AUTH_URL}${NC}"
else
    echo -e "${YELLOW}Не удалось автоматически найти ссылку с токеном за ${WAIT_TIMEOUT} сек.${NC}"
    echo "Базовый адрес:"
    echo "  http://127.0.0.1:${HOST_PORT}"
    echo "Получить ссылку с токеном позже:"
    echo "  bash $0 --url"
fi
echo ""
echo "Сессии и настройки сохраняются в:"
echo "  ${DATA_DIR}"
echo "Рабочий каталог (/workspace):"
echo "  ${WORKSPACE_DIR}"
echo ""
echo "Полезные команды:"
echo "  Повторно получить ссылку входа: bash $0 --url"
echo "  Пересобрать образ:              bash $0 --rebuild"
echo "  Логи контейнера:                docker logs -f ${CONTAINER_NAME}"
if [ -z "${DEEPSEEK_API_KEY:-}" ]; then
    echo ""
    echo -e "${YELLOW}Переменная DEEPSEEK_API_KEY не задана — используется ключ из ${DATA_DIR} (если настроен).${NC}"
    echo -e "${YELLOW}Для автоматической передачи задайте DEEPSEEK_API_KEY в окружении или в ${ENV_FILE}.${NC}"
fi
