# Инструкция по pull-бэкапу сервера Flow-ra и HestiaCP (вариант 3)

Эта схема реализует **pull-бэкап** (вытягивание): инициатором подключения по SSH всегда выступает ваш отдельный ПК. На сервере создаётся изолированный пользователь `backuppull` без прав на оболочку администратора и без доступа к группе `docker` — он может запускать по `sudo` только строго ограниченный список команд для снятия и чтения бэкапов.

## Что входит в резервную копию

| Компонент | Способ копирования | Что сохраняется |
|---|---|---|
| **PostgreSQL (`flow-ra_prod-pg`)** | Потоковый `pg_dump` по SSH сразу на ПК | Пользователи, чаты, сообщения, права и журналы Flow-ra (без расхода места на сервере). |
| **Пользователь `dockerapps`** | `v-backup-user dockerapps no` + `rsync` из `/backup/` | Почта (`noreply@...`), DKIM-ключи, SSL-сертификаты, настройки домена и `private/configs.json`. |
| **Пользователь `hadmin` и его БД MySQL** | `v-backup-user hadmin no` + `rsync` из `/backup/` | Все сайты, почта, настройки и **дампы всех баз данных MySQL/MariaDB** пользователя `hadmin` (HestiaCP автоматически снимает консистентные SQL-дампы внутри архива). |
| **Вложения Flow-ra** | Инкрементальный `rsync` по SSH | Каталог `/home/dockerapps/data/example.com/files/` (передаются только изменения). |
| **Системные конфиги** | `rsync` по SSH | `/etc/docker/daemon.json`, `/etc/fail2ban/jail.d/`, `/etc/ppp/ip-up.d/`, шаблоны Nginx `flow-ra.*`, правила файрвола HestiaCP. |
| **Redis (`flow-ra_prod-redis`)** | Не бэкапится | Временные сессии и коды 2FA; пересоздаётся автоматически. |

> **Замените в командах ниже:** `SERVER_IP` на IP-адрес сервера, `example.com` на домен Flow-ra.

---

## Шаг 1. Создайте отдельный SSH-ключ на ПК

Выполните на **ПК** (ключ без парольной фразы нужен для фоновой работы планировщика):

```bash
ssh-keygen -t ed25519 -N "" -f ~/.ssh/id_ed25519_server_backup -C "pull-backup"
cat ~/.ssh/id_ed25519_server_backup.pub
```

Скопируйте выведенную строку публичного ключа (`ssh-ed25519 AAAA... pull-backup`) — она понадобится на следующем шаге.

---

## Шаг 2. Создайте изолированного пользователя `backuppull` на сервере

Выполните на **сервере** от пользователя с `sudo`:

```bash
sudo useradd -m -s /bin/bash backuppull
sudo install -d -m 700 -o backuppull -g backuppull /home/backuppull/.ssh
sudo nano /home/backuppull/.ssh/authorized_keys
```

Вставьте в `authorized_keys` **одну строку** с ограничениями перед вашим публичным ключом (подставьте скопированный ключ из шага 1):

```text
no-port-forwarding,no-X11-forwarding,no-agent-forwarding,no-pty ssh-ed25519 AAAA... pull-backup
```

Задайте владельца и права:

```bash
sudo chown backuppull:backuppull /home/backuppull/.ssh/authorized_keys
sudo chmod 600 /home/backuppull/.ssh/authorized_keys
```

> **Важно:** если в `/etc/ssh/sshd_config` используется директива `AllowUsers`, добавьте в неё `backuppull` и выполните `sudo systemctl reload ssh`.

*Проверка с ПК:*
```bash
ssh -i ~/.ssh/id_ed25519_server_backup backuppull@SERVER_IP 'id'
```
Команда должна вывести `uid=... (backuppull) gid=... (backuppull) groups=... (backuppull)` без запроса пароля и без групп `sudo`/`docker`.

---

## Шаг 3. Настройте скрипт дампа PostgreSQL и `sudoers` на сервере

Чтобы не выдавать `backuppull` доступ к произвольному `docker exec`, вынесите снятие дампа PostgreSQL в скрипт, принадлежащий `root`:

```bash
sudo tee /usr/local/sbin/pull-backup-pg.sh <<'EOF'
#!/usr/bin/env bash
set -euo pipefail
CFG="/home/dockerapps/web/example.com/private/configs.json"
PG_PASS="$(jq -r '.postgres.adminPassword' "$CFG")"
PG_DB="$(jq -r '.postgres.database' "$CFG")"
exec docker exec -e PGPASSWORD="$PG_PASS" flow-ra_prod-pg \
  pg_dump -U postgres -Fc "$PG_DB"
EOF
sudo chmod 700 /usr/local/sbin/pull-backup-pg.sh
```

Откройте новый файл правил `sudoers`:

```bash
sudo visudo -f /etc/sudoers.d/pull-backup
```

Вставьте ровно четыре разрешённые команды:

```sudoers
backuppull ALL=(root) NOPASSWD: /usr/local/sbin/pull-backup-pg.sh
backuppull ALL=(root) NOPASSWD: /usr/local/hestia/bin/v-backup-user dockerapps no
backuppull ALL=(root) NOPASSWD: /usr/local/hestia/bin/v-backup-user hadmin no
backuppull ALL=(root) NOPASSWD: /usr/bin/rsync --server --sender *
```

*Проверка с ПК:*
```bash
ssh -i ~/.ssh/id_ed25519_server_backup backuppull@SERVER_IP 'sudo -l'
```
В выводе должны отображаться только 4 указанные команды.

Проверьте потоковый дамп PostgreSQL с ПК:
```bash
ssh -i ~/.ssh/id_ed25519_server_backup backuppull@SERVER_IP 'sudo /usr/local/sbin/pull-backup-pg.sh' > /tmp/test.dump
ls -lh /tmp/test.dump && rm /tmp/test.dump
```
Файл должен быть ненулевого размера и скачаться без запроса пароля.

---

## Шаг 4. Исключите тяжёлые вложения `dockerapps` из архива HestiaCP

Чтобы `v-backup-user dockerapps no` не упаковывал десятки гигабайт вложений чатов (их мы забираем отдельно через инкрементальный `rsync`):

1. В веб-панели HestiaCP переключитесь на пользователя `dockerapps`.
2. Перейдите в **Backups → Backup Exclusion → Edit backup exclusions**.
3. В поле **User Directories** добавьте строку `data` и нажмите **Save**.
4. Убедитесь, что в пакете HestiaCP для `dockerapps` и `hadmin` задано хранение **1–2** локальных бэкапов (чтобы старые `.tar` в `/backup/` не переполняли диск сервера).

---

## Шаг 5. Создайте скрипт бэкапирования на ПК

На **ПК** создайте каталоги и скрипт:

```bash
mkdir -p ~/bin ~/server-backups/{pg,hestia,files,sysconf}
nano ~/bin/backup-server.sh
```

Вставьте скрипт (укажите ваш `SERVER_IP` и домен `example.com`):

```bash
#!/usr/bin/env bash
set -euo pipefail

SERVER="backuppull@SERVER_IP"
SSH_KEY="$HOME/.ssh/id_ed25519_server_backup"
SSH_OPTS=(-i "$SSH_KEY" -o BatchMode=yes -o StrictHostKeyChecking=accept-new)
BACKUP_ROOT="$HOME/server-backups"
STAMP="$(date +%F_%H-%M)"
KEEP_DAYS=14

mkdir -p "$BACKUP_ROOT"/{pg,hestia,files,sysconf}

# 1. Потоковый дамп PostgreSQL Flow-ra прямо на ПК
PG_TMP="$BACKUP_ROOT/pg/flowra_${STAMP}.dump.tmp"
PG_OUT="$BACKUP_ROOT/pg/flowra_${STAMP}.dump"
ssh "${SSH_OPTS[@]}" "$SERVER" 'sudo /usr/local/sbin/pull-backup-pg.sh' > "$PG_TMP"
test -s "$PG_TMP"
mv "$PG_TMP" "$PG_OUT"

# 2. Создание свежих бэкапов пользователей HestiaCP (dockerapps и hadmin вместе с БД MySQL)
ssh "${SSH_OPTS[@]}" "$SERVER" 'sudo /usr/local/hestia/bin/v-backup-user dockerapps no'
ssh "${SSH_OPTS[@]}" "$SERVER" 'sudo /usr/local/hestia/bin/v-backup-user hadmin no'

# Вытягивание архивов HestiaCP на ПК
rsync -az --delete \
  -e "ssh ${SSH_OPTS[*]}" \
  --rsync-path="sudo /usr/bin/rsync" \
  "$SERVER:/backup/" "$BACKUP_ROOT/hestia/"

# 3. Инкрементальная синхронизация вложений Flow-ra
rsync -az --delete \
  -e "ssh ${SSH_OPTS[*]}" \
  --rsync-path="sudo /usr/bin/rsync" \
  "$SERVER:/home/dockerapps/data/example.com/files/" "$BACKUP_ROOT/files/"

# 4. Системные конфиги сервера и кастомные шаблоны HestiaCP
rsync -azR --delete \
  -e "ssh ${SSH_OPTS[*]}" \
  --rsync-path="sudo /usr/bin/rsync" \
  "$SERVER:/etc/docker/daemon.json" \
  "$SERVER:/etc/fail2ban/jail.d/" \
  "$SERVER:/etc/ppp/ip-up.d/" \
  "$SERVER:/usr/local/hestia/data/templates/web/nginx/flow-ra.*" \
  "$SERVER:/usr/local/hestia/data/firewall/" \
  "$BACKUP_ROOT/sysconf/"

# 5. Ротация старых дампов PostgreSQL на ПК
find "$BACKUP_ROOT/pg" -type f -name 'flowra_*.dump' -mtime +"$KEEP_DAYS" -delete
```

Сделайте скрипт исполняемым и выполните первый тестовый прогон:

```bash
chmod 700 ~/bin/backup-server.sh
~/bin/backup-server.sh
```

*Проверка:*
```bash
echo $?
du -sh ~/server-backups/*
ls -lh ~/server-backups/hestia/
```
Код возврата должен быть `0`, а в `~/server-backups/hestia/` должны появиться свежие архивы `dockerapps.*.tar` и `hadmin.*.tar` (внутри `hadmin.*.tar` в папке `db/` лежат SQL-дампы всех баз MySQL этого пользователя).

---

## Шаг 6. Настройте планировщик (`systemd user timer`) на ПК

Таймер с `Persistent=true` автоматически запустит пропущенный бэкап после включения ПК, если в 03:30 компьютер был выключен.

```bash
mkdir -p ~/.config/systemd/user

cat <<'EOF' > ~/.config/systemd/user/server-backup.service
[Unit]
Description=Pull backup of Flow-ra and HestiaCP server
After=network-online.target

[Service]
Type=oneshot
ExecStart=%h/bin/backup-server.sh
EOF

cat <<'EOF' > ~/.config/systemd/user/server-backup.timer
[Unit]
Description=Daily pull backup of Flow-ra and HestiaCP server

[Timer]
OnCalendar=*-*-* 03:30:00
RandomizedDelaySec=10m
Persistent=true

[Install]
WantedBy=timers.target
EOF

systemctl --user daemon-reload
systemctl --user enable --now server-backup.timer
```

*Проверка:*
```bash
systemctl --user list-timers server-backup.timer
```
В столбце `NEXT` должно отображаться время следующего запуска. Для ручной проверки через systemd:
```bash
systemctl --user start server-backup.service
journalctl --user -u server-backup.service -n 20 --no-pager
```

---

## Краткая памятка по восстановлению

1. **Пользователь `hadmin` и его БД MySQL:** скопируйте `hadmin.*.tar` в `/backup/` на сервере и выполните:
   ```bash
   sudo /usr/local/hestia/bin/v-restore-user hadmin hadmin.<дата>.tar
   ```
2. **Пользователь `dockerapps` (почта, SSL, `configs.json`):** аналогично через `v-restore-user dockerapps dockerapps.<дата>.tar`.
3. **Системные конфиги и шаблоны Nginx:** восстановите файлы из `~/server-backups/sysconf/` на соответствующие пути на сервере.
4. **Вложения Flow-ra:** скопируйте `~/server-backups/files/` в `/home/dockerapps/data/example.com/files/` и восстановите владельца `sudo chown -R dockerapps:dockerapps /home/dockerapps/data/example.com/files`.
5. **База PostgreSQL Flow-ra:** после запуска контейнеров (`./run_docker_prod.sh`) восстановите нужный дамп:
   ```bash
   docker exec -i -e PGPASSWORD='<adminPassword>' flow-ra_prod-pg \
     pg_restore -U postgres --clean --if-exists -d '<database>' < flowra_<дата>.dump
   ```