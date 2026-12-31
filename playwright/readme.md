# Playwright E2E в Docker

## Запуск контейнера и тестов

После запуска стенда разработки (`./run_docker_dev.sh`) выполните эту команду из корня проекта.

```bash
./run_pw.sh
```

Скрипт подготавливает и запускает контейнер `flow-ra_playwright`. Файлы из `playwright/src` доступны в нём по пути `/output`. Если отсутствует `node_modules/.package-lock.json` или пакет `@playwright/test`, скрипт выполняет `npm ci --include=dev` в этом каталоге.

### Базовый образ

`run_pw.sh` использует локальный образ `playwright-novnc-base:v1.0`. Если образа нет, скрипт пробует загрузить его из `playwright/playwright-novnc-base-v1.0.tar.gz`. Если архив отсутствует, повреждён или не содержит нужного тега, скрипт собирает образ из `playwright/Dockerfile.playwright-novnc-base`. Для первой сборки нужен доступ в интернет. При следующих запусках Docker использует готовый образ.

### Рекомендуем запускать и отлаживать тесты через Dev Containers

Установите в VS Code расширение **Dev Containers** (`ms-vscode-remote.remote-containers`, ранее *Remote - Containers*). Для подключения через боковую панель рекомендуем также установить набор расширений **Docker** (`ms-azuretools.vscode-docker`), в который входит **Container Tools**.

- **Через меню контейнера.** На боковой панели VS Code откройте **Container Explorer**. В разделе **Containers** щёлкните правой кнопкой мыши по `flow-ra_playwright` и выберите **Attach Visual Studio Code**.
- **Через палитру команд.** Нажмите `F1`, выберите **Dev Containers: Attach to Running Container...**, затем `flow-ra_playwright`.

1. После подключения откройте в VS Code папку `/output` (на хосте она соответствует `playwright/src`).
2. На панели **Testing** можно запустить один тест или весь набор. Для пошаговой отладки поставьте точку останова и выберите **Debug Test**.
3. Чтобы видеть окно Chromium, включите **Show Browser** на панели Playwright и откройте на машине с Docker ссылку noVNC из вывода `run_pw.sh`.

По умолчанию noVNC доступен по адресу `http://127.0.0.1:7900/vnc.html`. Если порт `7900` занят, скрипт повторяет запуск со свободным портом на `127.0.0.1` и выводит актуальную ссылку. Узнать адрес и порт запущенного контейнера можно командой `docker port flow-ra_playwright 7900/tcp`.

В папке `/output` автоматическое перенаправление порта `7900` в VS Code отключено. Если VS Code восстановил старое перенаправление, его можно остановить на вкладке **Порты**. При следующем запуске `run_pw.sh` снова попробует занять `7900`.

При старте контейнера фоновый скрипт проверяет через VS Code Server, установлено ли расширение **Playwright Test for VSCode** (`ms-playwright.playwright`). Если расширения нет, скрипт устанавливает его из Marketplace и повторно проверяет список расширений. При первом подключении Dev Containers устанавливает сам VS Code Server. Скрипт дожидается его в фоне, поэтому повторно запускать `run_pw.sh` не нужно. Расширение сохраняется в томе `vscode-server-cache`.

Если тесты не появились, проверьте журнал `docker logs flow-ra_playwright`. После установки может понадобиться команда **Developer: Reload Window**. Если Marketplace недоступен из контейнера, расширение можно установить вручную в подключённом окне VS Code. В `/output/.vscode/extensions.json` оно указано в рекомендациях. Запуск из терминала доступен и без VS Code.

### Запуск из терминала

Первая команда запускает все тесты. Остальные запускают отдельные наборы.

```bash
docker exec -w /output flow-ra_playwright npm test
docker exec -w /output flow-ra_playwright npm run test:auth
docker exec -w /output flow-ra_playwright npm run test:videocall
docker exec -w /output flow-ra_playwright npm run test:regoff
docker exec -w /output flow-ra_playwright npm run test:security
docker exec -w /output flow-ra_playwright npm run test:pwa
docker exec -w /output flow-ra_playwright npm run test:unit
```

### Установка Flow-Ra как PWA

`npm run test:pwa` запускает `tests/pwaInstall.spec.ts` для настольного Chromium и эмуляции Pixel 5. Тесты интерфейса воспроизводят ответы на запрос установки и проверяют кнопку при входе, восстановлении сессии и переходах по меню. Варианты Safari проверяют инструкции с подменой признаков браузера в Chromium.

В настольном проекте есть отдельный сценарий с полным Chrome for Testing и временным профилем. Для него нужен доверенный сертификат стенда. В Docker сертификат импортируется при запуске контейнера. Если доступен только `chromium-headless-shell`, установите полный браузер командой `npx playwright install chromium` в окружении Playwright.

В этом сценарии Chrome сам проверяет доступность установки и выдаёт `beforeinstallprompt`. Флаг `--bypass-app-banner-engagement-checks` снимает ожидание повторных посещений. Через DevTools тест устанавливает PWA, выбирает запуск в отдельном окне, проверяет сессию, открытие без сети и восстановление связи, затем удаляет и повторно устанавливает PWA. В конце тест удаляет приложение и временный профиль.

#### Проверка на устройствах

Для проверки системного диалога, значка и запуска с него используйте тестовый аккаунт и отдельный профиль с доступом к сайту по HTTPS. Запишите ОС, версию браузера и результат каждого шага.

1. В Chrome на macOS и Android дождитесь предложения установки. Проверьте кнопку на странице входа, затем внизу меню контактов и после перезагрузки авторизованной вкладки. Нажмите кнопку и отмените системный запрос. Кнопка должна исчезнуть до нового предложения браузера. Для проверки подтверждения можно использовать второй чистый профиль.
2. Подтвердите установку в Chrome. Проверьте имя и значок Flow-Ra, исчезновение кнопки, запуск с ярлыка в отдельном окне и восстановление сессии.
3. В Safari на macOS сверьте инструкцию с командой «Добавить в Dock», на iPhone и iPad с «Поделиться» → «На экран „Домой“». Завершите установку через меню Safari и проверьте запуск с нового значка. В отдельном окне кнопка установки должна исчезнуть.
4. В каждом установленном приложении войдите при необходимости, дождитесь загрузки контактов, закройте окно, отключите сеть и снова запустите приложение с ярлыка. Ожидается оболочка с индикатором «Нет соединения». Восстановите сеть и проверьте возврат к контактам без повторного ввода пароля.
5. Удалите тестовое приложение средствами платформы и проверьте повторную установку.

---

## Когда обязательно пересоздавать контейнеры

> **Важно:** обычный `docker restart <контейнер>` **не обновляет** переменные окружения из `configs.json`, не переподключает контейнер к пересозданной сети `nw-r-chat` и не обновляет копии модулей `backend_l2`. Во всех перечисленных ниже случаях контейнер нужно именно **пересоздать** соответствующим скриптом (`run_docker_dev.sh` и/или `run_pw.sh`).
>
> Порядок всегда один: сначала `bash ./run_docker_dev.sh`, затем `bash ./run_pw.sh`.

| Что изменилось | Нужно пересоздать стенд (`run_docker_dev.sh`) | Нужно пересоздать `flow-ra_playwright` (`run_pw.sh`) | Почему |
| --- | --- | --- | --- |
| **Включение / отключение регистрации** (`backend_l1.env.REGISTRATION_OFF`) | **Да** (`backend_l1`: целиком или с `"restartOneProject": "backend_l1"`) | **Только при полном `run_docker_dev.sh`** (при `restartOneProject: "backend_l1"` — **не нужно**) | `REGISTRATION_OFF` читается `backend_l1` из `--env-file` при создании контейнера. Тесты узнают режим динамически по `/auth/getconfig`, поэтому при точечном пересоздании одного `backend_l1` перезапускать `playwright` не требуется. |
| **Отключение H.264 в звонках и при записи видеосообщений** (`backend_l1.env.RTC_H264_OFF`) | **Да** (`backend_l1`: целиком или с `"restartOneProject": "backend_l1"`) | **Только при полном `run_docker_dev.sh`** (при `restartOneProject: "backend_l1"` — **не нужно**) | `RTC_H264_OFF` читается `backend_l1` при создании контейнера и передаётся клиенту в `authRes`. Тесты звонков и записи видеосообщений узнают режим динамически через `ws.isRtcH264Off()`, поэтому при точечном пересоздании `backend_l1` перезапускать `playwright` не требуется. |
| **Включение / отключение LDAP** (`backend_l2.env.LDAP_RUN`, `LDAP_*`, блок `ldap` в `configs.json`) | **Да** (полный `run_docker_dev.sh`) | **Да (обязательно)** | `run_docker_dev.sh` поднимает/удаляет `flow-ra_d-ldap` и обновляет `LDAP_*` у `backend_l2`. `run_pw.sh` передаёт `LDAP_RUN`, `LDAP_*` и `LDAP_TEST_*` в `--env-file` контейнера `flow-ra_playwright` — тесты определяют режим LDAP именно по этим переменным окружения (`tests/utils/ldap.ts`). |
| **Полный перезапуск стенда** (`run_docker_dev.sh` с `"restartOneProject": 0`) | — | **Да (обязательно)** | При полном запуске `run_docker_dev.sh` удаляет и пересоздаёт сеть `nw-r-chat`, отключая от неё старые контейнеры. Старый `flow-ra_playwright` теряет связь с `nginx-dev`, `d-pg`, `d-redis` и `d-ldap`. |
| **Настройки PostgreSQL, Redis, почты и прочие `backend_l2.env`** (`postgres.*`, `redis.*`, `mailpit.*`, `MAX_GROUPS_PER_USER` и т.п.) | **Да** (`backend_l2` / полный запуск) | **Да (обязательно)** | `run_pw.sh` собирает `--env-file` для `flow-ra_playwright` из `configs.json` (`postgres` + `backend_l2.env`); тесты напрямую подключаются к `d-pg` и `d-redis`. |
| **Изменения в `backend_l2/{services,configs,db_apis,forApi,api}`, `backend_l1/{services,controllers,configs}`, `files/controllers`, `scripts/{database-env.sh,docker-service-resources.jq}`** | По необходимости (`backend_l2` / `backend_l1` / `files`) | **Да (для изолированных и DB/Redis проверок)** | Эти каталоги не примонтированы в `playwright`, а копируются в `playwright/src/{services,configs,db_apis,repo_src}` во время работы `run_pw.sh`. |
| **Перевыпуск корневого dev-CA** (`nginx-dev/certs/ca/rootCA.crt`) | **Да** (`nginx-dev`) | **Да (обязательно)** | `run_pw.sh` копирует `rootCA.crt` в `playwright/cert.pem`, а при старте контейнера запускается `/usr/local/bin/import-cert.sh` для добавления CA в доверенные сертификаты Chromium. |
| **Изменения `frontend.env`** (например, `VITE_PERSONAL_USE_NOTICE`, контакты `contactTelegram`/`contactVk`/`contactEmail`) | **Да** (`frontend`: целиком или `"restartOneProject": "frontend"`) | **Только при полном `run_docker_dev.sh`** | Переменные передаются в контейнер `frontend` при его создании. |
| **Обновление зависимостей `playwright/src/package.json`** | Нет | При смене версии Playwright | Чтобы обновить уже установленные пакеты, выполните `docker exec -w /output flow-ra_playwright npm ci --include=dev`. Версия `@playwright/test` должна совпадать с версией Playwright в образе. Если локальный образ с заданным тегом уже есть, `run_pw.sh` использует его даже после изменения Dockerfile. |

### Детали по частым сценариям

1. **Переключение регистрации (`REGISTRATION_OFF`: `0` ↔ `1`):**
   - Быстрый способ (без пересоздания `playwright`): поменять `REGISTRATION_OFF` в `configs.json`, выставить `"restartOneProject": "backend_l1"`, выполнить `bash ./run_docker_dev.sh` (потом вернуть `"restartOneProject": 0`). Контейнер `flow-ra_playwright` перезапускать не нужно.
   - Полный способ (`"restartOneProject": 0`): выполнить `bash ./run_docker_dev.sh`, затем **обязательно** `bash ./run_pw.sh`.
   - Тест `npm run test:regoff` (`tests/registrationOff.spec.ts`) выполняется только при `REGISTRATION_OFF=1`, при `0` пропускается.

2. **Переключение LDAP (`LDAP_RUN`: `0` ↔ `1` или `ldap.run` / `ldap.forBackendL2`):**
   - Всегда нужны оба шага: `bash ./run_docker_dev.sh` (с `"restartOneProject": 0`, чтобы корректно поднялся/удалился `flow-ra_d-ldap` и обновился `backend_l2`), а затем `bash ./run_pw.sh`.
   - Если забыть перезапустить `run_pw.sh`, тесты продолжат работать в прежнем режиме (например, будут пытаться регистрировать пользователей через форму при включённом LDAP или, наоборот, обращаться к `d-ldap` при выключенном).

3. **Когда перезапускать `flow-ra_playwright` НЕ нужно:**
   - При редактировании файлов тестов и утилит в `playwright/src/tests/**` — каталог примонтирован в `/output` напрямую.
   - При точечном пересоздании одного контейнера приложения (`"restartOneProject": "backend_l1"`, `"frontend"`, `"files"`), если не менялись `backend_l2.env`, `postgres`, `ldap`, `rootCA.crt` и копируемые в `run_pw.sh` исходники узлов (`playwright/src/{services,configs,db_apis,repo_src}`).
