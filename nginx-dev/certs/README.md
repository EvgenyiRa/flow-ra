# HTTPS-сертификаты для локальной разработки (nginx-dev)

## Схема

```
ca/rootCA.crt  «Flow-Ra Dev Local CA»  (CA:TRUE, 10 лет)
   │  подписывает (ключом ca/rootCA.key)
   ▼
selfsigned.crt  CN=localhost  (CA:FALSE, 825 дней, все имена и IP в SAN)
```

- **Корневой CA** (`ca/rootCA.crt`) один раз устанавливается доверенным на компьютеры, телефоны и в контейнер тестов. Больше он ни для чего не нужен.
- **Серверный сертификат** (`selfsigned.crt` + `selfsigned.key`) отдаёт nginx. Браузер видит, что сертификат подписан доверенным CA, сверяет имя хоста с SAN и принимает соединение.
- Серверный сертификат можно перевыпускать сколько угодно (добавить имя или IP, продлить). Пока CA прежний, на устройствах ничего менять не нужно.

Название `selfsigned.*` осталось от прежней схемы, чтобы не менять конфиг nginx. Самоподписанным сертификат больше не является.

## Файлы

| Файл | Что это | В git |
|---|---|---|
| `ca/rootCA.crt` | корневой сертификат CA (публичный, его раздают на устройства) | нет (у каждого разработчика свой CA) |
| `ca/rootCA.key` | **закрытый ключ CA, секрет** | нет (`.gitignore`) |
| `ca/rootCA.srl` | счётчик серийных номеров выданных сертификатов | нет |
| `ca/server.ext` | расширения серверного сертификата: **список имён и IP (SAN)** | да |
| `selfsigned.crt` / `selfsigned.key` | серверный сертификат и ключ для nginx | нет |
| `gen_dev_certs.sh` | создаёт CA и серверный сертификат, если их нет | да |
| `backup/` | старые версии | нет |

Перед запуском nginx-dev сценарий `run_docker_dev.sh` вызывает `gen_dev_certs.sh`. При первом запуске в чистом клоне он создаёт локальный CA и серверный сертификат. Установите `ca/rootCA.crt` доверенным на свои устройства (раздел «Установка корневого CA на устройства»).

## Где используются

- `run_docker_dev.sh` подключает к контейнеру `flow-ra_nginx-dev` два файла в режиме чтения — `selfsigned.crt` и `selfsigned.key`. Корневой ключ CA остаётся на машине разработчика.
- **Тесты Playwright**: `run_pw.sh` копирует `ca/rootCA.crt` в `playwright/cert.pem`, а `Dockerfile.playwright-novnc` делает его доверенным в контейнере. Туда должен попадать именно CA, а не `selfsigned.crt`: серверный сертификат не может быть доверенным корнем, и без CA браузер выдаёт ошибку (например, не регистрируется Service Worker).
- **Ваши браузеры и устройства**: на них установлен `ca/rootCA.crt` (см. ниже).

Все команды ниже выполняются из папки `nginx-dev/certs`. Нужен OpenSSL 1.1.1 или новее.

## 1. Перевыпуск серверного сертификата (обычный случай)

Когда нужен: добавить имя хоста или IP, истёк срок.
Что нужно: файл `ca/rootCA.key`. Его нет в git, он лежит только на машине, где создавали CA. Если ключа нет, переходите к разделу 2.

**1.1. Впишите нужные имена и IP** в строку `subjectAltName` файла `ca/server.ext`:

```
basicConstraints=critical,CA:FALSE
keyUsage=critical,digitalSignature,keyEncipherment
extendedKeyUsage=serverAuth
subjectAltName=DNS:localhost,DNS:nginx-dev,IP:127.0.0.1,IP:172.18.0.12,IP:192.168.1.59,IP:192.168.0.102
```

- `DNS:` — имена хостов, `IP:` — адреса. Браузеры проверяют **только SAN**, поле CN они не смотрят.
- `CA:FALSE` и `serverAuth` означают, что это сертификат сервера, а не CA. Firefox не принимает сертификат CA в роли серверного.

**1.2. Выпустите сертификат:**

```bash
# сохранить старые версии
mkdir -p backup
cp selfsigned.crt "backup/selfsigned.crt.$(date +%F)"
cp selfsigned.key "backup/selfsigned.key.$(date +%F)"

# новый ключ сервера + запрос на сертификат (CSR)
openssl req -new -newkey rsa:2048 -nodes -keyout selfsigned.key \
  -out server.csr -subj "/CN=localhost"

# CA подписывает запрос; расширения (SAN и т.д.) берутся из ca/server.ext
# срок не больше 825 дней: сертификаты с большим сроком отвергают iOS и macOS
openssl x509 -req -in server.csr -CA ca/rootCA.crt -CAkey ca/rootCA.key \
  -CAcreateserial -out selfsigned.crt -days 825 -sha256 -extfile ca/server.ext

rm server.csr
chmod 600 selfsigned.key
```

**1.3.** Проверьте сертификат по разделу «Проверка». Из корня проекта запустите `./run_docker_dev.sh`, чтобы пересоздать контейнер с новым сертификатом.
На устройствах и в тестах ничего менять не нужно: CA прежний.

## 2. Выпуск с нуля (новый CA)

Когда нужен: `ca/rootCA.key` потерян или мог утечь, истёк срок CA, клон репозитория без ключа.

**2.1. Создайте корневой CA:**

```bash
mkdir -p ca backup
# старый CA (если есть) - в backup
[ -f ca/rootCA.crt ] && cp ca/rootCA.crt "backup/rootCA.crt.$(date +%F)"

# самоподписанный CA на 10 лет; keyCertSign - право подписывать другие сертификаты
openssl req -x509 -newkey rsa:2048 -nodes -sha256 -days 3650 \
  -keyout ca/rootCA.key -out ca/rootCA.crt \
  -subj "/CN=Flow-Ra Dev Local CA/O=flow-ra dev" \
  -addext "basicConstraints=critical,CA:TRUE" \
  -addext "keyUsage=critical,keyCertSign,cRLSign"

chmod 600 ca/rootCA.key
rm -f ca/rootCA.srl
```

**2.2. Выпустите серверный сертификат** по шагам раздела 1 (`ca/server.ext` при необходимости создайте с содержимым из 1.1).

**2.3. Примените:**
- в git ничего не коммитится: ключи и сертификаты лежат только локально (`.gitignore`);
- пересоздайте nginx-dev командой `./run_docker_dev.sh` из корня проекта;
- тесты: `./run_pw.sh` сам скопирует новый CA;
- **на всех устройствах** удалите старый «Flow-Ra Dev Local CA» и установите новый `ca/rootCA.crt`.

## Проверка

```bash
# цепочка, имя хоста и назначение сертификата
openssl verify -CAfile ca/rootCA.crt -purpose sslserver -verify_hostname nginx-dev selfsigned.crt
# ожидается: selfsigned.crt: OK

# содержимое: кем подписан, срок, имена и IP
openssl x509 -in selfsigned.crt -noout -subject -issuer -dates -ext subjectAltName

# ключ соответствует сертификату (две одинаковые строки)
openssl x509 -in selfsigned.crt -noout -pubkey | sha256sum
openssl pkey -in selfsigned.key -pubout | sha256sum

# что реально отдаёт запущенный nginx-dev (с хоста, порт 443 опубликован)
openssl s_client -connect 127.0.0.1:443 -servername nginx-dev \
  -CAfile ca/rootCA.crt -verify_hostname nginx-dev </dev/null 2>/dev/null | grep "Verify return code"
# ожидается: Verify return code: 0 (ok)
```

## Установка корневого CA на устройства

Устанавливается только `ca/rootCA.crt`, один раз на каждое устройство.

- **Linux (система):** `sudo cp ca/rootCA.crt /usr/local/share/ca-certificates/flow-ra-dev-ca.crt && sudo update-ca-certificates`
- **Linux (Chrome/Chromium, хранилище NSS):** `certutil -d sql:$HOME/.pki/nssdb -A -t "C,," -n "Flow-Ra Dev Local CA" -i ca/rootCA.crt` (пакет `libnss3-tools`)
- **Windows (Chrome, Edge):** двойной клик по `rootCA.crt` → «Установить сертификат» → «Локальный компьютер» → «Доверенные корневые центры сертификации».
- **macOS:** «Связка ключей» → связка «Система» → импортировать файл → в свойствах сертификата выбрать «Всегда доверять».
- **Firefox (своё хранилище):** Настройки → Приватность и защита → Сертификаты → Просмотр сертификатов → Центры сертификации → Импортировать → отметить «доверять при идентификации веб-сайтов».
- **Android:** Настройки → Безопасность → Шифрование и учётные данные → Установить сертификат → «Сертификат ЦС» (путь зависит от версии Android).
- **iOS:** передать файл на устройство → Настройки → «Профиль загружен» → Установить. Затем Настройки → Основные → Об этом устройстве → Доверие сертификатам → включить «Flow-Ra Dev Local CA».

## Безопасность

- `ca/rootCA.key` — главный секрет. С ним можно выпустить сертификат на **любой** сайт (например, банк), и все устройства с установленным CA ему поверят. Не коммитить, не пересылать, не класть в образы.
- После перехода со старой рабочей копии, в которой `selfsigned.key` отслеживался Git, перевыпустите серверный ключ и сертификат по разделу 1.
