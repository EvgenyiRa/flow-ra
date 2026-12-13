#!/usr/bin/env bash

# Определяем текущего пользователя
CURRENT_USER=$(whoami)
CURRENT_DIR=$(pwd)

echo "Текущий пользователь: $CURRENT_USER"
echo "Текущая директория: $CURRENT_DIR"

# 1) Проверить установлено ли приложение jq, если нет установить
echo "Проверка установки jq..."
if ! command -v jq &> /dev/null; then
    echo "jq не установлен. Установите!"
    exit 1
else
    echo "jq уже установлен."
fi

# 3) Проверить существование файла configs.json, если не существует завершить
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

# Получаем ветку
BRANCH=$(jq -r '.branch' "$CONFIG_FILE" 2>/dev/null)
if [ -z "$BRANCH" ] || [ "$BRANCH" = "null" ]; then
    echo "Ошибка: не удалось прочитать ветку из configs.json"
    exit 1
fi
echo "Ветка проекта: $BRANCH"

mapfile -t PROJECT_NAMES < <(jq -r '.projects[] | keys[]' "$CONFIG_FILE")
if [ ${#PROJECT_NAMES[@]} -eq 0 ]; then
    echo "В файле не найдено ни одного проекта."
    exit 0
fi

# Из корня проекта используем его origin. Для отдельной папки с конфигурацией сохраняем прежний каталог клонирования.
if [[ -e "$CURRENT_DIR/.git" && -d "$CURRENT_DIR/backend_l1" ]]; then
    PROJECT_PATH_ROOT="$CURRENT_DIR"
else
    PROJECT_PATH_ROOT="/home/$CURRENT_USER/nodejs/flow-ra"
fi

if [[ -e "$PROJECT_PATH_ROOT/.git" ]]; then
    echo "Обновление рабочей копии $PROJECT_PATH_ROOT, ветка $BRANCH..."
    if git -C "$PROJECT_PATH_ROOT" show-ref --verify --quiet "refs/heads/$BRANCH"; then
        git -C "$PROJECT_PATH_ROOT" checkout "$BRANCH" || exit 1
    else
        git -C "$PROJECT_PATH_ROOT" fetch origin || exit 1
        git -C "$PROJECT_PATH_ROOT" checkout -b "$BRANCH" "origin/$BRANCH" || exit 1
    fi
    git -C "$PROJECT_PATH_ROOT" pull origin "$BRANCH" || exit 1
else
    REPO_URL="${REPO_URL:-https://github.com/EvgenyiRa/flow-ra.git}"
    echo "Клонирование ветки $BRANCH в $PROJECT_PATH_ROOT..."
    git clone --branch "$BRANCH" -- "$REPO_URL" "$PROJECT_PATH_ROOT" || exit 1
fi

NPM_CI_RUN=$(jq -r '.nmpCiRun' "$CONFIG_FILE" 2>/dev/null)
if [ -z "$NPM_CI_RUN" ] || [ "$NPM_CI_RUN" = "null" ]; then
    NPM_CI_RUN=0
fi

ONLY_CHANGE_BRANCH=$(jq -r '.onlyChangeBranch' "$CONFIG_FILE" 2>/dev/null)
if [ -z "$ONLY_CHANGE_BRANCH" ] || [ "$ONLY_CHANGE_BRANCH" = "null" ]; then
    ONLY_CHANGE_BRANCH=0
fi

RESTART_ONE_PROJECT=$(jq -r '.restartOneProject' "$CONFIG_FILE" 2>/dev/null)
if [ -z "$RESTART_ONE_PROJECT" ] || [ "$RESTART_ONE_PROJECT" = "null" ]; then
    RESTART_ONE_PROJECT=0
fi

# Базовый образ Node.js для контейнеров проектов: актуальная LTS (26 "Lithium").
# Именно trixie (Debian 13, glibc 2.41): готовый mediasoup-worker для ядра 7.x собран под glibc>=2.38,
# на bookworm (glibc 2.36) он не запустится и mediasoup будет собирать воркер из исходников.
# Переопределение в configs.json: "nodeImage" (для всех) или projects.N.<проект>.nodeImage (для одного проекта)
NODE_IMAGE=$(jq -r '.nodeImage // empty' "$CONFIG_FILE" 2>/dev/null)
if [ -z "$NODE_IMAGE" ]; then
    NODE_IMAGE="node:26-trixie"
fi
echo "Образ Node.js по умолчанию: $NODE_IMAGE"

. "$PROJECT_PATH_ROOT/scripts/docker-container-names.sh" || exit 1

# Локальный перехватчик почты Mailpit (блок "mailpit" в configs.json, запуск - run_docker_mailpit_dev.sh):
# run=1 - контейнер flow-ra_d-mailpit (172.18.0.10), forBackendL2=1 - письма backend_l2 уходят в него, а не на настоящий SMTP
# (подменяются только EMAIL_HOST/EMAIL_PORT, логин/пароль Mailpit принимает любые), uiPort - веб-интерфейс на 127.0.0.1
MAILPIT_HOST="d-mailpit"
MAILPIT_NAME="${FLOW_RA_CONTAINER_PREFIX}$MAILPIT_HOST"
MAILPIT_RUN=$(jq -r '.mailpit.run // 0' "$CONFIG_FILE" 2>/dev/null)
MAILPIT_FOR_L2=$(jq -r '.mailpit.forBackendL2 // 0' "$CONFIG_FILE" 2>/dev/null)
MAILPIT_UI_PORT=$(jq -r '.mailpit.uiPort // 8025' "$CONFIG_FILE" 2>/dev/null)

# Тестовый контроллер домена Samba AD (блок "ldap" в configs.json, запуск - run_docker_ldap_dev.sh):
# run=1 - контейнер flow-ra_d-ldap (172.18.0.9), forBackendL2=1 - при LDAP_RUN=1 в env backend_l2 вход в приложение через
# этот каталог (его адрес и учетные записи заменяют LDAP_* из env); LDAP_RUN не 1 - вход обычный
LDAP_NAME="${FLOW_RA_CONTAINER_PREFIX}d-ldap"
LDAP_RUN=$(jq -r '.ldap.run // 0' "$CONFIG_FILE" 2>/dev/null)
LDAP_FOR_L2=$(jq -r '.ldap.forBackendL2 // 0' "$CONFIG_FILE" 2>/dev/null)

aliasForD="r-chat";
networkName="nw-$aliasForD";
networkIpBeg="172.18.0.";
pwIp="${networkIpBeg}11";
RESTART_ONE_PROJECT_IP="";

currentIp=13;
pgName="${FLOW_RA_CONTAINER_PREFIX}d-pg"
RESOURCES_FILTER="$PROJECT_PATH_ROOT/scripts/docker-service-resources.jq"
if [[ "$ONLY_CHANGE_BRANCH" != 1 ]]; then
    RUNTIME_DIR=$(mktemp -d) || exit 1
    trap 'rm -rf -- "$RUNTIME_DIR"' EXIT
    if [[ "$RESTART_ONE_PROJECT" == 0 || "$RESTART_ONE_PROJECT" == backend_l2 ]]; then
        bash "$PROJECT_PATH_ROOT/scripts/database-env.sh" client "$CONFIG_FILE" > "$RUNTIME_DIR/pg-client.json" || exit 1
    fi
    if [[ "$RESTART_ONE_PROJECT" == 0 ]]; then
        PG_RESOURCES=$(jq -ce --arg project postgres -f "$RESOURCES_FILTER" "$CONFIG_FILE") || exit 1
        PG_CPUS=$(jq -er '.cpus' <<< "$PG_RESOURCES") || exit 1
        PG_MEMORY_MB=$(jq -er '.memoryMb' <<< "$PG_RESOURCES") || exit 1
        PG_WORK_MEM_MB=$(jq -er '.workMemMb' <<< "$PG_RESOURCES") || exit 1
        for oldName in d-redis d-pg d-mailpit d-ldap nginx-dev playwright "${PROJECT_NAMES[@]}"; do
            adopt_dev_container_name "$oldName" "$networkName" || exit 1
        done
        if docker container inspect "$pgName" >/dev/null 2>&1; then
            docker update --cpus "$PG_CPUS" -m "${PG_MEMORY_MB}m" --memory-swap "$((PG_MEMORY_MB * 2))m" "$pgName" >/dev/null || exit 1
        else
            postgres_env=$(bash "$PROJECT_PATH_ROOT/scripts/database-env.sh" postgres "$CONFIG_FILE") || exit 1
            jq -er -f "$PROJECT_PATH_ROOT/scripts/docker-env.jq" <<< "$postgres_env" > "$RUNTIME_DIR/postgres.env" || exit 1
        fi
    else
        adopt_dev_container_name "$RESTART_ONE_PROJECT" "$networkName" || exit 1
    fi
fi
if [ "$ONLY_CHANGE_BRANCH" != "1" ] && [ "$RESTART_ONE_PROJECT" == "0" ]; then
    # Удаляем сеть, только если она существует
    if docker network inspect "$networkName" >/dev/null 2>&1; then
        echo "Удаление старых членов сети $networkName..." 
        # Получаем список контейнеров, подключённых к сети, и отключаем их
        containers=$(docker network inspect "$networkName" --format '{{range .Containers}}{{.Name}} {{end}}')
        for container in $containers; do
            if [ -n "$container" ]; then
            docker network disconnect "$networkName" "$container" 2>/dev/null || true
            fi
        done
        # Теперь можно безопасно удалить сеть
        docker network rm "$networkName"
    else
        echo "Сеть $networkName не существует — пропускаем удаление."
    fi

    echo "Начало создания сети $networkName..."
    docker network create \
        --driver=bridge \
        --subnet="${networkIpBeg}0/16" \
        --gateway="${networkIpBeg}1" \
        --opt com.docker.network.bridge.name="br-${networkName}" \
        $networkName;
    if docker network inspect "$networkName" >/dev/null 2>&1; then    
        echo "Сеть $networkName создана"
    else
        echo "Ошибка: сеть $networkName не создана"
        exit 1
    fi    

    redisName="${FLOW_RA_CONTAINER_PREFIX}d-redis";
    redisData="redis-data";    
    redisIp="${networkIpBeg}${currentIp}";
    if ! docker volume ls -q | grep -w "^$redisData$" > /dev/null; then
        echo "Создание volume: $redisData"
        docker volume create "$redisData"
    else
        echo "Volume $redisData уже существует"
    fi
    if ! docker container inspect "$redisName" >/dev/null 2>&1; then
        echo "Получение образа redis..."    
        docker pull redis
        echo "Контейнер $redisName не найден. Запускаем новый контейнер.";
        docker run --name "$redisName" \
            --net "$networkName" --network-alias d-redis --ip "$redisIp" \
            --restart unless-stopped \
            -v "$redisData:/data" \
            -m 1000m --cpus 2 \
            -d redis;
    else
        echo "Контейнер $redisName уже существует.";
        docker network connect --alias d-redis --ip "$redisIp" "$networkName" "$redisName" || exit 1
        docker start "$redisName" >/dev/null || exit 1
    fi

    # Mailpit - до backend_l2: сеть только что пересоздана, контейнер создаётся заново (письма - в volume mailpit-data)
    if [ "$MAILPIT_RUN" == "1" ]; then
        CONFIG_FILE="$CONFIG_FILE" sh "$PROJECT_PATH_ROOT/run_docker_mailpit_dev.sh" || echo "Ошибка запуска Mailpit"
    elif docker container inspect "$MAILPIT_NAME" >/dev/null 2>&1; then
        echo "Mailpit выключен в configs.json (mailpit.run) - удаляем контейнер $MAILPIT_NAME..."
        docker stop "$MAILPIT_NAME" 2>/dev/null
        docker rm "$MAILPIT_NAME" 2>/dev/null
    fi

    # тестовый каталог LDAP - тоже до backend_l2: контейнер создаётся заново, домен и пользователи - в volume ldap-data
    if [ "$LDAP_RUN" == "1" ]; then
        CONFIG_FILE="$CONFIG_FILE" sh "$PROJECT_PATH_ROOT/run_docker_ldap_dev.sh" || echo "Ошибка запуска тестового каталога LDAP"
    elif docker container inspect "$LDAP_NAME" >/dev/null 2>&1; then
        echo "Тестовый каталог LDAP выключен в configs.json (ldap.run) - удаляем контейнер $LDAP_NAME..."
        docker stop "$LDAP_NAME" 2>/dev/null
        docker rm "$LDAP_NAME" 2>/dev/null
    fi
else
    if [ "$ONLY_CHANGE_BRANCH" == "1" ]; then
        echo "✓ Скрипт запущен в режиме только обновления веток"
    fi
    if [ "$RESTART_ONE_PROJECT" != "0" ] && [ "$ONLY_CHANGE_BRANCH" != "1" ]; then
        # Проверяем, подключён ли контейнер к сети
        restartContainer="${FLOW_RA_CONTAINER_PREFIX}$RESTART_ONE_PROJECT"
        RESTART_ONE_PROJECT_IP=$(docker container inspect \
            --format "{{with index .NetworkSettings.Networks \"$networkName\"}}{{.IPAddress}}{{end}}" "$restartContainer" 2>/dev/null)
        if [ -n "$RESTART_ONE_PROJECT_IP" ]; then
            # Сеть заранее не отключаем: docker stop ниже должен отправить TCP FIN/RST соседним контейнерам
            # (иначе backend_l2 остаётся на полуоткрытом сокете к старому backend_l1), а IP освободит docker rm.
            echo "Контейнер '$restartContainer' в сети '$networkName' (IP $RESTART_ONE_PROJECT_IP) — IP сохранится при пересоздании..."
        else
            echo "Контейнер '$restartContainer' не подключён к сети '$networkName'";
            # Получаем все IPv4-адреса контейнеров в сети (в формате 172.x.x.x/24)
            ip_list=$(docker network inspect "$networkName" \
                --format='{{range .Containers}}{{.IPv4Address}} {{end}}' 2>/dev/null)
            if [ -z "$ip_list" ]; then
                echo "Сеть '$networkName' не существует или пуста"
                exit 1
            fi
            max_last_octet=0
            for ip_with_mask in $ip_list; do
                # Убираем маску подсети: "172.18.0.5/16" → "172.18.0.5"
                ip="${ip_with_mask%/*}"                
                # Извлекаем последний октет
                last_octet="${ip##*.}"                
                # Проверяем, что это число
                if [[ "$last_octet" =~ ^[0-9]+$ ]]; then
                    if (( last_octet > max_last_octet )); then
                        max_last_octet=$last_octet
                    fi
                fi
            done
            ((max_last_octet++));
            RESTART_ONE_PROJECT_IP="${networkIpBeg}${max_last_octet}"
            #exit 1
        fi    
    fi
fi    

backL2Ip=""
# Цикл по массиву
for PROJECT_NAME in "${PROJECT_NAMES[@]}"; do
    containerName="${FLOW_RA_CONTAINER_PREFIX}$PROJECT_NAME"
    if [ "$RESTART_ONE_PROJECT" != "0" ] && [ "$RESTART_ONE_PROJECT" != "$PROJECT_NAME" ]; then
        continue
    fi
    echo "----------------------------------------"
    # Получаем конфигурацию проекта
    PROJECT_CONFIG=$(jq -r ".projects[] | .\"$PROJECT_NAME\" // empty" "$CONFIG_FILE" 2>/dev/null)

    if [ -z "$PROJECT_CONFIG" ] || [ "$PROJECT_CONFIG" = "null" ]; then
        echo "Ошибка: не удалось прочитать конфигурацию для проекта $PROJECT_NAME"
        continue
    fi

    RUN_FLAG=$(echo "$PROJECT_CONFIG" | jq -r '.run')

    echo "Обработка проекта: $PROJECT_NAME (run=$RUN_FLAG)"

    if [ "$RUN_FLAG" == "1" ]; then
        PROJECT_PATH="$PROJECT_PATH_ROOT/$PROJECT_NAME"        

        if [ "$ONLY_CHANGE_BRANCH" != "1" ]; then
            # 6) Создание Docker контейнера
            echo "Подготовка Docker для проекта $PROJECT_NAME..."

            # Проверяем существование проекта
            if [ -d "$PROJECT_PATH" ]; then
                # Получаем переменные окружения
                ENV_VARS=$(jq -c '(.env // {}) | del(.POSTGRES_PASSWORD)' <<< "$PROJECT_CONFIG") || exit 1
                PROJECT_RESOURCES=$(jq -c --arg project "$PROJECT_NAME" -f "$RESOURCES_FILTER" <<< "$PROJECT_CONFIG") || exit 1
                ENV_VARS=$(jq -c --argjson resources "$PROJECT_RESOURCES" '. + $resources.workers' <<< "$ENV_VARS") || exit 1
                cpusCount=$(jq -r '.cpus' <<< "$PROJECT_RESOURCES") || exit 1
                if [[ "$PROJECT_NAME" == backend_l2 ]]; then
                    ENV_VARS=$(jq -c --slurpfile pg "$RUNTIME_DIR/pg-client.json" '. + $pg[0]' <<< "$ENV_VARS") || exit 1
                fi
                DEBUG_PORT=$(echo "$PROJECT_CONFIG" | jq -r '.debugPort // "9229"')
                DEBUG_PORT_COUNT=$(echo "$PROJECT_CONFIG" | jq -r '.debugPortCount // "2"')
                NODE_IMAGE_PROJECT=$(echo "$PROJECT_CONFIG" | jq -r '.nodeImage // empty')
                NODE_IMAGE_PROJECT=${NODE_IMAGE_PROJECT:-$NODE_IMAGE}
                echo "Образ Node.js для $PROJECT_NAME: $NODE_IMAGE_PROJECT"
                if [[ "$PROJECT_NAME" = "frontend" ]]; then
                    ENV_VARS=$(jq -c --argjson env "$ENV_VARS" '$env + {FLOW_RA_PUBLIC_CONTACTS: ({contactTelegram,contactVk,contactEmail} | tojson)}' "$CONFIG_FILE") || exit 1
                    DEBUG_PORT=""    
                fi

                PROJECT_PATH_SD="$PROJECT_PATH/src-dev";
                if [ ! -d "$PROJECT_PATH_SD" ]; then
                    mkdir "$PROJECT_PATH_SD"
                fi

                NPM_CI_RUN_PROJECT=$NPM_CI_RUN
                # Зависимости лежат в корне проекта; пустой или незавершённый node_modules тоже требует установки
                if [ ! -d "$PROJECT_PATH/node_modules" ] || [ ! -f "$PROJECT_PATH/node_modules/.package-lock.json" ]; then
                    NPM_CI_RUN_PROJECT=1
                fi

                fileFlagNpmCiName=".npm-ci-done"
                fileFlagNpmCiPath="$PROJECT_PATH/$fileFlagNpmCiName"
                if [ "$NPM_CI_RUN_PROJECT" == "1" ] && [ -f "$fileFlagNpmCiPath" ]; then
                    rm -f "$fileFlagNpmCiPath"
                    echo "Файл успешно удален: $fileFlagNpmCiPath"
                fi

                # Получаем hosts из конфигурации проекта (массив строк)
                HOSTS_JSON=$(echo "$PROJECT_CONFIG" | jq -r '.hosts // "[]"')
                HOSTS_PARAMS=""
                # Если hosts не пустой массив, формируем параметры --add-host
                if [ "$HOSTS_JSON" != "[]" ] && [ "$HOSTS_JSON" != "null" ]; then
                    # Читаем массив hosts и преобразуем в параметры Docker
                    while IFS= read -r host; do
                        if [ -n "$host" ]; then
                            HOSTS_PARAMS="${HOSTS_PARAMS} --add-host=${host}:${networkIpBeg}1"
                        fi
                    done < <(echo "$HOSTS_JSON" | jq -r '.[]')
                    echo "Настроены хосты для проекта $PROJECT_NAME: $HOSTS_PARAMS"
                fi

                # Создаем файл с переменными окружения
                ENV_FILE="$RUNTIME_DIR/$PROJECT_NAME.env"
                echo "Создание файла переменных окружения: $ENV_FILE"
                # письма backend_l2 - в локальный Mailpit (mailpit.run=1 и mailpit.forBackendL2=1 в configs.json):
                # подменяются только адрес и порт SMTP, EMAIL_USER/EMAIL_PASS остаются (Mailpit принимает любые)
                if [[ "$PROJECT_NAME" = "backend_l2" ]] && [ "$MAILPIT_RUN" == "1" ] && [ "$MAILPIT_FOR_L2" == "1" ]; then
                    ENV_VARS=$(echo "$ENV_VARS" | jq --arg h "$MAILPIT_HOST" '.EMAIL_HOST=$h | .EMAIL_PORT=1025')
                    echo "Почта backend_l2 - в Mailpit ($MAILPIT_HOST:1025), письма: http://127.0.0.1:${MAILPIT_UI_PORT}"
                fi
                # вход backend_l2 - через тестовый каталог d-ldap (ldap.run=1 и ldap.forBackendL2=1 в configs.json,
                # LDAP_RUN=1 в env backend_l2): переменные LDAP_* формирует run_docker_ldap_dev.sh, они заменяют заданные в env
                if [[ "$PROJECT_NAME" = "backend_l2" ]] && [ "$LDAP_RUN" == "1" ] && [ "$LDAP_FOR_L2" == "1" ]; then
                    LDAP_ENV=$(CONFIG_FILE="$CONFIG_FILE" sh "$PROJECT_PATH_ROOT/run_docker_ldap_dev.sh" --env-l2)
                    if [ -n "$LDAP_ENV" ] && [ "$LDAP_ENV" != "{}" ]; then
                        ENV_VARS=$(echo "$ENV_VARS" | jq --argjson l "$LDAP_ENV" '. + $l')
                        echo "Вход backend_l2 - через тестовый каталог $LDAP_NAME (ldap://d-ldap:389)"
                    else
                        echo "Вход backend_l2 - обычный: в его env LDAP_RUN не 1 (каталог $LDAP_NAME запущен, но не используется)"
                    fi
                fi
                # Преобразуем JSON объект env в формат KEY=VALUE
                if [ "$ENV_VARS" != "{}" ] && [ "$ENV_VARS" != "null" ]; then
                    ENV_VARS=$(jq -r -f "$PROJECT_PATH_ROOT/scripts/docker-env.jq" <<< "$ENV_VARS") || exit 1
                    if [[ "$PROJECT_NAME" = "backend_l1" ]]; then
                        ENV_VARS="$ENV_VARS"$'\n'"CLIENT_IP=$networkIpBeg"
                    fi
                    printf '%s\n' "$ENV_VARS" > "$ENV_FILE" || exit 1
                else
                    # Создаем пустой файл, если переменных нет
                    echo "# Файл переменных окружения для $PROJECT_NAME" > "$ENV_FILE"
                    echo "У проекта $PROJECT_NAME нет переменных окружения"
                fi
                
                # Начинаем с базового содержимого
                DOCKERFILE_CONTENT="FROM $NODE_IMAGE_PROJECT
    ENV NODE_ENV=development
    WORKDIR /app" 
                cmdBeg="CMD [\"sh\", \"-c\", \"if [ \\\"$NPM_CI_RUN_PROJECT\\\" = \\\"1\\\" ] && [ ! -f \\\"/app/$fileFlagNpmCiName\\\" ]; then npm ci --legacy-peer-deps && touch /app/$fileFlagNpmCiName; fi;"                

                if [[ "$PROJECT_NAME" = "backend_l1" ]]; then
                    # mediasoup: при npm ci скачивается готовый mediasoup-worker под ядро хоста (kernel6/kernel7, нужен glibc>=2.38 для kernel7).
                    # Если готовый не подошёл - собирается из исходников, для этого нужен pip (gcc/make/python3 в образе node уже есть)
                    DOCKERFILE_CONTENT="$DOCKERFILE_CONTENT
    RUN apt-get update && apt-get install -y --no-install-recommends python3-pip && rm -rf /var/lib/apt/lists/*
    ENV PIP_BREAK_SYSTEM_PACKAGES=1"
                fi
                if [[ "$PROJECT_NAME" != "frontend" ]]; then
                    DOCKERFILE_CONTENT="$DOCKERFILE_CONTENT
    ENV DEBUG_PORT=$DEBUG_PORT
    EXPOSE $DEBUG_PORT
    $cmdBeg node --inspect=0.0.0.0:$DEBUG_PORT index.js\"]"
                else
                    DOCKERFILE_CONTENT="$DOCKERFILE_CONTENT
$cmdBeg npm start -- --port 3000 --host 0.0.0.0\"]"
                    #DOCKERFILE_CONTENT="$DOCKERFILE_CONTENT
    #CMD [\"sh\", \"-c\", \"npm update && npm start\"]"
                fi

                DOCKERFILE_DEST="$PROJECT_PATH_SD/Dockerfile"

                # Записываем в файл
                echo "$DOCKERFILE_CONTENT" > "$DOCKERFILE_DEST"
                echo "✓ Dockerfile создан для $PROJECT_NAME"

                # Собираем Docker образ (если есть Dockerfile)
                if [ -f "$DOCKERFILE_DEST" ]; then
                    echo "Сборка Docker образа для проекта $PROJECT_NAME..."
                    # Переходим в директорию проекта
                    cd "$PROJECT_PATH_SD" || continue
                    # Останавливаем и удаляем старый контейнер, если он существует
                    if docker container inspect "$containerName" >/dev/null 2>&1; then
                        echo "Остановка и удаление существующего контейнера $containerName..."
                        docker stop "$containerName" 2>/dev/null
                        docker rm "$containerName" 2>/dev/null
                    fi
                    # Удаляем старый образ, если он существует
                    if [ "$(docker images -q $PROJECT_NAME)" ]; then
                        echo "Удаление существующего образа $PROJECT_NAME..."
                        docker rmi "$PROJECT_NAME" 2>/dev/null
                    fi
                    # Собираем новый образ
                    echo "Сборка образа $PROJECT_NAME..."                
                    # --pull: всегда брать последний патч-релиз выбранной LTS-ветки node
                    docker build --pull -t "$PROJECT_NAME" .
                    if [ $? -eq 0 ]; then
                        # Запускаем контейнер
                        echo "Запуск контейнера $containerName..."
                        # Добавляем порт для отладки
                        # только на 127.0.0.1: инспектор node (--inspect) выполняет любой код,
                        # на всех интерфейсах хоста это удалённое выполнение кода для всей сети (отладчик VS Code подключается к 127.0.0.1)
                        PORT_PARAMS=""
                        if [ ! -z "$DEBUG_PORT" ] && [ "$DEBUG_PORT" != "null" ]; then
                            PORT_PARAMS="-p 127.0.0.1:$DEBUG_PORT:$DEBUG_PORT"
                        fi
                        for ((i = 1; i < DEBUG_PORT_COUNT; i++)); do
                            ((DEBUG_PORT++));
                            PORT_PARAMS="$PORT_PARAMS -p 127.0.0.1:$DEBUG_PORT:$DEBUG_PORT"
                        done
                        if [[ "$PROJECT_NAME" = "rvkp_api_public" ]]; then
                            ((DEBUG_PORT++));
                            PORT_PARAMS="$PORT_PARAMS -p $DEBUG_PORT:3777"
                        fi
                        if [[ "$PROJECT_NAME" = "backend_l1" ]]; then
                            #порты медиасервера mediasoup (WebRTC аудио/видео), браузеры подключаются к ним напрямую, минуя nginx:
                            #у каждого воркера свой порт RTC_PORT..RTC_PORT+RTC_WORKERS-1 (как в backend_l1/configs/configs.js)
                            rtcPort=$(grep -E '^RTC_PORT=' "$ENV_FILE" 2>/dev/null | tail -1 | cut -d= -f2)
                            rtcPort=${rtcPort:-44444}
                            rtcWorkers=$(jq -r '.workers.RTC_WORKERS' <<< "$PROJECT_RESOURCES") || exit 1
                            if [ "$rtcPort" != "0" ]; then
                                rtcPorts="$rtcPort"
                                if [ "$rtcWorkers" -gt 1 ]; then
                                    rtcPorts="$rtcPort-$((rtcPort+rtcWorkers-1))"
                                fi
                                PORT_PARAMS="$PORT_PARAMS -p $rtcPorts:$rtcPorts/udp -p $rtcPorts:$rtcPorts/tcp"
                            fi
                        fi
                        # Запускаем контейнер
                        ((currentIp++));
                        VOLUME_D="--mount type=bind,source=${PROJECT_PATH},target=/app"
                        opSize=2000;
                        if [[ "$PROJECT_NAME" = "backend_l1" ]]; then
                            #запас на случай сборки mediasoup-worker из исходников (если готовый бинарник не подошёл)
                            opSize=12000;
                        fi
                        if [[ "$PROJECT_NAME" = "frontend" ]]; then
                            opSize=6000;
                        fi
                        if [[ "$PROJECT_NAME" = "files" ]]; then
                            pathFilesMount=$(echo "$PROJECT_CONFIG" | jq -r '.pathFilesMount // empty')
                            pathFilesMount="${pathFilesMount:-$HOME}"
                            pathFilesMount="${pathFilesMount/#\~/$HOME}"
                            VOLUME_D="$VOLUME_D --mount type=bind,source=${pathFilesMount},target=/data/files"
                        fi
                        containerIp="${networkIpBeg}${currentIp}"
                        if [ "$RESTART_ONE_PROJECT" != "0" ]; then
                            containerIp=$RESTART_ONE_PROJECT_IP
                        fi
                        
                        if [[ "$PROJECT_NAME" = "backend_l2" ]]; then
                            backL2Ip=$containerIp;
                        fi    
                        docker run --name "$containerName" --network-alias "$PROJECT_NAME" \
                            --env NODE_OPTIONS= \
                            ${VOLUME_D:+$VOLUME_D} \
                            --net $networkName --ip $containerIp $HOSTS_PARAMS \
                            --restart unless-stopped \
                            -m ${opSize}m --cpus ${cpusCount} \
                            ${PORT_PARAMS:+$PORT_PARAMS} \
                            --env-file "$ENV_FILE" \
                            -d "$PROJECT_NAME";

                        if [ $? -eq 0 ]; then
                            echo "Контейнер $containerName успешно запущен"
                            # Показываем статус контейнера
                            echo "Статус контейнера:"
                            docker ps -f "name=^/$containerName$"
                        else
                            echo "Ошибка при запуске контейнера $containerName"
                        fi
                    else
                        echo "Ошибка при сборке Docker образа для $PROJECT_NAME"
                    fi
                    # Возвращаемся обратно
                    cd - > /dev/null || continue
                fi
            else
                echo "Директория проекта $PROJECT_NAME не найдена. Пропускаем..."
            fi
        fi        
    else
        # Останавливаем и удаляем старый контейнер, если он существует
        if docker container inspect "$containerName" >/dev/null 2>&1; then
            echo "Остановка и удаление существующего контейнера $containerName..."
            docker stop "$containerName" 2>/dev/null
            docker rm "$containerName" 2>/dev/null
        fi
        # Удаляем старый образ, если он существует
        if [ "$(docker images -q $PROJECT_NAME)" ]; then
            echo "Удаление существующего образа $PROJECT_NAME..."
            docker rmi "$PROJECT_NAME" 2>/dev/null
        fi
    fi
    echo "Проект $PROJECT_NAME обработан."
    echo "----------------------------------------"
done

if [ "$ONLY_CHANGE_BRANCH" != "1" ] && [ "$RESTART_ONE_PROJECT" == "0" ]; then
    ((currentIp++));
    pgIp="${networkIpBeg}${currentIp}";
    if [[ "$backL2Ip" = "" ]]; then
        echo "Не найден ip для backend_l2"
        exit 1
    fi
    if ! docker container inspect "$pgName" >/dev/null 2>&1; then
        pgData="d-pg_data";
        pgDir=$PROJECT_PATH_ROOT/backend_l2/sql/postgres;
        pgHba="pg_hba.conf";
        pgHbaTpl="${pgHba}.template"
        # Замена текста ip_cackend_l2 на значение переменной backL2Ip
        sed "s/ip_backend_l2/${backL2Ip}/; s/ip_host/${networkIpBeg}1/; s/ip_pw/${pwIp}/" $pgDir/$pgHbaTpl > $pgDir/$pgHba;
        chmod +x $pgDir/01_add_user_db.sh;
        chmod a+r $pgDir/02_createtable.sql;
        chmod a+r $pgDir/postgresql.conf;
        chmod a+r $pgDir/$pgHba;

        echo "Контейнер $pgName не найден. Запускаем новый контейнер.";
        if ! docker volume ls -q | grep -w "^$pgData$" > /dev/null; then
            echo "Создание volume: $pgData"
            docker volume create "$pgData"
        else
            echo "Volume $pgData уже существует"
        fi
        docker volume ls;
        docker build -t d-pg -f "${pgDir}/Dockerfile" "$pgDir";
        docker run --name "$pgName" \
            --net "$networkName" --network-alias d-pg --ip "$pgIp" \
            --restart unless-stopped \
            -m "${PG_MEMORY_MB}m" --cpus "$PG_CPUS" \
            -v $pgData:/var/lib/postgresql/data \
            -v $pgDir/01_add_user_db.sh:/docker-entrypoint-initdb.d/01_add_user_db.sh \
            -v $pgDir/02_createtable.sql:/tmp/02_createtable.sql:ro \
            -v $pgDir/postgresql.conf:/tmp/postgresql.conf:ro \
            -v $pgDir/$pgHba:/tmp/$pgHba:ro \
            -p 127.0.0.1:5435:5432 \
            --env-file "$RUNTIME_DIR/postgres.env" \
            -d d-pg;
    else
        echo "Контейнер $pgName уже существует.";
        docker network connect --alias d-pg --ip "$pgIp" "$networkName" "$pgName" || exit 1
        docker start "$pgName" >/dev/null || exit 1
        for ((i=0; i<30; i++)); do
            docker exec -u postgres "$pgName" sh -c 'pg_ctl status -D "${PGDATA:-/var/lib/postgresql/data}" >/dev/null 2>&1' && break
            sleep 1
        done
        # Обновляем work_mem напрямую в postgresql.conf и перезагружаем конфиг через SIGHUP (pg_ctl reload),
        # не открывая локальных подключений psql и не затрагивая pg_hba.conf.
        docker exec -u postgres "$pgName" sh -eu -c '
            pgdata="${PGDATA:-/var/lib/postgresql/data}"
            target="$1"
            conf="$pgdata/postgresql.conf"
            auto="$pgdata/postgresql.auto.conf"
            [ -f "$conf" ] || exit 0
            changed=0
            if [ -f "$auto" ] && grep -Eq "^[[:space:]]*work_mem[[:space:]]*=" "$auto"; then
                tmp_auto=$(mktemp "$pgdata/postgresql.auto.conf.XXXXXX")
                trap "rm -f -- \"$tmp_auto\"" EXIT
                awk "!/^[[:space:]]*work_mem[[:space:]]*=/" "$auto" > "$tmp_auto"
                chmod 0600 "$tmp_auto"
                mv "$tmp_auto" "$auto"
                trap - EXIT
                changed=1
            fi
            tmp_conf=$(mktemp "$pgdata/postgresql.conf.XXXXXX")
            trap "rm -f -- \"$tmp_conf\"" EXIT
            awk -v val="work_mem = ${target}MB" '\''
                /^[[:space:]]*work_mem[[:space:]]*=/ { if (!done) { print val; done=1 } next }
                !done && /^[[:space:]]*#[[:space:]]*work_mem[[:space:]]*=/ { print val; done=1; next }
                { print }
                END { if (!done) print val }
            '\'' "$conf" > "$tmp_conf"
            if ! cmp -s "$tmp_conf" "$conf"; then
                chmod 0600 "$tmp_conf"
                mv "$tmp_conf" "$conf"
                changed=1
            fi
            rm -f -- "$tmp_conf"
            trap - EXIT
            if [ "$changed" -eq 1 ]; then
                pg_ctl reload -D "$pgdata" >/dev/null
            fi
        ' sh "$PG_WORK_MEM_MB" || exit 1
    fi
fi

if [ "$ONLY_CHANGE_BRANCH" != "1" ] && [ "$RESTART_ONE_PROJECT" == "0" ]; then
    nginxName="${FLOW_RA_CONTAINER_PREFIX}nginx-dev"
    NGINX_CONF_DIR="${PROJECT_PATH_ROOT}/nginx-dev"
    sh "$NGINX_CONF_DIR/certs/gen_dev_certs.sh" || exit 1
    docker build -t nginx-dev "$NGINX_CONF_DIR" || exit 1
    if docker container inspect "$nginxName" >/dev/null 2>&1; then
        echo "Остановка и удаление существующего контейнера $nginxName..."
        docker stop "$nginxName" 2>/dev/null
        docker rm "$nginxName" 2>/dev/null
    fi
    echo "Запуск nginx для проксирования..."
    NGINX_IP="${networkIpBeg}12"
    # Запускаем nginx контейнер
    docker run \
        --restart unless-stopped \
        --name "$nginxName" \
        --net "$networkName" --network-alias nginx-dev --ip "$NGINX_IP" \
        --mount "type=bind,source=$NGINX_CONF_DIR/certs/selfsigned.crt,target=/etc/nginx/certs/selfsigned.crt,readonly" \
        --mount "type=bind,source=$NGINX_CONF_DIR/certs/selfsigned.key,target=/etc/nginx/certs/selfsigned.key,readonly" \
        -m 1000m --cpus 2 \
        -p 443:443 \
        -d nginx-dev
fi
