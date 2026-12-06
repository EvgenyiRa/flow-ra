# Тестовый контроллер домена (Samba AD DC) для разработки и автотестов входа через LDAP:
# те же атрибуты и ответы, что у Active Directory (sAMAccountName, userPrincipalName, "Who am I?", коды ошибок bind "data 52e/533/...").
# Запуск - run_docker_ldap_dev.sh (или run_docker_dev.sh при ldap.run=1 в configs.json). Только для разработки:
# простой bind по ldap:// без шифрования разрешён (ldap server require strong auth = no)
FROM debian:trixie-slim

ENV DEBIAN_FRONTEND=noninteractive \
    LANG=C.UTF-8

# samba-ad-dc - контроллер домена, ldap-utils - ldapsearch для проверки готовности, tini - PID 1 (сигналы, зомби)
RUN apt-get update && \
    apt-get install -y --no-install-recommends \
        samba \
        samba-ad-dc \
        samba-ad-provision \
        winbind \
        ldb-tools \
        ldap-utils \
        tini \
    && rm -rf /var/lib/apt/lists/* \
    && rm -f /etc/samba/smb.conf

COPY entrypoint.sh /usr/local/bin/ldap-dev-entrypoint.sh
RUN chmod +x /usr/local/bin/ldap-dev-entrypoint.sh

# база домена, smb.conf и ключи TLS (создаются при первом запуске) - в volume
VOLUME /data
EXPOSE 389 636

ENTRYPOINT ["/usr/bin/tini", "--", "/usr/local/bin/ldap-dev-entrypoint.sh"]
