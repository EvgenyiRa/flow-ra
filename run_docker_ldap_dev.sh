#!/bin/sh
# Тестовый контроллер домена (Samba AD DC, образ ldap-dev/) для проверки входа по корпоративным учетным записям (LDAP)
# в разработке и автотестах. Запуск отдельно (сеть nw-r-chat уже создана run_docker_dev.sh) или из run_docker_dev.sh
# (configs.json ldap.run=1). Настройки - блок "ldap" в configs.json (см. configs_example.json):
#   run - контейнер; forBackendL2 - при LDAP_RUN=1 в env backend_l2 адрес и учетные записи LDAP_* заменяются
#   на этот каталог (LDAP_RUN не 1 - вход обычный при любом forBackendL2; после переключения backend_l2 нужно пересоздать);
#   realm, netbios - имя домена (смена пересоздаёт домен), adminPass - пароль Administrator;
#   saLogin/saPass - учетная запись сервиса ("" - без неё: bind пользователя по UPN), demoLogin/demoPass - демо-пользователь;
#   port/portTls - публикация 389/636 на 127.0.0.1 хоста (0 - не публиковать), privileged - 1, если не хватает SYS_ADMIN.
# Режимы:
#   sh run_docker_ldap_dev.sh             - (пере)создать контейнер flow-ra_d-ldap (домен хранится в volume ldap-data)
#   sh run_docker_ldap_dev.sh --env-l2    - JSON переменных LDAP_* для backend_l2
#                                           ({} - если выключены ldap.run, forBackendL2 или LDAP_RUN в env backend_l2)
#   sh run_docker_ldap_dev.sh --env-test  - то же и LDAP_TEST_* для автотестов (создание пользователей каталога по ldaps://)
# Только для разработки: простой bind по ldap:// без шифрования разрешён, пароли - в configs.json.

SCRIPT_DIR=$(cd "$(dirname "$0")" && pwd)
. "$SCRIPT_DIR/scripts/docker-container-names.sh" || exit 1
CURRENT_DIR=$(pwd)
CONFIG_FILE=${CONFIG_FILE:-"$CURRENT_DIR/configs.json"}

aliasForD="r-chat";
networkName="nw-$aliasForD";
networkIpBeg="172.18.0.";
# фиксированный адрес: .10 - mailpit, .11 - playwright, .12 - nginx, с .13 адреса по порядку раздаёт run_docker_dev.sh
ldapIp="${networkIpBeg}9";
ldapHost="d-ldap";
ldapName="${FLOW_RA_CONTAINER_PREFIX}$ldapHost";
ldapData="ldap-data";
ldapImage="ldap-dev";

if ! command -v jq >/dev/null 2>&1; then
    echo "jq не установлен. Установите!" >&2
    exit 1
fi
if [ ! -r "$CONFIG_FILE" ]; then
    echo "Файл $CONFIG_FILE не найден или недоступен для чтения" >&2
    exit 1
fi

# значение из configs.json; пустое или отсутствующее - значение по умолчанию
cfg() {
    val=$(jq -r "$1 // empty" "$CONFIG_FILE" 2>/dev/null)
    if [ -z "$val" ]; then
        val="$2"
    fi
    echo "$val"
}

# значение из configs.json, где "" - осознанно пустое (отключено), а отсутствие ключа - значение по умолчанию
cfgOpt() {
    jq -r --arg k "$1" --arg d "$2" 'if ((.ldap // {}) | has($k)) then ((.ldap[$k] // "") | tostring) else $d end' "$CONFIG_FILE" 2>/dev/null
}

LDAP_RUN=$(cfg '.ldap.run' '0')
LDAP_FOR_L2=$(cfg '.ldap.forBackendL2' '0')
# вход через домен включает только LDAP_RUN=1 в env backend_l2 (как и в самом backend_l2: +LDAP_RUN===1),
# forBackendL2 лишь подставляет этот каталог вместо заданных там LDAP_URL, LDAP_DOMAIN... ("1" - включен, иначе "0")
L2_LDAP_RUN=$(jq -r '[.projects[]? | objects | .backend_l2? | objects | .env? | objects | .LDAP_RUN? | select(. != null)]
    | (first // 0) | ((tostring | tonumber?) // 0) | if (. == 1) then "1" else "0" end' "$CONFIG_FILE" 2>/dev/null)
if [ -z "$L2_LDAP_RUN" ]; then
    L2_LDAP_RUN="0"
fi
LDAP_REALM=$(cfg '.ldap.realm' 'corp.local' | tr '[:upper:]' '[:lower:]')
LDAP_NETBIOS=$(cfg '.ldap.netbios' 'CORP' | tr '[:lower:]' '[:upper:]')
LDAP_ADMIN_PASS=$(cfg '.ldap.adminPass' 'Adm1n-Dev-Pass')
LDAP_SA_LOGIN=$(cfgOpt 'saLogin' 'svc_ldap')
LDAP_SA_PASS=$(cfgOpt 'saPass' 'Svc-Ldap-Pass1')
LDAP_DEMO_LOGIN=$(cfgOpt 'demoLogin' 'ivanov')
LDAP_DEMO_PASS=$(cfgOpt 'demoPass' 'Demo-Pass1')
LDAP_PORT=$(cfg '.ldap.port' '10389')
LDAP_PORT_TLS=$(cfg '.ldap.portTls' '10636')
LDAP_PRIVILEGED=$(cfg '.ldap.privileged' '0')
# база поиска из имени домена: corp.local -> DC=corp,DC=local
BASE_DN=$(echo "$LDAP_REALM" | sed 's/^/DC=/; s/\./,DC=/g')

# переменные окружения для backend_l2 (и автотестов) - JSON для слияния с env из configs.json
envJson() {
    if [ "$LDAP_RUN" != "1" ] || [ "$LDAP_FOR_L2" != "1" ] || [ "$L2_LDAP_RUN" != "1" ]; then
        echo '{}'
        return
    fi
    jq -nc \
        --arg url "ldap://${ldapHost}:389" \
        --arg domain "$LDAP_REALM" \
        --arg base "$BASE_DN" \
        --arg sa "$LDAP_SA_LOGIN" \
        --arg saPass "$LDAP_SA_PASS" \
        --arg test "$1" \
        --arg testUrl "ldaps://${ldapHost}:636" \
        --arg testAdmin "Administrator@${LDAP_REALM}" \
        --arg testPass "$LDAP_ADMIN_PASS" \
        --arg testUsers "CN=Users,${BASE_DN}" \
        '{LDAP_RUN:1, LDAP_URL:$url, LDAP_DOMAIN:$domain, LDAP_URL_ATTR:$base,
          LDAP_SA_LOGIN:$sa, LDAP_SA_PASS:(if ($sa=="") then "" else $saPass end)}
         + (if ($test=="1") then {LDAP_TEST_URL:$testUrl, LDAP_TEST_ADMIN_LOGIN:$testAdmin,
                                 LDAP_TEST_ADMIN_PASS:$testPass, LDAP_TEST_USERS_DN:$testUsers} else {} end)'
}

if [ "$1" = "--env-l2" ]; then
    envJson 0
    exit 0
fi
if [ "$1" = "--env-test" ]; then
    envJson 1
    exit 0
fi

# проверка настроек: ошибки видны сразу, а не по логам контейнера
if ! echo "$LDAP_REALM" | grep -Eq '^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$'; then
    echo "ldap.realm \"$LDAP_REALM\": нужно DNS-имя домена с точкой, например corp.local"
    exit 1
fi
if ! echo "$LDAP_NETBIOS" | grep -Eq '^[A-Z0-9][A-Z0-9-]{0,14}$'; then
    echo "ldap.netbios \"$LDAP_NETBIOS\": 1-15 латинских букв, цифр или дефисов, без точек"
    exit 1
fi
if [ -n "$LDAP_SA_LOGIN" ] && [ -z "$LDAP_SA_PASS" ]; then
    echo "ldap.saLogin задан без ldap.saPass"
    exit 1
fi
if [ -n "$LDAP_DEMO_LOGIN" ] && [ -z "$LDAP_DEMO_PASS" ]; then
    echo "ldap.demoLogin задан без ldap.demoPass"
    exit 1
fi

if ! docker network inspect "$networkName" >/dev/null 2>&1; then
    echo "Сеть $networkName не найдена: сначала запустите run_docker_dev.sh"
    exit 1
fi

adopt_dev_container_name "$ldapHost" "$networkName" || exit 1
if docker container inspect "$ldapName" >/dev/null 2>&1; then
    echo "Остановка и удаление существующего контейнера $ldapName..."
    docker stop "$ldapName" >/dev/null 2>&1
    docker rm "$ldapName" >/dev/null 2>&1
fi

echo "Сборка образа $ldapImage..."
docker build -t "$ldapImage" "$SCRIPT_DIR/ldap-dev" || exit 1

# домен (база, smb.conf, ключи TLS) хранится в volume - не пропадает при пересоздании контейнера;
# с нуля: docker volume rm ldap-data
if ! docker volume ls -q | grep -qx "$ldapData"; then
    echo "Создание volume: $ldapData"
    docker volume create "$ldapData" >/dev/null
fi

PORT_PARAMS=""
if [ "$LDAP_PORT" != "0" ]; then
    PORT_PARAMS="-p 127.0.0.1:${LDAP_PORT}:389"
fi
if [ "$LDAP_PORT_TLS" != "0" ]; then
    PORT_PARAMS="$PORT_PARAMS -p 127.0.0.1:${LDAP_PORT_TLS}:636"
fi
# SYS_ADMIN: Samba хранит права sysvol в xattr security.NTACL; не хватает (userns-remap и т.п.) - ldap.privileged=1
CAP_PARAMS="--cap-add SYS_ADMIN"
if [ "$LDAP_PRIVILEGED" = "1" ]; then
    CAP_PARAMS="--privileged"
fi

echo "Запуск $ldapName: $ldapIp, домен $LDAP_REALM ($LDAP_NETBIOS), база поиска $BASE_DN"
docker run --name "$ldapName" \
    --hostname "dc.${LDAP_REALM}" \
    --net "$networkName" --network-alias "$ldapHost" --ip "$ldapIp" \
    --restart unless-stopped \
    -m 1000m --cpus 2 \
    $CAP_PARAMS \
    -v "${ldapData}:/data" \
    -e LDAP_REALM="$LDAP_REALM" \
    -e LDAP_NETBIOS="$LDAP_NETBIOS" \
    -e LDAP_ADMIN_PASS="$LDAP_ADMIN_PASS" \
    -e LDAP_SA_LOGIN="$LDAP_SA_LOGIN" \
    -e LDAP_SA_PASS="$LDAP_SA_PASS" \
    -e LDAP_DEMO_LOGIN="$LDAP_DEMO_LOGIN" \
    -e LDAP_DEMO_PASS="$LDAP_DEMO_PASS" \
    $PORT_PARAMS \
    -d "$ldapImage"
if [ $? -ne 0 ]; then
    echo "Ошибка запуска контейнера $ldapName"
    exit 1
fi

# готовность: анонимный запрос rootDSE. Первый запуск создаёт домен - до пары минут
echo "Ожидание готовности $ldapName..."
i=0
while [ $i -lt 90 ]; do
    if docker exec "$ldapName" ldapsearch -x -H ldap://127.0.0.1 -b "" -s base -LLL dn >/dev/null 2>&1; then
        echo "Контейнер $ldapName запущен: ldap://${ldapHost}:389 и ldaps://${ldapHost}:636 в сети $networkName"
        if [ "$LDAP_PORT" != "0" ]; then
            echo "  с хоста: ldap://127.0.0.1:${LDAP_PORT} (Administrator@${LDAP_REALM})"
        fi
        if [ -n "$LDAP_DEMO_LOGIN" ]; then
            echo "  демо-пользователь для входа в приложение: ${LDAP_DEMO_LOGIN} (пароль - ldap.demoPass)"
        fi
        if [ "$LDAP_FOR_L2" != "1" ]; then
            echo "  ldap.forBackendL2 выключен: backend_l2 этот каталог не использует"
        elif [ "$L2_LDAP_RUN" != "1" ]; then
            echo "  в env backend_l2 LDAP_RUN не 1: вход в приложение обычный, этот каталог не используется"
        fi
        exit 0
    fi
    if [ "$(docker inspect -f '{{.State.Running}}' "$ldapName" 2>/dev/null)" != "true" ]; then
        echo "Контейнер $ldapName остановился, журнал:"
        docker logs --tail 40 "$ldapName"
        exit 1
    fi
    sleep 2
    i=$((i+1))
done
echo "Контейнер $ldapName не ответил за 3 минуты, журнал: docker logs $ldapName"
exit 1
