# Flow-ra

Ваш собственный мессенджер с видеозвонками: чаты, группы и каналы, звонки и конференции через свой SFU-сервер (mediasoup), PWA с push-уведомлениями. Все данные остаются на вашем сервере.

> **EN:** Flow-ra is your own messenger with chats, groups/channels and video calls (mediasoup SFU), delivered as a PWA. Licensed under AGPL-3.0; commercial licensing is available. Documentation is in Russian.

## Возможности

- **Чаты:** личные переписки, группы и каналы, ответы, пересылка, реакции, редактирование и удаление, выбор нескольких сообщений, поиск по сообщениям.
- **Медиа:** файлы, фото, голосовые и видеосообщения.
- **Звонки** один на один и в группах поддерживают аудио, видео, демонстрацию экрана и чат. Для видео по умолчанию используется H.264 с резервом VP9 и VP8.
- **Личная комната** с постоянной ссылкой и QR-кодом: зал ожидания, организатор может выключить микрофон или камеру участника, удалить его из звонка или заблокировать.
- **Контакты** со статусом «в сети», настройки приватности, блокировка пользователей.
- **PWA:** установка на телефон и компьютер, push-уведомления (с отключением для отдельных чатов).
- **Безопасность:** вход по паролю с кодом подтверждения на email, хэши паролей bcrypt, доступ к файлам только по сессии.
- **Приватность:** свой сервер без сторонней аналитики и трекеров, чат звонка нигде не хранится, звонки не записываются (подробнее — в разделе [«Приватность»](#приватность)).
- **Администрирование:** управление пользователями и их правами.

## Приватность

Flow-ra ставится на ваш собственный сервер: для семьи, друзей или команды. Переписка не уходит в чужое облако и в сервисы, которые её читают, анализируют или передают кому-то по запросу. Кто администрирует сервер, решаете вы.

**Что остаётся приватным:**
- **Свой сервер.** Все данные хранятся только у вас. В проекте нет сторонней аналитики, трекеров и внешних CDN. По умолчанию браузер обращается только к вашему серверу. Если вы нажмёте «Загрузить карту с Яндекса», Яндекс получит ваш IP-адрес и координаты метки. Наружу сервер ходит только к почтовому серверу (коды входа) и к push-сервисам браузеров (уведомления).
- **Чат внутри звонка нигде не хранится.** Он живёт только в памяти сервера, пока идёт звонок (последние 500 сообщений), и исчезает вместе со звонком. В базу и журналы не пишется.
- **Звонки не записываются.** Сервер только пересылает аудио и видео участникам.
- **Нет истории правок.** При редактировании сообщения прежний текст заменяется.
- **Текст сообщений не пишется в журналы сервера** при обычной работе.
- **Push-уведомления зашифрованы.** Начало сообщения (до 100 символов) шифруется по стандарту Web Push для браузера получателя: Google, Apple и Mozilla видят только факт и время уведомления. Уведомления можно отключить для отдельных чатов.
- **Открытый код (AGPL-3.0).** Всё написанное здесь можно проверить самому.

**Что важно знать заранее:**
- Flow-ra — не мессенджер со сквозным шифрованием. Связь с сервером защищена HTTPS, но на сервере данные хранятся и обрабатываются в открытом виде. Их может прочитать тот, кто управляет сервером и базой: администратор, хостинг-провайдер или тот, кто получит доступ к серверу.

  > Соответственно, данные, хранящиеся в открытом виде (всё, что касается переписки в основном чате), может прочитать тот, кто управляет сервером и базой или получит доступ к ним. Если вы хотите приватности, то необходимо создавать аудио/видео чат: такие потоки данных и временный текстовый чат, доступный только на момент звонка, никуда не записываются и никак не фиксируются (невозможно повторно воспроизвести/прочитать даже получив доступ к серверу, потому что смотреть/слушать/читать нечего).
- На сервере хранятся: текст сообщений (на этом работает поиск); файлы, фото, голосовые и видеосообщения — `USER_FILES_TTL_DAYS` дней (по умолчанию 30; 0 — бессрочно); время и IP-адрес входа, действия с контактами и группами (без текста сообщений).
- Удалённые сообщения скрываются из чатов, но намеренно сохраняются в базе, чтобы угрозы, шантаж и мошенничество нельзя было стереть бесследно. Прочитать их может только тот, кто управляет сервером.
- Во время звонка аудио и видео проходят через сервер в расшифрованном виде: они не записываются, но технически доступны серверу.
- Прежний текст отредактированного сообщения может остаться в резервных копиях базы, если вы их делаете.

**Чат или звонок — что выбрать:**
- **Звонок**, если вы уверены в собеседниках и вам не нужны следы разговора. Аудио, видео и чат звонка не сохраняются на сервере и исчезают, когда звонок заканчивается. Учтите: собеседник всё равно может записать звонок или сделать снимок экрана на своём устройстве.
- **Обычный чат**, если следы нужны: договорённости, спорные ситуации, угрозы. Сообщения хранятся на сервере, даже удалённые.

В любом случае главная защита — доверие к тому, кто держит сервер. Лучше всего, если это вы сами.

## Архитектура

Общая схема взаимодействия сервисов (в production статику отдаёт Nginx на сервере из `frontend.docroot`, в разработке — контейнер Nginx проксирует `/` на Vite `:3000`).

```
Браузер / PWA (React 17 SPA, Service Worker)
  ├── HTTPS, WebSocket (:443) ──► Nginx (:443)
  │                                 ├─ /             ──► статика docroot (в dev: Vite :3000)
  │                                 ├─ /api, /auth/* ──► backend_l1 :7777 (main)
  │                                 ├─ /files/*      ──► backend_l1 :7778 (files)
  │                                 └─ /export/get   ──► backend_l1 :7779 (export, поток CSV)
  └── WebRTC (UDP/TCP RTC_PORT…RTC_PORT+RTC_WORKERS-1) ──► напрямую в backend_l1 (media)

backend_l1 — шлюз (кластер Node.js, связь процессов через Unix-сокеты apiRelay)
  ├─ main (:7777)       WS браузеров (/api) и backend_l2 (/gateway), звонки и комнаты, /auth/*
  │   ├─► Web Push      зашифрованные уведомления в push-сервисы браузеров
  │   └─► Redis         ключи доступа, билеты выгрузки, блокировки IP и комнат
  ├─ media              воркеры mediasoup (SFU, аудио/видео/экран); Unix-сокет с main
  ├─ files (:7778)      воркеры файлов: проверка прав через main ──► HTTP в files (:3778)
  └─ export (:7779)     стыкует поток POST /export/push от l2 и скачивание GET /export/get
  ▲
  │  внутренняя сеть: WS-клиент l2 ──► main (:7777/gateway), выгрузка ──► export (:7779)
  ▼
backend_l2 — бизнес-логика (api/**, пул воркеров выгрузки EXPORT_WORKERS)
  ├─► PostgreSQL 16           пользователи, права, чаты, сообщения, журналы
  ├─► Redis                   общий с l1: сессии usr_*, коды 2FA, синхронизация прав, блокировки
  ├─► files (:3778)           удаление непривязанных загрузок (POST /files/del)
  ├─► SMTP                    письма с кодами входа и восстановления (в dev: Mailpit)
  └─► LDAP / Active Directory вход через домен, опционально (в dev: Samba AD)

files (:3778) — файловый сервис (Express, кластер CLUSTER_COUNT воркеров)
  └─► PATH_FILES_SERVER       приём и выдача файлов для backend_l1, очистка по USER_FILES_TTL_DAYS
```

| Папка | Что внутри |
|---|---|
| `frontend/` | SPA и PWA: React 17, react-router, zustand, react-bootstrap, mediasoup-client, Service Worker (Web Push) |
| `backend_l1/` | шлюз (кластер `main`, `media`, `files`, `export` на Unix-сокетах `apiRelay`): WebSocket, звонки и комнаты, mediasoup (SFU), Web Push, проксирование файлов и потока выгрузки CSV |
| `backend_l2/` | API (`api/**`), WebSocket-клиент `backend_l1`, воркеры выгрузки переписки, SQL-схема и миграции (`sql/postgres`), работа с PostgreSQL, Redis, SMTP и LDAP / Active Directory |
| `files/` | файловый сервис (Express-кластер), хранение вложений и фото, почасовая очистка файлов старше `USER_FILES_TTL_DAYS` |
| `nginx-dev/`, `nginx/` | конфигурация контейнера Nginx для разработки и примеры шаблонов Nginx Proxy для HestiaCP (проверка сессии в L1, маршрутизация `:7777` / `:7778` / `:7779`) |
| `ldap-dev/` | контейнер контроллера домена Samba AD для разработки и тестирования входа через LDAP |
| `playwright/` | E2E-тесты в контейнере (обычный вход и режим LDAP) |

Подробная карта модулей и протоколов — в [CLAUDE.md](CLAUDE.md).

## Быстрый старт (разработка)

Для Windows 11 сначала подготовьте Ubuntu 26.04 и Docker по [инструкции для WSL 2](docs/windows-11-wsl.md).

Для развёртывания на сервере см. [установку HestiaCP на Ubuntu 26.04 LTS](#установка-hestiacp-на-ubuntu-2604-lts).

Нужны Linux, Docker, bash, `jq` и `openssl`. Запускайте скрипт из корня рабочей копии проекта. Он обновляет ветку из `configs.json` через настроенный в этой копии `origin` до запуска контейнеров.

```bash
git clone https://github.com/EvgenyiRa/flow-ra.git ~/nodejs/flow-ra
cd ~/nodejs/flow-ra
install -m 600 configs_example.json configs.json
# Заполните configs.json перед первым запуском.
./run_docker_dev.sh
```

В `configs.json` обязательно заполните:
- `postgres.adminPassword` — пароль администратора базы `postgres`. В `postgres.appUser`, `postgres.appPassword` и `postgres.database` задаются отдельный пользователь приложения, его пароль и имя базы. Этими данными пользуются backend_l2 и Playwright.
- `ANNOUNCED_IP` — IP вашей машины в локальной сети: по нему браузеры подключаются к медиасерверу;
- `VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY` — ключи для push-уведомлений (`npx web-push generate-vapid-keys`);
- `mailpit.run: 1` — письма (коды входа) попадут в локальный Mailpit: http://127.0.0.1:8025.

### Лимиты CPU и число воркеров

Для разработки и production лимиты CPU вычисляются по числу воркеров. Чтобы их изменить, задайте поля в `env` соответствующего сервиса внутри массива `projects` в `configs.json`. Изменения применяются при пересоздании контейнера.

| Сервис | Расчёт лимита CPU | По умолчанию |
|---|---|---|
| `backend_l1` | `FILES_CLUSTER_COUNT + RTC_WORKERS + 1`. Воркеры файлов и звонков плюс процесс WebSocket | `2 + 2 + 1 = 5` |
| `backend_l2` | `EXPORT_WORKERS + 1`. Потоки выгрузки плюс основной процесс | `2 + 1 = 3` |
| `files` | `CLUSTER_COUNT`. Воркеры файлового сервиса | `2` |

Указывайте целые положительные значения. Пул выгрузки ограничен 8 потоками. `RTC_WORKERS` также определяет число публикуемых портов WebRTC, начиная с `RTC_PORT`.

PostgreSQL по умолчанию получает лимит **4 CPU** (`postgres.cpus`), **6000 МБ** ОП контейнера (`postgres.memoryMb`) и **`work_mem = 32MB`** (`postgres.workMemMb`), а пул подключений `backend_l2` — **`40`** соединений (`postgres.poolMax`) с таймаутом простоя **`300000` мс** (`postgres.poolIdleTimeoutMs`). Все эти поля при необходимости переопределяются в блоке `postgres` файла `configs.json`. При полном dev-запуске скрипт обновляет лимиты и `work_mem` и у уже существующего контейнера PostgreSQL.

При первом запуске `nginx-dev/certs/gen_dev_certs.sh` создаёт локальный центр сертификации и HTTPS-сертификат. Установите `nginx-dev/certs/ca/rootCA.crt` доверенным в браузере (инструкция — [nginx-dev/certs/README.md](nginx-dev/certs/README.md)) и откройте https://localhost.

Имена Docker-контейнеров начинаются с `flow-ra_`, например `flow-ra_backend_l1` и `flow-ra_nginx-dev`. В сети Docker сервисы доступны по привычным адресам, поэтому существующие `configs.json` и сертификаты подходят и после обновления.

### Первый вход администратора мессенджера

В новой базе создан пользователь мессенджера по умолчанию `admin` с паролем `111111` и без email (это учётная запись самого Flow-ra, а не пользователь PostgreSQL). Поскольку вход в приложение всегда подтверждается кодом на почту, сначала задайте этому пользователю email в таблице `rep_users`, затем войдите в Flow-ra с паролем `111111` и сразу смените его в настройках (либо задайте новый пароль через «Забыли пароль?» на странице входа):

```bash
docker exec -it flow-ra_d-pg psql -U <PG_USER> <PG_DB> \
  -c "UPDATE rep_users SET email='admin@example.com' WHERE login='admin';"
```

## Запуск на сервере

`run_docker_prod.sh` запускает пять сервисов в Docker: `backend_l1`, `backend_l2`, `files`, PostgreSQL и Redis. Скрипт собирает фронтенд и публикует статические файлы в `frontend.docroot`. Установленный на сервере Nginx отдаёт эти файлы, принимает HTTPS и проксирует запросы к приложению.

> **Обязательное требование:** для настройки и запуска на сервере (не в режиме разработки) необходим **статический публичный (белый) IP-адрес**. Он нужен для DNS-записей `A`, выпуска HTTPS-сертификатов, работы почты (включая обратную запись `PTR`) и прямого подключения браузеров к медиасерверу `mediasoup` (`ANNOUNCED_IP`). На VDS такой адрес обычно предоставляется по умолчанию; если вы планируете запускать Flow-ra на домашнем сервере, заранее уточните наличие или возможность подключения услуги статического внешнего IP у своего интернет-провайдера.

### Установка HestiaCP на Ubuntu 26.04 LTS

Многие хостеры предлагают VDS с предустановленной HestiaCP. Если выбрали такой сервер, войдите в панель с данными от хостера и пропустите запуск установщика. Подготовьте DNS и [установите Docker Engine](#установка-docker-engine-на-ubuntu-2604-lts) с выделенным пользователем `dockerapps`, затем [добавьте сайт, запустите Flow-ra и настройте Nginx](#добавление-сайта-запуск-flow-ra-и-настройка-nginx-в-hestiacp).

1. Подготовьте VDS или собственный сервер с чистой Ubuntu Server 26.04 LTS и **статическим публичным IP** (для домашнего сервера заранее уточните его наличие или подключение у своего интернет-провайдера). Выполняйте команды через SSH или в консоли сервера. Flow-ra можно разместить на основном домене `example.com` или на поддомене `chat.example.com`. В этой инструкции сайт открывается по `https://example.com`. У DNS-провайдера направьте запись `A` выбранного имени на статический публичный IP сервера. В редакторе DNS основной домен часто обозначается как `@`. Если размещаете SMTP на этом сервере, добавьте запись для `mail.example.com`, а для веб-почты — ещё и `webmail.example.com`. [Требования HestiaCP](https://hestiacp.com/docs/introduction/getting-started)
2. Укажите полное имя сервера в `--hostname` и замените email администратора в командах ниже. Установщик включает Nginx в режиме прокси с Apache, которому соответствует каталог шаблонов из этой инструкции, и почтовые службы Exim и Dovecot. DNS в примере обслуживает внешний провайдер. [Параметры установщика HestiaCP](https://hestiacp.com/docs/introduction/getting-started#list-of-installation-options)

   ```bash
   sudo apt update
   sudo apt install -y ca-certificates wget lsb-release
   wget -O hst-install.sh https://raw.githubusercontent.com/hestiacp/hestiacp/release/install/hst-install.sh
   sudo bash hst-install.sh \
     --hostname panel.example.com --email admin@example.net \
     --apache yes --exim yes --dovecot yes --named no --postgresql no
   ```

3. Следуйте подсказкам установщика. Обеспечьте доступ к TCP-порту `8083` с компьютера администратора. Для публичного сайта откройте TCP-порты `80` и `443`, а при работе через SSH — порт SSH.
   - **Вход по IP.** Откройте `https://<IP-адрес-сервера>:8083`. В локальной сети подставьте локальный IP сервера. Отдельная DNS-запись для входа в панель по IP не нужна.
   - **Вход по имени.** Если хотите открывать панель по адресу `https://panel.example.com:8083` и получить сертификат Let’s Encrypt для этого имени, направьте запись `A` имени панели на статический публичный IP сервера. Когда запись заработает, выполните `sudo /usr/local/hestia/bin/v-add-letsencrypt-host`. [Сертификаты HestiaCP](https://hestiacp.com/docs/server-administration/ssl-certificates)
4. **Рекомендуется сразу включить двухфакторную аутентификацию (2FA)** для учётной записи администратора панели HestiaCP:
   1. Войдите в веб-панель HestiaCP и нажмите на кнопку профиля пользователя в правом верхнем углу.
   2. Отметьте **Enable two-factor authentication** и нажмите **Save**.
   3. Отсканируйте появившийся QR-код в приложении-аутентификаторе (например, Aegis, Bitwarden или Google Authenticator) и надёжно сохраните код восстановления (**Account Recovery Code**). Если потеряете доступ к приложению и коду, отключить 2FA можно по SSH командой `sudo /usr/local/hestia/bin/v-delete-user-2fa <user>`. [Настройка учётной записи HestiaCP](https://hestiacp.com/docs/user-guide/account)

   Чтобы не настраивать отдельные QR-коды 2FA для каждого пользователя, оставьте прямой вход в веб-панель только администратору, а для рабочих пользователей (например, `dockerapps` и остальных обычных учётных записей HestiaCP) отключите авторизацию в панели — переходить в них по-прежнему можно из-под администратора кнопкой `→` в разделе **Users**:
   - **Через веб-панель:** зайдите под администратором → откройте редактирование нужного пользователя (**Users → Edit**) → отметьте **Do not allow user to log in to Control Panel** («Запретить вход в панель управления») и нажмите **Save**.
   - **Через SSH (CLI HestiaCP):** выполните команду для каждого рабочего пользователя (например, `dockerapps` и других обычных пользователей):

     ```bash
     sudo /usr/local/hestia/bin/v-change-user-config-value dockerapps LOGIN_DISABLED yes
     ```
5. После установки панели перейдите к [установке Docker Engine](#установка-docker-engine-на-ubuntu-2604-lts) и созданию отдельного пользователя HestiaCP `dockerapps` для Flow-ra и других Docker-сайтов. [Пользователи HestiaCP](https://hestiacp.com/docs/user-guide/users)

### Установка Docker Engine на Ubuntu 26.04 LTS

Устанавливайте официальный **Docker Engine** из репозитория Docker после установки HestiaCP. Не используйте пакет `docker.io` из репозитория Ubuntu и Snap-пакет `docker` (у Snap-версии есть ограничения на монтирование каталогов, включая `frontend.docroot`). [Установка Docker Engine](https://docs.docker.com/engine/install/ubuntu/) · [Доступ к Docker без sudo](https://docs.docker.com/engine/install/linux-postinstall/)

1. Удалите возможные конфликтующие пакеты из репозитория Ubuntu (если они не установлены, `apt` просто пропустит шаг). Если ранее был установлен Snap-пакет Docker, удалите его командой `sudo snap remove --purge docker`.

   ```bash
   sudo apt remove $(dpkg --get-selections docker.io docker-compose docker-compose-v2 docker-doc docker-buildx podman-docker containerd runc 2>/dev/null | cut -f1)
   ```

2. Добавьте GPG-ключ и официальный репозиторий Docker, затем установите Docker Engine и утилиты, нужные скриптам Flow-ra (`git`, `jq`, `openssl`, `rsync`).

   ```bash
   sudo apt update
   sudo apt install -y ca-certificates curl
   sudo install -m 0755 -d /etc/apt/keyrings
   sudo curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
   sudo chmod a+r /etc/apt/keyrings/docker.asc

   sudo tee /etc/apt/sources.list.d/docker.sources <<EOF
   Types: deb
   URIs: https://download.docker.com/linux/ubuntu
   Suites: $(. /etc/os-release && echo "${UBUNTU_CODENAME:-$VERSION_CODENAME}")
   Components: stable
   Architectures: $(dpkg --print-architecture)
   Signed-By: /etc/apt/keyrings/docker.asc
   EOF

   sudo apt update
   sudo apt install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
   sudo apt install -y git jq openssl rsync
   ```

3. Настройте ротацию логов контейнеров в `/etc/docker/daemon.json` и перезапустите Docker. По умолчанию драйвер `json-file` пишет логи без ограничения размера, из-за чего активно пишущие контейнеры со временем могут забить диск. При `max-size: "10m"` и `max-file: "3"` каждый контейнер хранит не более трёх файлов по 10 МБ (до 30 МБ). [Драйвер логов json-file](https://docs.docker.com/engine/logging/drivers/json-file/)

   ```bash
   sudo install -m 0755 -d /etc/docker
   sudo tee /etc/docker/daemon.json <<'EOF'
   {
     "log-driver": "json-file",
     "log-opts": {
       "max-size": "10m",
       "max-file": "3"
     }
   }
   EOF
   sudo systemctl enable --now docker
   sudo systemctl restart docker
   ```

   Если файл `/etc/docker/daemon.json` уже существует, добавьте эти поля в него, не перезаписывая остальные параметры. Ограничение применяется только к новым контейнерам — для уже работающих пересоздайте их (например, повторно запустив `./run_docker_prod.sh`).

4. Создайте через CLI HestiaCP отдельного пользователя `dockerapps` (замените пароль и email), включите ему Bash, отключите прямой вход в веб-панель и выдайте доступ к группе `docker`. Отдельный пользователь без PHP-сайтов изолирует Flow-ra и Docker от обычных сайтов на сервере (группа `docker` даёт полномочия уровня root, поэтому её нельзя выдавать пользователям с PHP/CMS), а `run_docker_prod.sh` запрещает запуск от `root` и требует, чтобы домен Flow-ra принадлежал пользователю HestiaCP (создание через `v-add-user`, а не обычный `useradd`, регистрирует пользователя в панели; имя `docker` использовать нельзя из-за конфликта с системной группой `docker`).

   ```bash
   sudo /usr/local/hestia/bin/v-add-user dockerapps 'НАДЁЖНЫЙ_ПАРОЛЬ' admin@example.net default
   sudo /usr/local/hestia/bin/v-change-user-shell dockerapps bash
   sudo /usr/local/hestia/bin/v-change-user-config-value dockerapps LOGIN_DISABLED yes
   sudo usermod -aG docker dockerapps
   ```

   Чтобы пароль не сохранился в истории bash, начните команду `v-add-user` с пробела — либо создайте пользователя в веб-панели HestiaCP (**Users → Add User**, **Advanced Options → SSH Access → bash**, а при редактировании пользователя — **Do not allow user to log in to Control Panel**) и выполните только последнюю команду. Под `dockerapps` можно разместить и другие ваши Docker-сайты без PHP.

5. Переключитесь в новый сеанс под пользователем `dockerapps` (например, командой `sudo -iu dockerapps` из-под вашего SSH-администратора — открывать отдельный прямой SSH-вход для `dockerapps` не обязательно) и проверьте работу Docker без `sudo`.

   ```bash
   docker info
   docker run --rm hello-world
   ```

   Команда `hello-world` должна вывести `Hello from Docker!`.

### Настройка почтового сервера в HestiaCP

Хостер может заранее настроить почтовый сервер на VDS или предоставить отдельный почтовый сервис. Если у вас уже есть SMTP с авторизацией, возьмите у хостера имя сервера, порт с STARTTLS, логин и пароль и переходите к шагу 5 (проверка SMTP и параметры для `configs.json`). Для отдельной почтовой услуги используйте DNS-записи из инструкции хостера.

Запись `A` домена `example.com` ведёт на сайт, а запись `MX` того же домена направляет почту на `mail.example.com`. Адрес ящика — `noreply@example.com`. Его можно использовать и при размещении сайта на `chat.example.com`.

1. В HestiaCP переключитесь на пользователя `dockerapps` (в разделе **Users** кнопка входа под пользователем `→`, либо войдите сразу под `dockerapps`). В разделе **Mail → Add Mail Domain** добавьте почтовый домен `example.com` и включите **DKIM** (SSL и Let’s Encrypt включим на шаге 3, после обновления DNS). Откройте домен в разделе **Mail**, нажмите **Add Mail Account** и создайте ящик `noreply@example.com` с отдельным паролем. Полный адрес ящика служит логином SMTP и адресом отправителя кодов входа. Почтовый и веб-домен одного имени в HestiaCP должны принадлежать одному пользователю, поэтому создавайте почту сразу под `dockerapps` — так при добавлении сайта не возникнет конфликта владельца (веб-почта Roundcube работает через системный `/run/php/www.sock`, поэтому изоляция `dockerapps` не нарушается). [Настройка почты в HestiaCP](https://hestiacp.com/docs/user-guide/mail-domains)
2. Настройте почтовые записи у DNS-провайдера (в HestiaCP значения SPF и DKIM можно взять по значку **DNS** рядом с почтовым доменом; ниже приведён пример для панели DNS Beget — у других провайдеров поля аналогичны; замените `<IP-адрес-сервера>` на статический публичный IP сервера):
   - **Отредактируйте корневую зону домена (`@`, в Beget — подзона `@.example.com`):**
     - укажите в `A`-записи `<IP-адрес-сервера>`;
     - удалите лишние `MX`-записи хостера (например, `mx2.beget.com` по иконке корзины), а в оставшейся `MX`-записи с приоритетом `10` впишите `mail.example.com` (в Beget — без завершающей точки);
     - в поле `TXT` (в Beget — **TXT → Data**) добавьте SPF-запись `v=spf1 a mx ip4:<IP-адрес-сервера> -all` и нажмите **Сохранить**.
     - *Проверка:* для корневой зоны `@.example.com` остались только `A` на `<IP-адрес-сервера>`, одна `MX` на `mail.example.com` (приоритет `10`) и новая `TXT`-запись SPF.
   - **Добавьте четыре подзоны** (в Beget — кнопка **+** в списке записей для `example.com`):
     - `mail` — тип `A`, значение `<IP-адрес-сервера>`;
     - `webmail` — тип `A`, значение `<IP-адрес-сервера>`;
     - `_dmarc` — тип `TXT`, значение `v=DMARC1; p=quarantine; pct=100` (для начальной мягкой проверки можно временно указать `v=DMARC1; p=none`);
     - `mail._domainkey` — тип `TXT`, целиком скопированная из HestiaCP строка `v=DKIM1; k=rsa; p=...` без лишних пробелов и переносов строк.
     - *Проверка:* все четыре подзоны отображаются в общей таблице DNS без предупреждений об ошибках формата.
   - **Обратная запись `PTR`:** у провайдера IP задайте обратную запись `PTR` на имя исходящего SMTP-сервера. Для этого имени нужна запись `A` или `AAAA` с тем же IP. Это требование почтовой доставки действует и при входе в HestiaCP по IP. Если сервер настраивается на домашнем сервере, обратитесь к своему интернет-провайдеру (обычно через техподдержку) и запросите изменение записи `PTR` для вашего статического IP на значение `mail.example.com`: по умолчанию там указано техническое имя провайдера, и письма с такого адреса часто попадают в спам или отклоняются. [Почтовые записи DNS в HestiaCP](https://hestiacp.com/docs/server-administration/email) · [Требования к прямому и обратному DNS](https://support.google.com/mail/answer/81126)
3. **Включите SSL для почты в HestiaCP (через 10–30 минут):** дождитесь обновления DNS, затем в HestiaCP под пользователем `dockerapps` перейдите в **Mail** («Почта»), нажмите редактирование (**Edit**) напротив `example.com`, включите **Enable SSL for this domain** («Поддержка SSL») и **Use Let's Encrypt to obtain SSL certificate** («Использовать Let's Encrypt для получения SSL-сертификата») и нажмите **Save** («Сохранить»). *Проверка:* панель сохранила настройки без ошибок и отобразила выпущенный сертификат Let’s Encrypt.
4. Для прямого обмена почтой с другими серверами нужен TCP-порт `25` на вход и выход. Проверьте, что провайдер VPS разрешает его. TCP-порт `587` нужен для SMTP с авторизацией из контейнера `backend_l2`. Если читаете почту через IMAP-клиент, откройте ему TCP-порт `993`. При блокировке исходящего `25` можно настроить внешний **SMTP Relay** в параметрах почтового домена. [Порты и SMTP Relay в HestiaCP](https://hestiacp.com/docs/user-guide/mail-domains)
5. Проверьте SMTP и сертификат со своего сервера, подставив имя своего SMTP-сервера (`mail.example.com` или сервер хостера):

   ```bash
   openssl s_client -starttls smtp -connect mail.example.com:587 \
     -servername mail.example.com -verify_hostname mail.example.com \
     -verify_return_error -brief </dev/null
   ```

6. Подготовьте параметры SMTP — их нужно будет добавить в уже существующий `env` сервиса `backend_l2` при настройке `/home/dockerapps/web/example.com/private/configs.json` в следующем разделе (после создания сайта и клонирования проекта). Подставьте данные своего ящика или SMTP-сервиса хостера и используйте имя SMTP-сервера из сертификата. В примере указан порт `587` с STARTTLS. После развёртывания Flow-ra проверьте, что письмо с кодом входа приходит на внешний почтовый адрес. [SMTP и STARTTLS в Nodemailer](https://nodemailer.com/smtp)

   ```json
   {
     "EMAIL_HOST": "mail.example.com",
     "EMAIL_PORT": 587,
     "EMAIL_USER": "noreply@example.com",
     "EMAIL_PASS": "ПАРОЛЬ_ПОЧТОВОГО_ЯЩИКА",
     "HOST_NAME": "example.com"
   }
   ```

### Добавление сайта, запуск Flow-ra и настройка Nginx в HestiaCP

В репозитории есть два примера для HestiaCP с Nginx в режиме прокси: [HTTP-шаблон](nginx/flow-ra.tpl) и [HTTPS-шаблон](nginx/flow-ra.stpl). HestiaCP подставляет в них адрес домена, каталог сайта и пути к сертификату. [Шаблоны HestiaCP](https://hestiacp.com/docs/server-administration/web-templates)

1. **Добавьте сайт `example.com` (или выбранный поддомен) для пользователя `dockerapps` и включите HTTPS (Let’s Encrypt)** одним из двух способов:

   - **Вариант 1 — через SSH и CLI HestiaCP** (выполняется от пользователя с `sudo`; убедитесь, что запись `A` уже указывает на сервер):

     ```bash
     sudo /usr/local/hestia/bin/v-add-web-domain dockerapps example.com '' yes none
     sudo /usr/local/hestia/bin/v-add-letsencrypt-domain dockerapps example.com ''
     ```

     Пустой аргумент `''` в `v-add-web-domain` использует IP сервера по умолчанию (если на сервере несколько IP, укажите публичный IP вместо `''`). Аргумент `none` отключает автоматический алиас `www.example.com`: если для `www` настроена запись `A` и он нужен, укажите `www.example.com` вместо `none` и передайте его третьим аргументом в `v-add-letsencrypt-domain`. [Справочник CLI HestiaCP](https://hestiacp.com/docs/reference/cli)

   - **Вариант 2 — через веб-панель HestiaCP:**
     1. Войдите в панель HestiaCP как администратор, в разделе **Users** переключитесь на пользователя `dockerapps` (кнопка входа под пользователем `→`) — либо войдите в панель сразу под `dockerapps`.
     2. Откройте **Web → Add Web Domain**, введите домен `example.com` (или поддомен), при наличии нескольких IP выберите публичный в поле **IP Address** и нажмите **Save**.
     3. Откройте созданный домен на редактирование (**Edit**): если для `www.example.com` нет записи `A`, удалите `www.example.com` из поля **Aliases**; включите **Enable SSL for this domain** и **Use Let's Encrypt to obtain SSL certificate** и нажмите **Save**. [Настройка домена в HestiaCP](https://hestiacp.com/docs/user-guide/web-domains)

   > **Если при добавлении сайта возникает ошибка `Error: Mail domain example.com exists`** (а следующая команда `v-add-letsencrypt-domain` сообщает `Error: web domain example.com doesn't exist`, так как сайт не создался): в HestiaCP один и тот же домен не может принадлежать разным пользователям — значит, почтовый домен `example.com` был ранее создан под другим пользователем (например, под администратором HestiaCP). Перенесите почтовый домен на `dockerapps` штатной командой `v-change-domain-owner` — ящик `noreply@example.com`, его пароль, DKIM-ключ и SSL-сертификат сохранятся, менять DNS не потребуется (Roundcube работает через системный `/run/php/www.sock`, поэтому изоляция `dockerapps` не нарушается):
   >
   > ```bash
   > sudo /usr/local/hestia/bin/v-change-domain-owner example.com dockerapps
   > sudo /usr/local/hestia/bin/v-list-mail-domains dockerapps
   > ```
   >
   > После переноса повторите добавление сайта и выпуск Let’s Encrypt.

2. **Подготовьте каталог файлов и скачайте проект из GitHub в `/home/dockerapps/web/example.com/private`** от пользователя `dockerapps` (например, после `sudo -iu dockerapps`), затем создайте файл конфигурации. Команда `mkdir -p` создаёт папку `/home/dockerapps/data/example.com/files` для файлового сервера мессенджера, где будут храниться файлы пользователей; каталог `private` HestiaCP создаёт пустым вместе с сайтом и не открывает его через веб-сервер.

   ```bash
   mkdir -p /home/dockerapps/data/example.com/files
   git clone https://github.com/EvgenyiRa/flow-ra.git /home/dockerapps/web/example.com/private
   cd /home/dockerapps/web/example.com/private
   install -m 600 configs_example.json configs.json
   ```

3. **Настройте `/home/dockerapps/web/example.com/private/configs.json`:**
   - для `backend_l1` и `backend_l2` смените `APPLICATION_ENV` на `"prod"`;
   - отключите локальный перехватчик почты Mailpit, задав в блоке `mailpit` значения `"run": 0` и `"forBackendL2": 0`;
   - укажите выбранное имя сайта в `backend_l2.env.HOST_NAME` и путь `/home/dockerapps/web/example.com/public_html` в `frontend.docroot`;
   - задайте `files.pathFilesMount` — созданный на предыдущем шаге каталог файлового сервера вне репозитория, принадлежащий `dockerapps` (`/home/dockerapps/data/example.com/files`);
   - заполните `ANNOUNCED_IP` (статический публичный IP или домен, указывающий на него), пару `VAPID_*` (можно сгенерировать через `docker run --rm node:26-trixie npx -y web-push generate-vapid-keys`) и добавьте в `backend_l2.env` [параметры почты](#настройка-почтового-сервера-в-hestiacp) (шаг 6 раздела о почте);
   - для обоих паролей в блоке `postgres` требуется не менее 12 символов (для `appPassword` — без одинарной кавычки); для production Redis укажите `redis.password` из 32–128 символов `A–Z`, `a–z`, `0–9`, `_`, `-` (например, `openssl rand -hex 32`).

4. **Запустите production-контейнеры и сборку фронтенда** от пользователя `dockerapps`. Проверьте, что текущая ветка соответствует `branch` и в репозитории нет изменённых или неотслеживаемых файлов (сценарий сам не переключает ветку и не выполняет `git pull`; `configs.json` уже добавлен в `.gitignore`).

   ```bash
   cd /home/dockerapps/web/example.com/private
   ./run_docker_prod.sh
   ```

   Для сборки нужен Docker BuildKit. При обрыве загрузки пакетов (`ECONNRESET`) скрипт повторит `npm ci` через 5 секунд, при следующем сбое — через 15 секунд. Уже загруженные пакеты сохраняются в кэше BuildKit. Если все три попытки завершатся ошибкой, скрипт остановится до замены работающих контейнеров. Проверьте доступ к `registry.npmjs.org` из среды сборки Docker и повторите запуск.

   Скрипт соберёт и запустит контейнеры, затем с помощью `rsync` опубликует содержимое сборки прямо в `/home/dockerapps/web/example.com/public_html`. Сам каталог, его права и `.well-known` сохраняются. Все остальные файлы в `public_html`, которых нет в сборке, удаляются. Права родительского каталога домена менять не нужно.

5. **Настройте Nginx в HestiaCP и проверьте проксирование** (после запуска контейнеров, когда шаблоны уже скачаны в `private/nginx/`, а backend слушает локальные порты):
   1. От пользователя с `sudo` скопируйте шаблоны из скачанного проекта в каталог Nginx Proxy в HestiaCP:

      ```bash
      sudo install -m 644 /home/dockerapps/web/example.com/private/nginx/flow-ra.tpl /usr/local/hestia/data/templates/web/nginx/flow-ra.tpl
      sudo install -m 644 /home/dockerapps/web/example.com/private/nginx/flow-ra.stpl /usr/local/hestia/data/templates/web/nginx/flow-ra.stpl
      ```

      Шаблон `.tpl` перенаправляет HTTP на HTTPS и оставляет доступ к проверке Let’s Encrypt. Шаблон `.stpl` отдаёт `public_html` и проксирует API на `127.0.0.1:7777`, файлы на `127.0.0.1:7778`, выгрузки на `127.0.0.1:7779`. Если изменили эти порты в `configs.json`, обновите соответствующие адреса в `.stpl`.

   2. Назначьте домену `example.com` proxy-шаблон `flow-ra` через SSH или веб-панель:
      - **через SSH (CLI HestiaCP):**

        ```bash
        sudo /usr/local/hestia/bin/v-change-web-domain-proxy-tpl dockerapps example.com flow-ra
        ```

      - **через веб-панель HestiaCP:** под пользователем `dockerapps` откройте **Web → `example.com` → Edit**, в **Advanced Options → Proxy Template** выберите `flow-ra` и нажмите **Save**.

   3. Проверьте, что Nginx отдаёт сайт по HTTPS и корректно проксирует запросы к `backend_l1` (первая команда должна вернуть `HTTP 200`, вторая — JSON с настройками входа):

      ```bash
      curl -fsS -o /dev/null -w 'HTTP %{http_code}\n' https://example.com
      curl -fsS https://example.com/auth/getconfig && echo
      ```

6. Для сайта откройте порты HTTP и HTTPS. Для звонков разрешите [порты mediasoup](#порты-mediasoup-для-звонков). HTTP-порты backend опубликованы на `127.0.0.1`, а PostgreSQL, Redis и файловый сервис доступны во внутренней Docker-сети.

### Порты mediasoup для звонков

По умолчанию в `backend_l1.env` задано `RTC_PORT=44444` и `RTC_WORKERS=2`. Разрешите **44444–44445 по UDP и по TCP**. Каждый воркер использует один порт для обоих протоколов. Браузеры подключаются к этим портам напрямую. В `backend_l1.env.ANNOUNCED_IP` укажите статический публичный IP медиасервера.

В HestiaCP войдите как администратор и откройте **настройки сервера (шестерёнка) → Firewall → Add Rule**. Для публичных звонков создайте два правила **ACCEPT** с источником `0.0.0.0/0` и портами `44444-44445`. В одном правиле выберите **UDP**, во втором — **TCP**. Сохраните оба. [Правила файрвола HestiaCP](https://hestiacp.com/docs/server-administration/firewall#how-can-i-open-or-block-a-port-or-ip)

Те же правила можно добавить из терминала сервера.

```bash
sudo /usr/local/hestia/bin/v-add-firewall-rule ACCEPT 0.0.0.0/0 44444-44445 UDP 'Flow-ra WebRTC UDP'
sudo /usr/local/hestia/bin/v-add-firewall-rule ACCEPT 0.0.0.0/0 44444-44445 TCP 'Flow-ra WebRTC TCP'
```

Для другого числа воркеров используйте диапазон от `RTC_PORT` до `RTC_PORT + RTC_WORKERS - 1` включительно. Например, при `RTC_WORKERS=4` это **44444–44447**. `run_docker_prod.sh` публикует фактический диапазон контейнера по обоим протоколам и печатает его в строке `WebRTC:`.

Если у хостера есть внешний файрвол, разрешите тот же диапазон и в нём. Если сервер за NAT, пробросьте эти порты по UDP и TCP на сервер. Правила панели применяются к цепочке `INPUT`, а опубликованные порты Docker используют переадресацию через `FORWARD`. [Фильтрация трафика Docker](https://docs.docker.com/engine/network/firewall-iptables/)

### Видеокодеки звонков и сообщений

Для камеры и демонстрации экрана сервер выбирает общий видеокодек с учётом возможностей браузеров на отправку и приём. Приоритет — **H.264** (Constrained Baseline `42e01f`), затем **VP9** и **VP8**. Аппаратное ускорение зависит от устройства и браузера. Звук в звонках передаётся через Opus.

Если новый участник не поддерживает текущий кодек, комната по возможности переходит на общий формат. Во время переключения видео может ненадолго прерваться. Если общего кодека нет, остальные сохраняют текущий формат, а новый участник может продолжить разговор без передачи видео. Сервер `mediasoup` пересылает потоки без перекодирования.

При записи видеосообщений браузер сначала пробует H.264 в MP4, затем VP9 и VP8 в WebM. Если ни один разрешённый формат недоступен, приложение сообщает об этом и не начинает запись.

Чтобы использовать только VP9 и VP8 для звонков и новых видеосообщений, задайте `"RTC_H264_OFF": 1` в `env` сервиса `backend_l1` в `configs.json` и пересоздайте контейнер `backend_l1`. Браузер получает настройку при подключении. По умолчанию (`0` или переменная отсутствует) H.264 разрешён. Настройка не фильтрует вложения и не ограничивает воспроизведение ранее записанных видео.

[Патентные и лицензионные вопросы](codec_rights.md) зависят от способа использования программы и страны эксплуатации.

### Обновление и администрирование

Для полного запуска оставьте в корне `configs.json` значение `"restartOneProject": 0`. Чтобы обновить только фронтенд, задайте `"restartOneProject": "frontend"` и запустите скрипт от пользователя `dockerapps` в обновлённой рабочей копии с чистым статусом Git.

```bash
cd /home/dockerapps/web/example.com/private
./run_docker_prod.sh
```

Скрипт пересоберёт фронтенд и опубликует его в `frontend.docroot`. Все работающие контейнеры продолжат работу. Значения `"backend_l1"`, `"backend_l2"` и `"files"` пересобирают и заменяют только указанный контейнер в существующей сети production. PostgreSQL и Redis пересоздаются только при полном запуске. Для следующего полного запуска верните `"restartOneProject": 0`.

При переходе со старой установки перенесите действующие значения `POSTGRES_PASSWORD`, `PG_USER`, `PG_PWD` и `PG_DB` из локального `env.list` в поля `adminPassword`, `appUser`, `appPassword` и `database` блока `postgres`. Перенесите `REDIS_PASSWORD` в `redis.password`. Пока соответствующий блок отсутствует, скрипты поддерживают прежнюю настройку. Пустое поле в новом блоке требует заполнения.

При повторном полном запуске production-контейнеры пересоздаются с сохранением томов. Новый пароль Redis применяется при полном запуске. Для существующей базы смена паролей PostgreSQL выполняется отдельно в SQL. Миграции к существующей базе сценарий тоже не применяет. Имена production-контейнеров начинаются с `flow-ra_prod-`. При обновлении скрипт заменяет прежние контейнеры `flow-ra-prod-*` с меткой `flow-ra.environment=production`.

Если ранее уже запускались ресурсы `aeroponic-prod-*`, сценарий остановится до сборки. Их нельзя смешивать с новой сетью и пустыми volumes `flow-ra-prod-*`: сначала нужно вручную перенести данные старых volumes или удалить старое развёртывание после резервного копирования.

- **Администратор мессенджера:** сразу задайте учётной записи `admin` в Flow-ra свой email (в SQL-команде из блока [«Первый вход администратора мессенджера»](#первый-вход-администратора-мессенджера) выше для production замените имя контейнера на `flow-ra_prod-pg`) и смените пароль по умолчанию `111111` в настройках мессенджера или через «Забыли пароль?».
- **Регистрация:** в `configs_example.json` по умолчанию задано `REGISTRATION_OFF: 1` в `env` `backend_l1` — самостоятельная регистрация на странице входа выключена (ссылка скрыта, запрос отклоняется сервером). Администратор по-прежнему добавляет пользователей в разделе администрирования, «Забыли пароль?» работает. Чтобы разрешить самостоятельную регистрацию, задайте `REGISTRATION_OFF: 0`. После изменения пересоздайте контейнер `backend_l1` повторным запуском production-сценария.
- `RTC_H264_OFF` управляет использованием H.264 в звонках и при записи видеосообщений. См. раздел [«Видеокодеки звонков и сообщений»](#видеокодеки-звонков-и-сообщений).

При отключённой самостоятельной регистрации страница входа может показывать пояснение о личном использовании со ссылками на российское законодательство. В `configs.json` за это отвечает `frontend.env.VITE_PERSONAL_USE_NOTICE`: `1` показывает пояснение (по умолчанию), `0` скрывает. Настройка применяется при сборке фронтенда, а в режиме разработки — при перезапуске фронтенда с новым окружением. Доступность регистрации определяет `backend_l1.env.REGISTRATION_OFF`.

Контакты под формой входа задаются первыми тремя полями в корне `configs.json`. Для `contactTelegram` укажите полную ссылку, например `https://t.me/flowra_support`, для `contactVk` — `https://vk.com/flowra_chat`, для `contactEmail` — адрес вида `support@example.org`. Пустая строка скрывает соответствующую ссылку. Если пусты все три поля, строка контактов скрыта целиком. Значения применяются при следующей сборке фронтенда или пересоздании dev-контейнера фронтенда.

### Резервное копирование

Для резервного копирования Flow-ra, данных HestiaCP, вложений и системных настроек с отдельного ПК с Linux (по модели pull, без хранения ключа от ПК на сервере) используйте пошаговую инструкцию [create_pull-backup_flow_ra_hestiacp.md](create_pull-backup_flow_ra_hestiacp.md). Для переноса пользователей и сайтов HestiaCP на другой сервер см. также [hestiacp_restore.md](hestiacp_restore.md).

## Вход через корпоративный домен (LDAP / Active Directory)

По умолчанию выключен. Включается переменными окружения `backend_l2` в `configs.json` (после изменения пересоздайте контейнер `flow-ra_backend_l2`):

| Переменная | Значение |
|---|---|
| `LDAP_RUN` | `1` — вход через домен, иначе обычный вход (пароль приложения + код на email) |
| `LDAP_URL` | адрес контроллера домена: `ldaps://dc.corp.local:636` или `ldap://dc.corp.local:389` |
| `LDAP_DOMAIN` | DNS-имя домена: `corp.local` (вход по `login@corp.local`) |
| `LDAP_URL_ATTR` | база поиска пользователей: `DC=corp,DC=local` или `OU=Users,DC=corp,DC=local` |
| `LDAP_SA_LOGIN`, `LDAP_SA_PASS` | необязательно: учетная запись сервиса только для чтения каталога. С ней можно входить и по email (атрибут `mail`) |

Если `LDAP_RUN=1`, но не задан `LDAP_URL`, `LDAP_DOMAIN` или `LDAP_URL_ATTR`, работает обычный вход, а в журнал `backend_l2` пишется ошибка.

Как работает вход:
- пользователь вводит `login`, `DOMAIN\login`, `login@corp.local` или email; пароль проверяет контроллер домена и нигде не сохраняется; код на email не отправляется;
- при первом входе создаётся пользователь приложения: логин = `sAMAccountName`, ФИО = `displayName` (или `cn`), email и телефон из домена, случайный пароль. При следующих входах ФИО и email обновляются из домена;
- если в приложении уже есть активный пользователь с таким логином (без учёта регистра), вход выполняется в его учетную запись, вместе с его чатами и правами. Это касается и `admin`. Заблокированный в приложении пользователь войти не сможет;
- регистрация, восстановление и смена пароля в приложении отключены.

Пользователи, которых нет в домене, при включенном LDAP войти не смогут, в том числе `admin` из новой базы. Права «Администрирование пользователей» выдайте пользователю домена после его первого входа: строка в `rep_users_rights`, право 1004. Для `ldaps://` с сертификатом внутреннего центра сертификации задайте переменную `NODE_EXTRA_CA_CERTS`: путь к корневому сертификату внутри контейнера.

### Тестовый домен для разработки

Контейнер `flow-ra_d-ldap` (сетевое имя `d-ldap`, 172.18.0.9) — контроллер домена Samba AD с теми же атрибутами и ответами, что у Active Directory. Он включается блоком `ldap` в `configs.json` (пример — в `configs_example.json`):

- `run: 1` — `run_docker_dev.sh` поднимает контейнер; отдельно его можно пересоздать скриптом `./run_docker_ldap_dev.sh`;
- `forBackendL2: 1` — если в `env` `backend_l2` задано `LDAP_RUN: 1`, вход в приложение идёт через этот домен: его адрес и учетные записи заменяют `LDAP_URL`, `LDAP_DOMAIN`, `LDAP_URL_ATTR`, `LDAP_SA_*` из `env`. При `LDAP_RUN: 0` вход обычный, даже если контейнер запущен. После переключения перезапустите `run_docker_dev.sh`;
- `realm`, `netbios` — имя домена (по умолчанию `corp.local`, `CORP`, база поиска `DC=corp,DC=local`). Если их сменить, домен будет создан заново;
- `adminPass` — пароль `Administrator`; `saLogin`/`saPass` — учетная запись сервиса (`"saLogin":""` — режим без неё); `demoLogin`/`demoPass` — пользователь для ручного входа (по умолчанию `ivanov`);
- `port`/`portTls` — LDAP и LDAPS на `127.0.0.1` хоста (10389/10636) для просмотра каталога, например в Apache Directory Studio;
- `privileged: 1` — если домен не создаётся с `--cap-add SYS_ADMIN` (Samba хранит права в xattr `security.*`).

Домен и пользователи хранятся в volume `ldap-data`; создать заново: `docker rm -f flow-ra_d-ldap && docker volume rm ldap-data`, затем `./run_docker_ldap_dev.sh`. Контейнер только для разработки: простой вход по `ldap://` без шифрования разрешён, пароли лежат в `configs.json`.

## Автотесты

Playwright запускает сквозные и изолированные модульные тесты в контейнере `flow-ra_playwright`. После запуска стенда разработки (`./run_docker_dev.sh`) выполните эту команду из корня проекта.

```bash
./run_pw.sh
```

Скрипт использует локальный образ `playwright-novnc-base:v1.0`. Если образа нет, скрипт загружает его из локального архива или собирает из `playwright/Dockerfile.playwright-novnc-base`. Он также передаёт тестам настройки стенда и при первом запуске устанавливает зависимости.

**Для запуска и отладки рекомендуем VS Code с Dev Containers.**

Установите в VS Code расширение **Dev Containers** (`ms-vscode-remote.remote-containers`, ранее *Remote - Containers*). Для подключения через боковую панель рекомендуем также установить набор расширений **Docker** (`ms-azuretools.vscode-docker`), в который входит **Container Tools**.

- **Через меню контейнера.** На боковой панели VS Code откройте **Container Explorer**. В разделе **Containers** щёлкните правой кнопкой мыши по `flow-ra_playwright` и выберите **Attach Visual Studio Code**.
- **Через палитру команд.** Нажмите `F1`, выберите **Dev Containers: Attach to Running Container...**, затем `flow-ra_playwright`.

1. После подключения откройте в VS Code папку `/output` (на хосте она соответствует `playwright/src`).
2. На панели **Testing** запустите отдельный тест или весь набор. Для отладки с точками останова выберите **Debug Test**. Чтобы видеть окно Chromium, включите **Show Browser** и откройте ссылку noVNC из вывода `run_pw.sh`. Если порт `7900` занят, Docker выберет другой локальный порт.

При старте контейнера скрипт в фоне проверяет и при необходимости устанавливает **Playwright Test for VSCode** (`ms-playwright.playwright`). На чистом томе он дожидается первого подключения через Dev Containers, когда появляется VS Code Server. Расширение сохраняется в томе `vscode-server-cache`.

**Из терминала** можно запустить весь набор без VS Code.

```bash
docker exec -w /output flow-ra_playwright npm test
```

Чтобы запустить отдельный набор, замените `npm test` одной из следующих команд.

- `npm run test:auth` — вход, регистрация, 2FA, чаты и администрирование
- `npm run test:videocall` — звонки, демонстрация экрана и личные комнаты
- `npm run test:regoff` — запрет регистрации при `REGISTRATION_OFF=1`
- `npm run test:security` — изоляция сессий, права доступа и целостность данных
- `npm run test:unit` — изолированные проверки серверных модулей и скриптов конфигурации

При `LDAP_RUN=1` тесты используют настройки `backend_l2`, создают пользователей в каталоге по `ldaps://` и проверяют доменный вход без кода из письма, блокировку учётных записей и обновление ФИО. Для тестового домена `flow-ra_d-ldap` скрипт передаёт `LDAP_TEST_*` автоматически.

Подробнее о запуске и пересоздании контейнеров после изменения `configs.json` см. в [playwright/readme.md](playwright/readme.md).

## Юридическое замечание

Автор распространяет программу и не управляет чужими серверами. Тот, кто запускает публичный сервер, сам отвечает за соблюдение законов своей страны: о персональных данных, о связи, об организаторах распространения информации и т. п. В России это, в частности, 149-ФЗ и 152-ФЗ.

## Лицензия

Copyright © 2021–2026 Evgenyi Rassadnikov.

Программа распространяется по лицензии **GNU Affero General Public License v3.0** ([LICENSE](LICENSE)). Если вы изменяете программу и даёте другим пользоваться ею по сети, вы обязаны предоставить им исходный код своей версии.

**Коммерческая лицензия.** Компаниям, которым условия AGPL не подходят (закрытые доработки, встраивание в собственный продукт), доступна коммерческая лицензия. Напишите автору через Issues репозитория.

**Книга «Объёмное мышление: взгляд ИИ».** © Евгений Алексеевич Рассадников. Авторский текст, его английский и китайский переводы и авторские иллюстрации распространяются по [Creative Commons Attribution 4.0 International (CC BY 4.0)](https://creativecommons.org/licenses/by/4.0/). Их можно копировать, переводить и перерабатывать, в том числе в коммерческих целях. При распространении укажите автора, дайте ссылку на лицензию и отметьте внесённые изменения. Сторонние цитаты, включая строки из песни «Borders» M.I.A. и их переводы, исключены из этой лицензии.

Как предложить изменения — [CONTRIBUTING.md](CONTRIBUTING.md). Как сообщить об уязвимости — [SECURITY.md](SECURITY.md).
