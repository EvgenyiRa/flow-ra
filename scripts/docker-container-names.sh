# Общие настройки имён для скриптов разработки (sh и bash).
FLOW_RA_CONTAINER_PREFIX=flow-ra_

# Старые dev-контейнеры создавались с --net nw-r-chat, без меток.
# Переименование сохраняет тома, в том числе анонимный том работающего Redis.
adopt_dev_container_name() {
    if [ "$(docker container inspect --format '{{.Name}} {{.HostConfig.NetworkMode}}' "$1" 2>/dev/null)" = "/$1 $2" ]; then
        echo "Переименование контейнера $1 в ${FLOW_RA_CONTAINER_PREFIX}$1..."
        docker rename "$1" "${FLOW_RA_CONTAINER_PREFIX}$1" || return 1
    fi
}
