# Резервное копирование Flow-ra и HestiaCP с отдельного ПК

ПК с Linux инициирует все подключения по SSH. Ключа от ПК на сервере нет. Один успешный запуск создаёт один каталог в `~/server-backups/snapshots/`. Ссылка `latest` указывает на последний проверенный комплект. По умолчанию на ПК хранятся снимки за 14 суток и как минимум два последних успешных снимка.

| Что сохраняем | Где искать в снимке |
|---|---|
| База Flow-ra из `flow-ra_prod-pg` | `flowra.dump`, поток `pg_dump -Fc` без промежуточного файла на сервере |
| Сайты и почта `dockerapps`, включая `private/configs.json`, SSL и DKIM при их наличии | `hestia/dockerapps.*.tar` |
| Сайты, почта и зарегистрированные базы MySQL/MariaDB пользователя `hadmin` | `hestia/hadmin.*.tar` и список ожидаемых БД `mysql.txt` |
| Вложения из `files.pathFilesMount` | `files/`, неизменившиеся файлы разделяют место с предыдущим снимком |
| Netplan, профили NetworkManager `isp-eth` и `isp-l2tp`, настройки NetworkManager, PPP-хуки и `l2tp-watchdog` | `sysconf.tar`, пути к профилям в `network-profiles.txt` |
| Интерфейсы и MTU, маршруты, DNS, версии сетевых пакетов и состояния служб | `network/` внутри `sysconf.tar` |
| Шаблоны Nginx, настройки Docker, Fail2ban и файрвола HestiaCP | `sysconf.tar` и перечень `sysconf.txt` |
| Контрольные суммы содержимого | `SHA256SUMS` |

**Границы восстановления.** Сохраняются данные приложения, двух пользователей панели и постоянные настройки сети для [L2TP без IPsec](l2tp_ubuntu_server_26.md). ОС, пакеты, доступ администратора, Docker и HestiaCP устанавливаются заново. Активный туннель, динамические маршруты и правила, добавленные только в память, после перезагрузки придётся создать заново. Redis стартует с чистым томом, активные сессии и коды 2FA утрачиваются.

**В архиве могут быть пароли провайдера и Wi-Fi**, включая данные других профилей из тех же каталогов. Доступ к ним получит владелец ключа `backuppull`. Храните снимки и носитель для аварийного восстановления в зашифрованном виде. Сохраните отдельно в менеджере паролей логин и пароль L2TP, доступ к DNS, ключам шифрования и репозиторию. Секреты, которые хранятся только в пользовательской связке ключей, в архив не попадут.

Дамп БД и копирование файлов происходят последовательно. При работающем сервисе между ними могут добавиться или исчезнуть вложения. Перед плановым переносом закройте внешний доступ, дождитесь окончания загрузок и остановите `backend_l1`, `backend_l2` и `files` на время финальной копии, оставив PostgreSQL запущенным. В обычном ночном режиме учитывайте и [фоновую очистку вложений](files/services/cleanupUserFiles.js). Для защиты от потери ПК периодически сохраняйте проверенный комплект ещё и на отключаемый зашифрованный носитель.

## 1. Подготовьте сервер и ПК

Примеры для Ubuntu/Debian с Bash, GNU tar и systemd. Замените `example.com` и `SERVER_IP` во всех примерах. Предполагаются пользователи HestiaCP `dockerapps` и `hadmin`, минимум одна база MySQL у `hadmin` и [стандартная установка проекта](README.md#добавление-сайта-запуск-flow-ra-и-настройка-nginx-в-hestiacp).

**На сервере**, из обычной административной сессии с `sudo`, проверьте пути и запишите отпечаток ключа SSH.

```bash
sudo apt install -y rsync python3 acl jq util-linux iproute2
test -x /bin/dash && /usr/bin/rrsync -help
sudo ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub
sudo jq -r '.projects[] | .files.pathFilesMount // empty' /home/dockerapps/web/example.com/private/configs.json
sudo docker inspect -f '{{range .Mounts}}{{if eq .Destination "/data/files"}}{{.Source}}{{end}}{{end}}' flow-ra_prod-files
sudo /usr/local/hestia/bin/v-list-databases hadmin
sudo grep -E '^(BACKUP_SYSTEM|BACKUP)=' /usr/local/hestia/conf/hestia.conf
sudo nmcli -f NAME,UUID,TYPE,DEVICE connection show
sudo nmcli -g connection.secondaries connection show id isp-eth
systemctl is-enabled l2tp-watchdog.timer
systemctl is-active l2tp-watchdog.timer
```

Оба пути к вложениям должны совпадать с `/home/dockerapps/data/example.com/files`. Если используете другой путь, измените ACL, команду `rrsync` и место восстановления. Проверьте, что `files/` содержит обычные файлы и каталоги без символьных ссылок. На сервере нужен актуальный пакет `rsync` с работающим `/usr/bin/rrsync`. В Ubuntu скрипт `rrsync` использует Python 3.

Сверьте UUID профиля `isp-l2tp` с `connection.secondaries` у `isp-eth`. Для автоматического переподключения по инструкции проекта таймер должен быть `enabled` и `active`. [Netplan](https://netplan.readthedocs.io/en/stable/netplan-everywhere/) может сохранять профили в `/etc/netplan/90-NM-*.yaml`, а [NetworkManager](https://networkmanager.pages.freedesktop.org/NetworkManager/NetworkManager/nm-settings-keyfile.html) — в `/etc/NetworkManager/system-connections/`. Копируем оба каталога при наличии. Временные файлы из `/run/NetworkManager/` для восстановления не используем.

Если предыдущая версия бэкапа уже работает с пятью разрешёнными командами, обновите **серверный скрипт из шага 2 и скрипт ПК из шага 3** между запусками, затем выполните ручную проверку. Команда `sysconf` уже разрешена. Ключ, правила SSH и `sudoers` менять не нужно. Старые снимки сетевые профили не содержат.

В HestiaCP проверьте следующие настройки.

1. Включите локальное хранилище `local`, проверьте каталог `/backup` и место для двух свежих архивов и временных файлов. В пакетах пользователей задайте хранение 1–2 локальных архивов. Разнесите по времени встроенный бэкап панели и запуск с ПК.
2. Для `dockerapps` откройте **Backups → Backup Exclusion → Edit backup exclusions → User Directories**. Добавьте `data`, только если весь `/home/dockerapps/data` отведён под эти вложения. Иначе сначала организуйте копирование остальных данных этого каталога. Не исключайте домен, `private` или почту.
3. Убедитесь, что нужные БД `hadmin` зарегистрированы в HestiaCP и не исключены из бэкапа. Внешние БД требуют отдельного задания. [Как HestiaCP формирует архив](https://github.com/hestiacp/hestiacp/blob/release/bin/v-backup-user).

**На ПК** используйте отдельную учётную запись или закрытый домашний каталог на зашифрованном диске. Файловая система должна поддерживать жёсткие ссылки. Нужен `pg_restore` версии 16 или новее для [PostgreSQL проекта](backend_l2/sql/postgres/Dockerfile). Если в вашем дистрибутиве метапакет ставит старую версию, установите клиент PostgreSQL 16 отдельно.

```bash
sudo apt install -y openssh-client rsync postgresql-client jq zstd gzip tar util-linux
pg_restore --version
umask 077
mkdir -p ~/.ssh ~/bin ~/server-backups
chmod 700 ~/.ssh ~/server-backups
ssh-keygen -t ed25519 -N '' -f ~/.ssh/id_ed25519_server_backup -C flow-ra-backup
cat ~/.ssh/id_ed25519_server_backup.pub
```

Парольная фраза опущена для запуска без оператора. Не перезаписывайте существующий ключ. Закрытый ключ остаётся на ПК. Добавьте в начало `~/.ssh/config`, при необходимости укажите другой порт.

```sshconfig
Host flow-ra-backup
  HostName SERVER_IP
  Port 22
  User backuppull
  IdentityFile ~/.ssh/id_ed25519_server_backup
  IdentitiesOnly yes
  StrictHostKeyChecking yes
  ConnectTimeout 20
  ServerAliveInterval 30
  ServerAliveCountMax 4
  RequestTTY no
```

## 2. Ограничьте доступ на сервере

**При переходе со старой схемы** остановите старый таймер на ПК (`systemctl --user disable --now server-backup.timer`) и дождитесь завершения службы. Сохраните старые копии отдельно. Через `sudo visudo -f /etc/sudoers.d/pull-backup` уберите все прежние разрешения для `backuppull`, особенно `/usr/bin/rsync --server --sender *`. [Маска в аргументах sudoers](https://man7.org/linux/man-pages/man5/sudoers.5.html) допускает произвольные пути. Отзовите старый ключ и убедитесь, что у пользователя нет других сеансов и дополнительных прав.

Для новой установки выполните на сервере первую команду. Для уже созданного пользователя вместо неё выполните `sudo usermod -s /bin/dash -d /var/lib/backuppull backuppull`. Парольный вход этому пользователю не нужен.

```bash
sudo useradd -M -U -d /var/lib/backuppull -s /bin/dash backuppull
sudo install -d -m 755 -o root -g root /var/lib/backuppull /etc/ssh/authorized_keys
id backuppull
sudoedit /etc/ssh/authorized_keys/backuppull
```

Вставьте одну строку, заменив пример публичным ключом с ПК. Оставьте префикс `restrict`. Пользователь не должен входить в `docker`, `sudo` или группу владельца сайта.

```text
restrict ssh-ed25519 AAAA... flow-ra-backup
```

Дайте доступ на проход к каталогу и чтение вложений, включая будущие файлы. Применяйте ACL только к проверенным путям. Если на них уже есть ACL, проверьте маски прав через `getfacl` до и после изменения.

```bash
sudo chown root:root /etc/ssh/authorized_keys/backuppull
sudo chmod 644 /etc/ssh/authorized_keys/backuppull
FILES=/home/dockerapps/data/example.com/files
sudo setfacl -m u:backuppull:--x /home/dockerapps /home/dockerapps/data /home/dockerapps/data/example.com
sudo setfacl -R -P -m u:backuppull:rX "$FILES"
sudo find "$FILES" -type d -exec setfacl -m d:u:backuppull:rx {} +
sudo -u backuppull find "$FILES" -type f ! -readable -print
```

Последняя команда должна завершиться без вывода и ошибок. Если файлы перемещаются извне или приложение меняет права, проверяйте доступ повторно. Для копирования применяется [rrsync -ro](https://download.samba.org/pub/rsync/rrsync.1) от `backuppull`. Все привилегированные операции перечислены отдельно.

### Серверный скрипт с фиксированными операциями

Создайте через `sudoedit /usr/local/sbin/flow-ra-backup`. Каталог и оба серверных скрипта должны принадлежать root и быть недоступны другим пользователям для записи. Для нестандартного расположения архивов измените `BACKUP`.

```bash
#!/bin/bash
set -euo pipefail
umask 077
export PATH=/usr/sbin:/usr/bin:/sbin:/bin
cd /
BACKUP=/backup
BIN=/usr/local/hestia/bin
[[ $# == 1 ]] || exit 64
exec 9>/run/flow-ra-backup.lock
flock -n 9 || { echo 'На сервере уже идёт копирование' >&2; exit 1; }

case "$1" in
  pg)
    exec docker exec -u postgres flow-ra_prod-pg \
      sh -ec 'exec pg_dump -U postgres -Fc -d "${PG_DB:?}"'
    ;;
  dockerapps|hadmin)
    user=$1
    marker=$(mktemp "$BACKUP/.flow-ra-start.XXXXXXXX")
    trap 'rm -f -- "$marker"' EXIT
    "$BIN/v-backup-user" "$user" no >&2
    fresh=()
    for file in "$BACKUP/$user".*.tar; do
      [[ -f "$file" && ! -L "$file" && -s "$file" && "$file" -nt "$marker" ]] || continue
      fresh+=("$file")
    done
    (( ${#fresh[@]} == 1 )) || { echo "Нет единственного нового архива $user" >&2; exit 1; }
    # Сначала имя одной строкой, затем сам архив. Журнал идёт в stderr.
    printf '%s\n' "${fresh[0]##*/}"
    cat -- "${fresh[0]}"
    ;;
  mysql)
    "$BIN/v-list-databases" hadmin json |
      jq -er 'to_entries[] | select(.value.TYPE == "mysql") | .key'
    ;;
  sysconf)
    export LC_ALL=C
    nginx=usr/local/hestia/data/templates/web/nginx
    paths=("$nginx/flow-ra.tpl" "$nginx/flow-ra.stpl")
    for path in "${paths[@]}"; do
      [[ -s "$path" && ! -L "$path" ]] || { echo "Проверьте /$path" >&2; exit 1; }
    done
    for path in etc/docker/daemon.json etc/fail2ban/jail.d etc/ppp/ip-up.d usr/local/hestia/data/firewall \
      etc/netplan etc/NetworkManager/{NetworkManager.conf,conf.d,system-connections} \
      etc/systemd/system/l2tp-watchdog.{service,timer}; do
      if [[ -e "$path" ]]; then paths+=("$path"); else echo "Пропущен /$path" >&2; fi
    done
    for path in etc/systemd/system/l2tp-watchdog.{service,timer}.d; do
      if [[ -d "$path" ]]; then paths+=("$path"); fi
    done

    # Временные файлы содержат только диагностику. Профили читаются tar напрямую.
    tmp=$(mktemp -d /run/flow-ra-network.XXXXXXXX)
    trap 'rm -rf -- "$tmp"' EXIT
    mkdir "$tmp/network"
    if command -v nmcli >/dev/null && systemctl is-active --quiet NetworkManager.service; then
      nmcli -t -f UUID,TYPE,NAME connection show > "$tmp/network/connections.txt"
    fi
    {
      date -u
      ip -o link show
      ip -br address show
      ip -4 route show table all
      ip -6 route show table all || echo 'Маршруты IPv6 недоступны'
      ip -4 rule show
      ip -6 rule show || echo 'Правила IPv6 недоступны'
      if [[ -f "$tmp/network/connections.txt" ]]; then
        nmcli -f NAME,UUID,TYPE,DEVICE connection show --active
        nmcli -f GENERAL.DEVICE,IP4.DNS,IP6.DNS device show
      fi
      if ! command -v resolvectl >/dev/null || ! resolvectl status; then
        grep -E '^(nameserver|search|domain)[[:space:]]' /etc/resolv.conf || true
      fi
      dpkg-query -W -f='${binary:Package}\t${Version}\t${db:Status-Status}\n' |
        awk '$1 ~ /^(network-manager|network-manager-l2tp|netplan[.]io|ppp|xl2tpd|go-l2tp|iproute2|systemd-resolved)$/'
      dpkg-divert --list /usr/sbin/kl2tpd
      for unit in NetworkManager.service systemd-networkd.{service,socket} systemd-resolved.service \
        xl2tpd.service l2tp-watchdog.{service,timer}; do
        echo "[$unit]"
        systemctl show -p LoadState -p UnitFileState -p ActiveState "$unit" || echo 'Статус недоступен'
      done
    } > "$tmp/network/state.txt"
    tar -cf - "${paths[@]}" -C "$tmp" network
    ;;
  *) exit 64 ;;
esac
```

Дамп использует `PG_DB` из [production-скрипта](run_docker_prod.sh) и локальный сокет с [правилом local trust](backend_l2/sql/postgres/pg_hba.prod.conf). Пароль в аргументы процесса не попадает. Если вы меняли аутентификацию PostgreSQL, настройте доступ внутри контейнера, сохранив свои ограничения.

### Команда, принудительно выполняемая при входе по SSH

Создайте через `sudoedit /usr/local/sbin/flow-ra-backup-ssh`. Входную строку нельзя передавать в `eval` или `sh -c`.

```sh
#!/bin/dash
set -eu
case "${SSH_ORIGINAL_COMMAND-}" in
  ping) echo flow-ra-backup ;;
  pg|dockerapps|hadmin|mysql|sysconf)
    exec /usr/bin/sudo -n -- /usr/local/sbin/flow-ra-backup "$SSH_ORIGINAL_COMMAND" </dev/null ;;
  'rsync --server --sender '*)
    exec /usr/bin/rrsync -ro /home/dockerapps/data/example.com/files ;;
  *) echo 'Команда запрещена' >&2; exit 64 ;;
esac
```

```bash
sudo chown root:root /usr/local/sbin/flow-ra-backup /usr/local/sbin/flow-ra-backup-ssh
sudo chmod 700 /usr/local/sbin/flow-ra-backup
sudo chmod 755 /usr/local/sbin/flow-ra-backup-ssh
sudo bash -n /usr/local/sbin/flow-ra-backup
sudo dash -n /usr/local/sbin/flow-ra-backup-ssh
sudo visudo -f /etc/sudoers.d/pull-backup
```

Оставьте в этом файле только следующие правила.

```sudoers
backuppull ALL=(root) NOPASSWD: /usr/local/sbin/flow-ra-backup pg
backuppull ALL=(root) NOPASSWD: /usr/local/sbin/flow-ra-backup dockerapps
backuppull ALL=(root) NOPASSWD: /usr/local/sbin/flow-ra-backup hadmin
backuppull ALL=(root) NOPASSWD: /usr/local/sbin/flow-ra-backup mysql
backuppull ALL=(root) NOPASSWD: /usr/local/sbin/flow-ra-backup sysconf
```

Через `sudoedit /etc/ssh/sshd_config` добавьте пользователя в существующий `AllowUsers`, если он задан. В самый конец файла добавьте [блок Match](https://man.openbsd.org/sshd_config#ForceCommand).

```text
Match User backuppull
    AuthorizedKeysFile /etc/ssh/authorized_keys/backuppull
    AuthenticationMethods publickey
    DisableForwarding yes
    PermitTTY no
    PermitUserRC no
    ForceCommand /usr/local/sbin/flow-ra-backup-ssh
```

Оставьте административную сессию открытой. Проверьте, что в выводе `sudo` только пять операций, а настройки SSH для `backuppull` совпадают с блоком выше. При наличии других `Match` подставьте адрес ПК вместо `127.0.0.1`.

```bash
sudo visudo -c
sudo -l -U backuppull
sudo sshd -T -C user=backuppull,host=localhost,addr=127.0.0.1 | grep -E '^(forcecommand|authorizedkeysfile|authenticationmethods|disableforwarding|permittty|permituserrc) '
sudo sshd -t && sudo systemctl reload ssh
```

**На ПК** при первом подключении сравните отпечаток с записанным в шаге 1. Подтверждайте только при совпадении. Затем проверьте, что `ping` возвращает `flow-ra-backup`, команда `id` отклоняется с кодом 64, а `rsync` видит каталог вложений.

```bash
ssh -o StrictHostKeyChecking=ask -o HostKeyAlgorithms=ssh-ed25519 flow-ra-backup ping
ssh -o BatchMode=yes flow-ra-backup id
echo "$?"
rsync --list-only -e 'ssh -T -o BatchMode=yes' flow-ra-backup:./
```

## 3. Собирайте проверенные снимки на ПК

Создайте `~/bin/backup-server.sh`. Измените `DOMAIN`. Для всех запусков используйте один локальный аккаунт. Если хранилище находится на отдельном диске, добавьте перед `mkdir` проверку `mountpoint -q` для точки монтирования, чтобы при отключённом диске не заполнить домашний раздел.

По умолчанию обязательны оба профиля и два файла `l2tp-watchdog`. Если вы **осознанно** не устанавливали таймер, задайте `REQUIRE_WATCHDOG=0`. Для хоста без L2TP задайте `REQUIRE_L2TP=0`. Эти флаги управляют проверками на ПК. Сервер всё равно передаёт имеющиеся сетевые настройки. При других именах профилей измените `ETH_PROFILE` и `VPN_PROFILE` и учитывайте их при восстановлении.

```bash
#!/bin/bash
set -euo pipefail
umask 077
export LC_ALL=C
DOMAIN=example.com
SERVER=flow-ra-backup
ROOT="$HOME/server-backups"
SNAPS="$ROOT/snapshots"
KEEP_DAYS=14
REQUIRE_L2TP=1
REQUIRE_WATCHDOG=1
ETH_PROFILE=isp-eth
VPN_PROFILE=isp-l2tp
mkdir -p "$SNAPS"
chmod 700 "$ROOT" "$SNAPS"
exec 9>"$ROOT/.lock"
flock -n 9 || { echo 'Копирование уже запущено' >&2; exit 1; }

stamp=$(date -u +%Y-%m-%dT%H%M%SZ)
dest="$SNAPS/$stamp"
[[ ! -e "$dest" && ! -L "$dest" ]]
work=$(mktemp -d "$SNAPS/.partial.XXXXXXXX")
trap 'rm -rf -- "$work" "$work.link"' EXIT
mkdir "$work/hestia" "$work/files"
prev=''
link=()
if [[ -L "$ROOT/latest" ]]; then
  prev=$(realpath -e "$ROOT/latest")
  [[ ${prev%/*} == "$SNAPS" && -f "$prev/SHA256SUMS" && -d "$prev/files" ]]
  link=(--link-dest="$prev/files")
elif [[ -e "$ROOT/latest" ]]; then
  echo 'Проверьте путь latest' >&2
  exit 1
fi

remote() { ssh -nT -o BatchMode=yes "$SERVER" "$1"; }

# Сохраняем исходное имя HestiaCP, принимаем только известный формат.
get_archive() {
  local user=$1 name
  remote "$user" | {
    IFS= read -r name
    [[ $name =~ ^${user}\.[0-9]{4}-[0-9]{2}-[0-9]{2}_[0-9]{2}-[0-9]{2}-[0-9]{2}\.tar$ ]] || exit 1
    cat > "$work/hestia/$name"
  }
}

# Вложенные архивы HestiaCP бывают сжаты gzip или zstd.
unpack_member() {
  local archive=$1 list=$2 base=$3
  if grep -Fxq -- "$base.zst" "$list"; then
    tar -xOf "$archive" -- "$base.zst" | zstd -dc
  elif grep -Fxq -- "$base.gz" "$list"; then
    tar -xOf "$archive" -- "$base.gz" | gzip -dc
  else
    echo "В архиве отсутствует $base" >&2
    return 1
  fi
}

# Ищем собственный UUID профиля. Ссылка на VPN в connection.secondaries не подходит.
check_profile() {
  local profile=$1 type=$2 uuid path
  uuid=$(tar -xOf "$work/sysconf.tar" network/connections.txt |
    awk -F: -v id="$profile" -v type="$type" '$3 == id && $2 ~ type {print $1}')
  [[ $uuid =~ ^[0-9a-fA-F]{8}(-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}$ ]] ||
    { echo "Нужен один профиль $profile в NetworkManager" >&2; exit 1; }
  while IFS= read -r path; do
    case "$path" in
      */) continue ;;
      etc/netplan/*.yaml|etc/NetworkManager/system-connections/*) ;;
      *) continue ;;
    esac
    if tar -xOf "$work/sysconf.tar" -- "$path" |
      awk -v id="$uuid" '{
        gsub(/[[:space:]"\047]/, "")
        if (tolower($0) == "uuid=" tolower(id) || tolower($0) == "uuid:" tolower(id)) found=1
      } END {exit !found}'; then
      printf '%s %s %s\n' "$profile" "$uuid" "$path" >> "$work/network-profiles.txt"
      return 0
    fi
  done < "$work/sysconf.txt"
  echo "В архиве нет постоянного профиля $profile с UUID $uuid" >&2
  exit 1
}

echo "Начало копирования $stamp"
# Проверяем сеть до запуска больших архивов и их ротации на сервере.
remote sysconf > "$work/sysconf.tar"
tar -tf "$work/sysconf.tar" > "$work/sysconf.txt"
for ext in tpl stpl; do
  grep -Fxq "usr/local/hestia/data/templates/web/nginx/flow-ra.$ext" "$work/sysconf.txt"
done
tar -xOf "$work/sysconf.tar" network/state.txt > "$work/network-state.txt"
[[ -s "$work/network-state.txt" ]]
if (( REQUIRE_L2TP )); then
  grep -Fxq network/connections.txt "$work/sysconf.txt" ||
    { echo 'В архиве нет списка профилей. Проверьте NetworkManager на сервере' >&2; exit 1; }
  check_profile "$ETH_PROFILE" '^(ethernet|802-3-ethernet)$'
  check_profile "$VPN_PROFILE" '^vpn$'
  if (( REQUIRE_WATCHDOG )); then
    for section in Service Timer; do
      member="etc/systemd/system/l2tp-watchdog.${section,,}"
      tar -xOf "$work/sysconf.tar" "$member" | grep -Fx "[$section]" >/dev/null ||
        { echo "Проверьте /$member" >&2; exit 1; }
    done
  fi
fi

remote pg > "$work/flowra.dump"
pg_restore --list "$work/flowra.dump" > "$work/pg-list.txt"
pg_restore --file=/dev/null "$work/flowra.dump"

# Каждый раз заполняем пустой каталог. Старые снимки не изменяем.
rsync -rtpc --chmod=D700,F600 "${link[@]}" -e 'ssh -T -o BatchMode=yes' \
  "$SERVER:./" "$work/files/"
if [[ -n "$prev" && -n $(find "$prev/files" -type f -print -quit) &&
      -z $(find "$work/files" -type f -print -quit) ]]; then
  echo 'Исчезли все вложения. Проверьте путь, монтирование и ACL' >&2
  exit 1
fi

get_archive dockerapps
get_archive hadmin
remote mysql > "$work/mysql.txt"
[[ -s "$work/mysql.txt" ]]

(
  cd "$work"
  dockerapps=$(printf '%s' hestia/dockerapps.*.tar)
  hadmin=$(printf '%s' hestia/hadmin.*.tar)
  tar -tf "$dockerapps" > dockerapps.txt
  tar -tf "$hadmin" > hadmin.txt
  unpack_member "$dockerapps" dockerapps.txt "./web/$DOMAIN/domain_data.tar" |
    tar -xOf - ./private/configs.json |
    jq -se 'length == 1 and (.[0] |
      [.postgres.database, .postgres.appUser, .postgres.appPassword, .postgres.adminPassword, .redis.password] |
      all(.[]; type == "string" and length > 0))' >/dev/null
  while IFS= read -r db; do
    [[ $db =~ ^[A-Za-z0-9_-]+$ ]]
    size=$(unpack_member "$hadmin" hadmin.txt "./db/$db/$db.mysql.sql" | wc -c)
    (( size > 0 )) || { echo "Пустой дамп $db" >&2; exit 1; }
  done < mysql.txt
  find . -type f ! -path './SHA256SUMS' -print0 | sort -z | xargs -0 -r sha256sum > SHA256SUMS
)

# Переименование в пределах одной файловой системы и атомарная замена ссылки.
mv -T -- "$work" "$dest"
ln -s "snapshots/$stamp" "$work.link"
mv -Tf -- "$work.link" "$ROOT/latest"
trap - EXIT
echo "Проверенный снимок $dest"

# Ротация только после публикации. Предыдущий успешный снимок сохраняем.
cutoff=$(date -u -d "$KEEP_DAYS days ago" +%Y-%m-%dT%H%M%SZ)
for old in "$SNAPS"/*; do
  [[ -d "$old" && ! -L "$old" && -f "$old/SHA256SUMS" ]] || continue
  [[ ${old##*/} =~ ^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{6}Z$ ]] || continue
  if [[ $old < "$SNAPS/$cutoff" && $old != "$prev" && $old != "$dest" ]]; then
    rm -rf -- "$old"
  fi
done
```

`rsync -c` читает содержимое файлов на обоих концах. Это увеличивает нагрузку на диск, но позволяет заметить замену при прежнем размере и времени изменения. [`--link-dest`](https://download.samba.org/pub/rsync/rsync.1) экономит место на вложениях. Дампы и архивы сохраняются целиком при каждом запуске. Не редактируйте файлы в снимках, не меняйте их права рекурсивно и не применяйте `--inplace`. У отдельных версий может быть общий inode.

Скрипт ожидает структуру HestiaCP с путями `./web/…` и `./db/…` и современный [configs.json](configs_example.json). Если структура отличается, проверьте содержимое архива и адаптируйте проверку. Не отключайте её ради успешного статуса. При добавлении других обязательных системных файлов внесите их в массив `paths`.

### Первый запуск и проверка

```bash
chmod 700 ~/bin/backup-server.sh
~/bin/backup-server.sh && (
  cd ~/server-backups/latest || exit 1
  pwd -P
  ls -lh flowra.dump hestia/
  cat mysql.txt sysconf.txt
  if [[ -f network-profiles.txt ]]; then cat network-profiles.txt; fi
  grep -E 'ppp[0-9]|\[l2tp-watchdog|UnitFileState=|ActiveState=' network-state.txt
  sha256sum --quiet -c SHA256SUMS
)
```

В `network-profiles.txt` должны быть две строки с именами, UUID и путями к файлам внутри архива. В `network-state.txt` сверьте MTU, маршруты, DNS, установленные пакеты и состояние таймера. Сравните с шагом 1. Проверка рассчитана на стандартные записи `uuid:` в YAML и `uuid=` в файлах NetworkManager. Она проверяет наличие профилей, но не проверяет пароль или доступность провайдера. Не выводите сами профили в журнал или чат.

Сверьте список баз с панелью, проверьте наличие почтового домена, сертификатов, DKIM и нескольких известных вложений. Убедитесь, что в `dockerapps.txt` нет повторной копии `user_dir/data.tar.*`. После второго запуска проверьте `ls -li` у одного неизменившегося вложения в обоих снимках. Номера inode должны совпасть. Для оценки общего места используйте `du -sh ~/server-backups`.

При прерывании до публикации `latest` сохранит прежнее значение. После аварийного выключения возможны остатки `.partial.*` в `snapshots/`. Проверяйте их вручную при остановленной службе. Контрольные суммы помогают заметить повреждение данных, но не доказывают их подлинность. Проверка [pg_restore](https://www.postgresql.org/docs/16/app-pgrestore.html) без подключения к БД не проверяет исполнение SQL.

## 4. Включите расписание на ПК

Если раньше использовали таймер с тем же именем, сначала проверьте новый скрипт вручную. Блок ниже заменяет оба файла юнитов.

```bash
mkdir -p ~/.config/systemd/user
cat > ~/.config/systemd/user/server-backup.service <<'EOF'
[Unit]
Description=Копирование Flow-ra и HestiaCP
StartLimitIntervalSec=2h
StartLimitBurst=3

[Service]
Type=oneshot
UMask=0077
ExecStart=%h/bin/backup-server.sh
Restart=on-failure
RestartSec=15min
TimeoutStartSec=6h
EOF

cat > ~/.config/systemd/user/server-backup.timer <<'EOF'
[Unit]
Description=Ежедневная копия Flow-ra и HestiaCP

[Timer]
OnCalendar=*-*-* 03:30:00
RandomizedDelaySec=10min
Persistent=true

[Install]
WantedBy=timers.target
EOF

sudo loginctl enable-linger "$USER"
systemctl --user daemon-reload
systemctl --user enable --now server-backup.timer
systemctl --user list-timers server-backup.timer
journalctl --user -u server-backup.service -n 30 --no-pager
```

Запуск по местному времени ПК с 03:30 до 03:40. [Persistent](https://man7.org/linux/man-pages/man5/systemd.timer.5.html) компенсирует пропущенное расписание при активации таймера. [Linger](https://man7.org/linux/man-pages/man1/loginctl.1.html) запускает пользовательский менеджер при загрузке. Домашний каталог, ключ и диск должны быть доступны до входа в систему. При ошибке [служба повторит попытку](https://man7.org/linux/man-pages/man5/systemd.service.5.html) через 15 минут, максимум три старта за два часа. Подберите тайм-аут под размер копии. После исправления ошибки выполните `systemctl --user reset-failed server-backup.service` и `systemctl --user start server-backup.service`.

**Оповещения.** Подключите к своему мониторингу проверку возраста `latest`. Следующая команда возвращает ошибку, если нет полного снимка моложе 36 часов. Проверяйте также доступность самого ПК с другого узла. Без внешнего мониторинга выключенный ПК не сообщит о пропуске.

```bash
test -n "$(find -L "$HOME/server-backups/latest/SHA256SUMS" -maxdepth 0 -type f -mmin -2160 -print)"
```

## 5. Восстановление на чистом сервере

Пройдите этот раздел на изолированном стенде после первой копии, после изменения схемы и затем регулярно. Отключите внешнюю отправку почты, push и задания cron на стенде. Используйте доверенный снимок. Восстановление запускает SQL, а позже и код из архива. Не выполняйте эти команды поверх работающего production.

### Перенос комплекта до настройки L2TP

1. Установите Ubuntu и подготовьте локальную консоль или удалённую консоль управления, административную учётную запись с `sudo` и временную сеть, например Wi-Fi. До выхода в интернет ограничьте входящие подключения и проверьте доступ по ключу. Для передачи по временной сети установите `rsync` на новый сервер, настройте на ПК SSH-имя `flow-ra-restore` и проверьте отпечаток нового сервера. Ключ `backuppull` для восстановления не подходит. Если сети ещё нет, перенесите комплект на зашифрованном носителе и проверьте `sha256sum --quiet -c SHA256SUMS` из корня копии.
2. На ПК выберите один каталог по времени UTC, например `2026-12-27T033000Z`. На время переноса исключите ротацию этого снимка. Команды ниже требуют, чтобы на сервере ещё не было каталога `~/flow-ra-restore`.

```bash
(
  set -euo pipefail
  cd "$HOME/server-backups/snapshots/2026-12-27T033000Z"
  sha256sum --quiet -c SHA256SUMS
  ssh flow-ra-restore 'umask 077 && mkdir ~/flow-ra-restore'
  rsync -rtp --info=progress2 ./ flow-ra-restore:flow-ra-restore/
  ssh flow-ra-restore 'cd ~/flow-ra-restore && sha256sum --quiet -c SHA256SUMS'
)
```

3. На новом сервере от администратора распакуйте настройки в закрытый каталог. Оригинальные права видны через `tar -tvf sysconf.tar`. Не распаковывайте архив поверх `/`.

```bash
(
  set -euo pipefail
  umask 077
  cd ~/flow-ra-restore
  mkdir -m 700 review
  tar -xf sysconf.tar -C review --no-same-owner
  cat sysconf.txt
  if [[ -f network-profiles.txt ]]; then cat network-profiles.txt network-state.txt; fi
)
```

### Восстановление интернета через L2TP

Выполняйте **с консоли** до установки Docker и HestiaCP. Сохраните временный канал связи до проверки внешнего SSH и перезагрузки. На тестовом стенде не подключайте второй сервер к провайдеру с боевыми реквизитами и тем же статическим IP. Для старого снимка без профилей восстановите подключение по [полной инструкции L2TP](l2tp_ubuntu_server_26.md).

**1. Подготовьте пакеты и запасной вариант подключения.** Сравните имена и MAC-адреса интерфейсов с `network-state.txt`. Сохраните текущие рабочие настройки нового сервера в отдельном закрытом каталоге. При откате понадобятся и файлы временной сети, и прежнее состояние служб.

```bash
(
  set -euo pipefail
  cd ~/flow-ra-restore
  ip -br link
  mkdir -m 700 before-network
  for dir in /etc/netplan /etc/NetworkManager; do
    if sudo test -d "$dir"; then sudo cp -a "$dir" before-network/; fi
  done
  systemctl list-unit-files 'NetworkManager*' 'systemd-networkd*' 'xl2tpd*' > before-network/units.txt
  sudo apt update
  sudo apt install -y netplan.io network-manager network-manager-l2tp xl2tpd ppp curl
)
```

Для схемы проекта `xl2tpd` запускается плагином NetworkManager. Если в отчёте отдельная служба `xl2tpd.service` была `masked`, выполните `sudo systemctl mask --now xl2tpd.service`. Сверьте наличие `go-l2tp` и перенаправление `kl2tpd` через `dpkg-divert` с [этапом 1 настройки L2TP](l2tp_ubuntu_server_26.md#этап-1-переход-на-networkmanager-и-установка-пакетов-через-wi-fi). Не отключайте службу, от которой зависит временная сеть.

**2. Перенесите только нужные настройки.** В `review/etc/netplan/` найдите базовый YAML с `renderer: NetworkManager`. Объедините его с действующим конфигом нового сервера через `sudoedit`, сохранив временный интерфейс. Проверьте и при необходимости перенесите отдельные параметры из `review/etc/NetworkManager/NetworkManager.conf` и `conf.d/`. Учитывайте файлы cloud-init и уже существующие профили с тем же именем или UUID.

Сверьте оба пути из `network-profiles.txt`. При замене сетевой карты поправьте привязки к имени интерфейса и MAC в **рабочих копиях** под `review/`. Сохраните UUID обоих профилей и [привязку VPN через connection.secondaries](https://networkmanager.pages.freedesktop.org/NetworkManager/NetworkManager/nm-settings-nmcli.html). Если YAML содержит несколько интерфейсов или совмещён с основным конфигом, объедините настройки вручную.

Для отдельных файлов выполните следующий блок по одному разу на каждый уникальный путь. Введите относительный путь из третьего столбца, например `etc/NetworkManager/system-connections/isp-l2tp.nmconnection`. Блок не перезаписывает существующие файлы. Если файл уже есть, сравните его локально и внесите нужные изменения через `sudoedit`. У профилей должны быть владелец `root:root` и права `600`.

```bash
(
  set -euo pipefail
  cd ~/flow-ra-restore
  read -r -p 'Путь из network-profiles.txt > ' path
  [[ $path =~ ^etc/(netplan/[^/]+\.yaml|NetworkManager/system-connections/[^/]+)$ ]]
  [[ -f "review/$path" && -s "review/$path" && ! -L "review/$path" ]]
  if sudo test -e "/$path" || sudo test -L "/$path"; then
    echo "Проверьте существующий файл /$path" >&2
    exit 1
  fi
  sudo install -o root -g root -m 600 "review/$path" "/$path"
)
```

Проверьте пользовательские хуки `review/etc/ppp/ip-up.d/`, в том числе `99-docker-tcpmss`, если он применялся. Восстанавливайте только проверенные скрипты с владельцем `root:root` и правами `755` до поднятия туннеля. Системные скрипты установленных пакетов сохраните.

**3. Проверьте и примените сеть.** После каждого шага убедитесь в его успехе. [`netplan generate`](https://netplan.readthedocs.io/en/stable/netplan-generate/) проверяет и генерирует конфигурацию. Подтверждайте [`netplan try`](https://netplan.readthedocs.io/en/stable/netplan-try/) только после проверки связи из второй консоли.

```bash
sudo netplan generate
sudo systemctl enable --now NetworkManager.service
sudo netplan try --timeout 120
```

Если связь пропала или вы отменили применение, проверьте фактический откат с консоли. `netplan try` не гарантирует откат вручную установленных файлов NetworkManager и изменений служб. Уберите добавленные профили из рабочих каталогов, верните изменённые файлы и режимы служб из `before-network/`, затем проверьте и примените прежнюю конфигурацию. До восстановления доступа дальше не переходите.

```bash
sudo nmcli general reload
sudo nmcli connection reload
nmcli -f NAME,UUID,TYPE,DEVICE connection show
nmcli -g connection.secondaries connection show id isp-eth
nmcli connection show --active
```

Сверьте UUID с копией. Если `isp-eth` ещё не активен, выполните `sudo nmcli connection up isp-eth`. Проверьте `getent hosts l2tp.freedom`, подставив адрес своего провайдера. Если VPN не поднялся автоматически, выполните `sudo nmcli --ask connection up isp-l2tp`. [Опция `--ask`](https://networkmanager.pages.freedesktop.org/NetworkManager/NetworkManager/nmcli.html) позволяет ввести недостающий пароль без передачи в аргументах. Для автоматического старта убедитесь, что секрет сохранён в системном профиле и ввод после перезагрузки не требуется.

**4. Верните автоматическое переподключение.** Проверьте `ExecStart`, имена подключений и интервалы в сохранённых юнитах. Если использовались переопределения `.d/*.conf`, перенесите проверенные файлы в соответствующие каталоги `/etc/systemd/system/` перед `daemon-reload`. Следующий блок нужен для ранее включённого таймера на чистом хосте.

```bash
(
  set -euo pipefail
  cd ~/flow-ra-restore/review/etc/systemd/system
  sudo install -o root -g root -m 644 l2tp-watchdog.service l2tp-watchdog.timer /etc/systemd/system/
  sudo systemctl daemon-reload
  sudo systemctl enable --now l2tp-watchdog.timer
  systemctl is-active NetworkManager.service
  systemctl is-active l2tp-watchdog.timer
)
```

**5. Проверьте доступ.** Подставьте актуальное имя PPP-интерфейса. Для конфигурации проекта ожидаются `mtu 1400`, внешний IP провайдера на `ppp0`, маршрут через него и успешное HTTPS-подключение.

```bash
ip address show dev ppp0
ip route get 1.1.1.1
curl -4fsSI --interface ppp0 https://registry.npmjs.org/
sudo ss -tlnp
```

Проверьте SSH по внешнему IP с другого ПК. При необходимости обновите адрес `flow-ra-restore` и заново сверьте отпечаток. Когда временная сеть больше не нужна, сопоставьте состояние `systemd-networkd.service` и `systemd-networkd.socket` с отчётом. Выполните [финальную проверку после перезагрузки](l2tp_ubuntu_server_26.md#этап-7-финальная-проверка-после-перезагрузки). Для продолжения нужны автоматическое подключение без запроса пароля, рабочие DNS, HTTPS и SSH.

### Установка Docker и восстановление HestiaCP

1. Установите совместимые версии HestiaCP с нужными службами, Docker и зависимости из [README](README.md). Закройте внешний доступ к сайтам до окончания проверки. Сверьте параметры Docker, Fail2ban и файрвола с новой сетью. Переносите их выборочно, сохраняя доступ по SSH. Если меняете `/etc/docker/daemon.json`, перезапустите Docker до создания контейнеров. После запуска Docker проверьте MTU и правила TCPMSS, если они использовались.

2. Установите оба шаблона **до** восстановления пользователей. При отсутствии шаблона [v-restore-user](https://github.com/hestiacp/hestiacp/blob/release/bin/v-restore-user#L309-L325) может назначить `default`. Проверьте конфликты имён пользователей и доменов, особенно если `hadmin` уже существует. Для отличий имени администратора, NAT и PHP-FPM см. [памятку по переносу HestiaCP](hestiacp_restore.md).

```bash
(
  set -euo pipefail
  cd ~/flow-ra-restore
  tpl=/usr/local/hestia/data/templates/web/nginx
  sudo install -m 644 "review$tpl/flow-ra.tpl" "review$tpl/flow-ra.stpl" "$tpl/"
  sudo mkdir -p /backup
  for user in hadmin dockerapps; do
    archives=(hestia/"$user".*.tar)
    [[ ${#archives[@]} == 1 && -s "${archives[0]}" ]]
    name=${archives[0]##*/}
    sudo install -o root -g root -m 600 "${archives[0]}" "/backup/$name"
    sudo /usr/local/hestia/bin/v-restore-user "$user" "$name"
  done
  sudo /usr/local/hestia/bin/v-list-databases hadmin
  cat mysql.txt
  sudo /usr/local/hestia/bin/v-list-web-domains dockerapps
  sudo /usr/local/hestia/bin/v-list-mail-domains dockerapps
  sudo nginx -t
)
```

Сверьте списки баз, данные сайтов и журналы восстановления HestiaCP. Проверьте почтовые ящики, DKIM, TLS и назначение `flow-ra` в поле **Proxy Template**. При необходимости выполните `sudo /usr/local/hestia/bin/v-change-web-domain-proxy-tpl dockerapps example.com flow-ra`.

### Возврат вложений и конфигурации

От администратора проверьте расположение `private/configs.json` и путь к файлам. Скопируйте вложения в пустой каталог. Убедитесь, что на диске хватает места для переданного комплекта, распакованных сайтов и базы.

```bash
(
  set -euo pipefail
  cd ~/flow-ra-restore
  home=/home/dockerapps
  cfg="$home/web/example.com/private/configs.json"
  files="$home/data/example.com/files"
  sudo -u dockerapps jq -e --arg path "$files" \
    'any(.projects[]; .files.pathFilesMount == $path)' "$cfg" >/dev/null
  sudo install -d -o dockerapps -g dockerapps -m 700 "$home/data" "$home/data/example.com" "$files"
  existing=$(sudo find "$files" -mindepth 1 -print -quit)
  [[ -z "$existing" ]]
  sudo rsync -rtog --chown=dockerapps:dockerapps files/ "$files/"
  sudo install -o dockerapps -g dockerapps -m 600 flowra.dump "$home/flowra-restore.dump"
)
```

Верните доверенному пользователю `dockerapps` доступ к Docker по [README](README.md) и откройте новую сессию `sudo -iu dockerapps`. Участие в группе `docker` даёт административные возможности. У `backuppull` этих прав быть не должно.

### PostgreSQL без запуска приложения

Далее работайте как `dockerapps`. Проверьте восстановленный код и конфигурацию. Нужны та же версия проекта, чистая ветка из `branch`, владелец `configs.json` — `dockerapps`, права `600`, исходное имя БД и роль `postgres.appUser`. Если Git-репозиторий отсутствует, восстановите его из доверенного источника на нужном коммите, сохранив конфиг. В `configs.json` задайте `"restartOneProject": 0` для последующего полного запуска. При длительном простое проверьте `files.env.USER_FILES_TTL_DAYS`. Значение `0` временно отключает удаление старых вложений при проверке.

```bash
cd /home/dockerapps/web/example.com/private
git status --short --branch
git rev-parse HEAD
chmod 600 configs.json
docker info >/dev/null
```

[pg_dump одной базы](https://www.postgresql.org/docs/16/app-pgdump.html) не включает роли кластера. Пример ниже использует [инициализацию проекта](backend_l2/sql/postgres/01_add_user_db.sh) для создания роли, БД и установки конфигурации. Вместо начальной схемы в **одноразовый контейнер** монтируется пустой SQL-файл. Таблицы и данные целиком поступят из дампа. Файлы проекта не изменяются. Если вручную создавали дополнительные роли или расширения, подготовьте их отдельно.

**Только для нового хоста без старых томов Flow-ra.** Проверьте, что параллельно никто не запускает развёртывание. Команды прервутся при наличии production-тома PostgreSQL или Redis. Не удаляйте существующие тома для обхода проверки.

```bash
(
  set -euo pipefail
  umask 077
  cd /home/dockerapps/web/example.com/private
  dump=/home/dockerapps/flowra-restore.dump
  pg="$PWD/backend_l2/sql/postgres"
  volume=flow-ra-prod-pg-data
  name=flow-ra-restore-pg
  [[ -s "$dump" ]]
  volumes=$(docker volume ls --format '{{.Name}}')
  if grep -Exq 'flow-ra-prod-(pg|redis)-data' <<< "$volumes"; then
    echo 'Обнаружены прежние данные Flow-ra. Остановитесь и проверьте сервер' >&2
    exit 1
  fi
  tmp=$(mktemp -d /tmp/flow-ra-restore.XXXXXXXX)
  trap 'rm -rf -- "$tmp"' EXIT
  bash scripts/database-env.sh postgres "$PWD/configs.json" |
    jq -r 'to_entries[] | "\(.key)=\(.value)"' > "$tmp/pg.env"
  : > "$tmp/empty.sql"
  chmod 644 "$tmp/empty.sql"
  docker build -t flow-ra-prod-postgres:latest "$pg"
  docker volume create --label flow-ra.environment=production "$volume"
  docker run -d --rm --name "$name" --network none --env-file "$tmp/pg.env" \
    -v "$volume:/var/lib/postgresql/data" \
    -v "$pg/01_add_user_db.sh:/docker-entrypoint-initdb.d/01_add_user_db.sh:ro" \
    -v "$tmp/empty.sql:/tmp/02_createtable.sql:ro" \
    -v "$pg/postgresql.conf:/tmp/postgresql.conf:ro" \
    -v "$pg/pg_hba.prod.conf:/tmp/pg_hba.conf:ro" \
    flow-ra-prod-postgres:latest
  trap 'docker stop --time 120 "$name" >/dev/null || true; rm -rf -- "$tmp"' EXIT

  # Ждём основной процесс postgres, чтобы не попасть на временный сервер инициализации.
  deadline=$((SECONDS + 300))
  until docker exec -u postgres "$name" sh -ec \
    'test "$(cat /proc/1/comm)" = postgres && pg_isready -U postgres -d "$PG_DB"' >/dev/null; do
    [[ $(docker inspect -f '{{.State.Running}}' "$name") == true ]]
    (( SECONDS < deadline )) || { docker logs --tail 30 "$name" >&2; exit 1; }
    sleep 2
  done

  docker exec -i -u postgres "$name" sh -ec \
    'exec pg_restore -U postgres --single-transaction --exit-on-error -d "${PG_DB:?}"' < "$dump"
  docker exec -u postgres "$name" sh -ec \
    'exec psql -X -v ON_ERROR_STOP=1 -U "$PG_USER" -d "$PG_DB" -c "SELECT count(*) FROM rep_users" -c "SELECT count(*) FROM chat_msgs"'
  docker stop --time 120 "$name"
  trap 'rm -rf -- "$tmp"' EXIT
)
```

При ошибке **не запускайте приложение**. Том останется для диагностики. Для повторной проверки используйте чистую изолированную среду. После успеха [именованный том сохраняется](https://docs.docker.com/reference/cli/docker/container/run/#rm), и [run_docker_prod.sh](run_docker_prod.sh) подхватит его по имени и метке `flow-ra.environment=production`. Сопоставьте число пользователей и сообщений с ожидаемым. Если восстанавливаете данные на более новом коде, сначала проверьте и примените требуемые миграции.

### Контрольный запуск

Только после проверки БД выполните от `dockerapps` полный запуск. Он создаст новый Redis и заново опубликует фронтенд в `public_html`.

```bash
cd /home/dockerapps/web/example.com/private
./run_docker_prod.sh
```

С административной машины проверьте HTTPS и `/auth/getconfig` через адрес нового сервера. До смены DNS можно использовать `curl --resolve example.com:443:SERVER_IP https://example.com/auth/getconfig`. Проверьте вход, старый чат, открытие нескольких вложений, загрузку нового файла, работу почты и сайтов `hadmin`. Только затем возвращайте трафик и штатный срок хранения файлов.

После успешной проверки уберите временные копии дампа и архивов с нового сервера, сохранив исходный снимок на ПК. Заново настройте доступ `backuppull` и ACL из шага 2, проверьте отпечаток SSH нового сервера и выполните очередной бэкап. Запишите дату, длительность и результат пробного восстановления.
