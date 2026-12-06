#!/bin/sh
# Тестовый контроллер домена (Samba AD DC) для разработки.
# Первый запуск (или смена имени домена в configs.json): создание домена в /data/samba (volume).
# Каждый запуск: smb.conf, пароли администратора, учетной записи сервиса и демо-пользователя - из переменных окружения
# (run_docker_ldap_dev.sh берёт их из блока "ldap" configs.json), затем samba на переднем плане
set -e

DATA=/data/samba
CONF="$DATA/etc/smb.conf"
STAMP="$DATA/.provisioned"
REALM=$(echo "${LDAP_REALM:-corp.local}" | tr '[:lower:]' '[:upper:]')
REALM_LOWER=$(echo "$REALM" | tr '[:upper:]' '[:lower:]')
NETBIOS=$(echo "${LDAP_NETBIOS:-CORP}" | tr '[:lower:]' '[:upper:]')

if [ -z "$LDAP_ADMIN_PASS" ]; then
    echo "LDAP dev: не задан LDAP_ADMIN_PASS (configs.json ldap.adminPass)"
    exit 1
fi

if [ -f "$STAMP" ] && [ "$(cat "$STAMP")" != "$REALM $NETBIOS" ]; then
    echo "LDAP dev: имя домена изменено ($(cat "$STAMP") -> $REALM $NETBIOS) - домен создаётся заново, прежние пользователи каталога удаляются"
    rm -rf "$DATA"
fi

if [ ! -f "$STAMP" ]; then
    echo "LDAP dev: создание домена $REALM ($NETBIOS)..."
    rm -rf "$DATA"
    mkdir -p "$DATA"
    rm -f /etc/samba/smb.conf
    # DNS домена не нужен (клиенты обращаются по адресу контейнера), имя контроллера - dc
    samba-tool domain provision \
        --targetdir="$DATA" \
        --realm="$REALM" \
        --domain="$NETBIOS" \
        --server-role=dc \
        --dns-backend=NONE \
        --host-name=dc \
        --adminpass="$LDAP_ADMIN_PASS" \
        --option="ldap server require strong auth = no"
    # пароли тестовых пользователей: без требований сложности, истории и срока действия
    samba-tool domain passwordsettings set -s "$CONF" \
        --complexity=off --history-length=0 --min-pwd-age=0 --max-pwd-age=0
    echo "$REALM $NETBIOS" > "$STAMP"
fi

ln -sf "$CONF" /etc/samba/smb.conf
if [ -f "$DATA/private/krb5.conf" ]; then
    cp "$DATA/private/krb5.conf" /etc/krb5.conf
fi

# только для разработки: простой bind по ldap:// без TLS (backend_l2 подключается к ldap://d-ldap:389).
# Пароли через LDAP Samba меняет только по защищённому соединению - автотесты создают пользователей по ldaps://
if ! grep -qi '^[[:space:]]*ldap server require strong auth' "$CONF"; then
    sed -i '/^\[global\]/a\    ldap server require strong auth = no' "$CONF"
fi

# учетная запись: создаётся, если её нет; пароль - всегда из переменных окружения (смена в configs.json применяется при перезапуске)
ensure_user() {
    login="$1"
    pass="$2"
    shift 2
    if samba-tool user show "$login" -s "$CONF" >/dev/null 2>&1; then
        samba-tool user setpassword "$login" --newpassword="$pass" -s "$CONF" >/dev/null
    else
        samba-tool user create "$login" "$pass" --use-username-as-cn -s "$CONF" "$@"
    fi
}

samba-tool user setpassword Administrator --newpassword="$LDAP_ADMIN_PASS" -s "$CONF" >/dev/null

if [ -n "$LDAP_SA_LOGIN" ]; then
    ensure_user "$LDAP_SA_LOGIN" "$LDAP_SA_PASS" --description="Учетная запись сервиса backend_l2: поиск пользователей"
fi

if [ -n "$LDAP_DEMO_LOGIN" ]; then
    ensure_user "$LDAP_DEMO_LOGIN" "$LDAP_DEMO_PASS" \
        --given-name="Иван" --surname="Иванов" --mail-address="${LDAP_DEMO_LOGIN}@${REALM_LOWER}"
fi

echo "LDAP dev: домен $REALM ($NETBIOS), база поиска $(echo "$REALM_LOWER" | sed 's/^/DC=/; s/\./,DC=/g')"
# -i (interactive) не подходит: samba завершается при закрытом stdin, а у контейнера он закрыт
exec samba --foreground --no-process-group --debug-stdout -s "$CONF"
