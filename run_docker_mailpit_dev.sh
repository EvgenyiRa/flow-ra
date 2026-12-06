#!/bin/sh
# Локальный перехватчик почты Mailpit для разработки: письма backend_l2 (коды входа, активации, смены email)
# никуда не уходят - их видно в веб-интерфейсе http://127.0.0.1:<uiPort> (по умолчанию 8025).
# Запуск отдельно (сеть nw-r-chat уже создана run_docker_dev.sh) или из run_docker_dev.sh (configs.json mailpit.run=1).
# Настройки - блок "mailpit" в configs.json: run, forBackendL2, uiPort, image (см. configs_example.json).
# backend_l2 отправляет письма в Mailpit, если forBackendL2=1: run_docker_dev.sh подменяет ему EMAIL_HOST/EMAIL_PORT
# при создании контейнера (после переключения флага backend_l2 нужно пересоздать)

CURRENT_DIR=$(pwd)
. "$(dirname "$0")/scripts/docker-container-names.sh" || exit 1
CONFIG_FILE=${CONFIG_FILE:-"$CURRENT_DIR/configs.json"}

aliasForD="r-chat";
networkName="nw-$aliasForD";
networkIpBeg="172.18.0.";
# фиксированный адрес (как у nginx): .11 - playwright, .12 - nginx, с .13 адреса по порядку раздаёт run_docker_dev.sh
mailpitIp="${networkIpBeg}10";
mailpitHost="d-mailpit";
mailpitName="${FLOW_RA_CONTAINER_PREFIX}$mailpitHost";
mailpitData="mailpit-data";

# значение из configs.json (если есть jq и файл), иначе значение по умолчанию
cfg() {
    val=""
    if command -v jq >/dev/null 2>&1 && [ -r "$CONFIG_FILE" ]; then
        val=$(jq -r "$1 // empty" "$CONFIG_FILE" 2>/dev/null)
    fi
    if [ -z "$val" ]; then
        val="$2"
    fi
    echo "$val"
}

MAILPIT_IMAGE=$(cfg '.mailpit.image' 'axllent/mailpit:latest')
MAILPIT_UI_PORT=$(cfg '.mailpit.uiPort' '8025')

if ! docker network inspect "$networkName" >/dev/null 2>&1; then
    echo "Сеть $networkName не найдена: сначала запустите run_docker_dev.sh"
    exit 1
fi

adopt_dev_container_name "$mailpitHost" "$networkName" || exit 1
if docker container inspect "$mailpitName" >/dev/null 2>&1; then
    echo "Остановка и удаление существующего контейнера $mailpitName..."
    docker stop "$mailpitName" >/dev/null 2>&1
    docker rm "$mailpitName" >/dev/null 2>&1
fi

# письма хранятся в volume - не пропадают при пересоздании контейнера (run_docker_dev.sh пересоздаёт его при каждом запуске)
if ! docker volume ls -q | grep -qx "$mailpitData"; then
    echo "Создание volume: $mailpitData"
    docker volume create "$mailpitData" >/dev/null
fi

echo "Запуск $mailpitName: $mailpitIp, SMTP $mailpitHost:1025, веб-интерфейс http://127.0.0.1:${MAILPIT_UI_PORT}"
# MP_SMTP_AUTH_ACCEPT_ANY + MP_SMTP_AUTH_ALLOW_INSECURE: любой логин/пароль без TLS - backend_l2 подключается
# со своими EMAIL_USER/EMAIL_PASS так же, как к настоящему серверу.
# Веб-интерфейс - только на 127.0.0.1 хоста: в письмах коды входа
docker run --name "$mailpitName" \
    --net "$networkName" --network-alias "$mailpitHost" --ip "$mailpitIp" \
    --restart unless-stopped \
    -m 256m --cpus 1 \
    -v "${mailpitData}:/data" \
    -e MP_DATABASE=/data/mailpit.db \
    -e MP_MAX_MESSAGES=5000 \
    -e MP_SMTP_AUTH_ACCEPT_ANY=true \
    -e MP_SMTP_AUTH_ALLOW_INSECURE=true \
    -p "127.0.0.1:${MAILPIT_UI_PORT}:8025" \
    -d "$MAILPIT_IMAGE"

if [ $? -eq 0 ]; then
    echo "Контейнер $mailpitName запущен"
else
    echo "Ошибка запуска контейнера $mailpitName"
    exit 1
fi
