# Playwright E2E в Docker

## Базовый образ

Создание образа:

```bash
docker build -f ./Dockerfile.playwright-novnc-base -t playwright-novnc-base:v1.0 .
docker build -f ./Dockerfile.playwright-novnc-base -t playwright-novnc-base:v1.0 --no-cache .
```

Сохранение образа в архив:

```bash
docker save playwright-novnc-base:v1.0 | gzip > playwright-novnc-base-v1.0.tar.gz
```

## Запуск контейнера и тестов

Из корня проекта (после запуска стенда `bash ./run_docker_dev.sh`):

```bash
bash ./run_pw.sh
```

Запуск тестов внутри контейнера `flow-ra_playwright` (каталог `/output` соответствует `playwright/src` на хосте):

```bash
docker exec -w /output flow-ra_playwright npm test
docker exec -w /output flow-ra_playwright npm run test:auth
docker exec -w /output flow-ra_playwright npm run test:videocall
docker exec -w /output flow-ra_playwright npm run test:regoff
docker exec -w /output flow-ra_playwright npm run test:security
docker exec -w /output flow-ra_playwright npm run test:unit
```

---

## Когда обязательно пересоздавать контейнеры

> **Важно:** обычный `docker restart <контейнер>` **не обновляет** переменные окружения из `configs.json`, не переподключает контейнер к пересозданной сети `nw-r-chat` и не обновляет копии модулей `backend_l2`. Во всех перечисленных ниже случаях контейнер нужно именно **пересоздать** соответствующим скриптом (`run_docker_dev.sh` и/или `run_pw.sh`).
>
> Порядок всегда один: сначала `bash ./run_docker_dev.sh`, затем `bash ./run_pw.sh`.

| Что изменилось | Нужно пересоздать стенд (`run_docker_dev.sh`) | Нужно пересоздать `flow-ra_playwright` (`run_pw.sh`) | Почему |
| --- | --- | --- | --- |
| **Включение / отключение регистрации** (`backend_l1.env.REGISTRATION_OFF`) | **Да** (`backend_l1`: целиком или с `"restartOneProject": "backend_l1"`) | **Только при полном `run_docker_dev.sh`** (при `restartOneProject: "backend_l1"` — **не нужно**) | `REGISTRATION_OFF` читается `backend_l1` из `--env-file` при создании контейнера. Тесты узнают режим динамически по `/auth/getconfig`, поэтому при точечном пересоздании одного `backend_l1` перезапускать `playwright` не требуется. |
| **Включение / отключение LDAP** (`backend_l2.env.LDAP_RUN`, `LDAP_*`, блок `ldap` в `configs.json`) | **Да** (полный `run_docker_dev.sh`) | **Да (обязательно)** | `run_docker_dev.sh` поднимает/удаляет `flow-ra_d-ldap` и обновляет `LDAP_*` у `backend_l2`. `run_pw.sh` передаёт `LDAP_RUN`, `LDAP_*` и `LDAP_TEST_*` в `--env-file` контейнера `flow-ra_playwright` — тесты определяют режим LDAP именно по этим переменным окружения (`tests/utils/ldap.ts`). |
| **Полный перезапуск стенда** (`run_docker_dev.sh` с `"restartOneProject": 0`) | — | **Да (обязательно)** | При полном запуске `run_docker_dev.sh` удаляет и пересоздаёт сеть `nw-r-chat`, отключая от неё старые контейнеры. Старый `flow-ra_playwright` теряет связь с `nginx-dev`, `d-pg`, `d-redis` и `d-ldap`. |
| **Настройки PostgreSQL, Redis, почты и прочие `backend_l2.env`** (`postgres.*`, `redis.*`, `mailpit.*`, `MAX_GROUPS_PER_USER` и т.п.) | **Да** (`backend_l2` / полный запуск) | **Да (обязательно)** | `run_pw.sh` собирает `--env-file` для `flow-ra_playwright` из `configs.json` (`postgres` + `backend_l2.env`); тесты напрямую подключаются к `d-pg` и `d-redis`. |
| **Изменения в `backend_l2/{services,configs,db_apis,forApi,api}`, `backend_l1/{services,controllers,configs}`, `files/controllers`, `scripts/{database-env.sh,docker-service-resources.jq}`** | По необходимости (`backend_l2` / `backend_l1` / `files`) | **Да (для изолированных и DB/Redis проверок)** | Эти каталоги не примонтированы в `playwright`, а копируются в `playwright/src/{services,configs,db_apis,repo_src}` во время работы `run_pw.sh`. |
| **Перевыпуск корневого dev-CA** (`nginx-dev/certs/ca/rootCA.crt`) | **Да** (`nginx-dev`) | **Да (обязательно)** | `run_pw.sh` копирует `rootCA.crt` в `playwright/cert.pem`, а при старте контейнера запускается `/usr/local/bin/import-cert.sh` для добавления CA в доверенные сертификаты Chromium. |
| **Изменения `frontend.env`** (например, `VITE_PERSONAL_USE_NOTICE`, контакты `contactTelegram`/`contactVk`/`contactEmail`) | **Да** (`frontend`: целиком или `"restartOneProject": "frontend"`) | **Только при полном `run_docker_dev.sh`** | Переменные передаются в контейнер `frontend` при его создании. |
| **Обновление зависимостей `playwright/src/package.json`** | Нет | Зависит от изменения | При изменении обычных npm-пакетов достаточно выполнить `docker exec -w /output flow-ra_playwright npm ci --include=dev` (или удалить `playwright/src/node_modules` и запустить `run_pw.sh`). При смене версии `@playwright/test` (сейчас `1.60.0`) нужно пересобрать базовый образ `Dockerfile.playwright-novnc-base` и перезапустить `run_pw.sh`. |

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
