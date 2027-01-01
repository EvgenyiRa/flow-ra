# Контракты HTTP, WebSocket и мутаций данных (Задача 0.7)

Машиночитаемая версия: [http_ws_contracts.json](http_ws_contracts.json).

## Сетевые границы и доверие
- `getIP`: Берётся последний адрес X-Forwarded-For только если remoteAddress — доверенный прокси (127.0.0.1, ::1, внутренний префикс CLIENT_IP кроме ...1, TRUSTED_PROXY_IPS); ::ffff: префикс снимается.
- `isGatewayPeer`: X-Forwarded-For должен отсутствовать; remoteAddress обязан попадать в CLIENT_IP (кроме ...1). В Rust добавляется обязательный заголовок авторизации с общим секретом L2->L1 до WS upgrade и POST /export/push.
- Доступ к `files`: В prod порт :3778 доступен только L1 и L2 (для L2 разрешён только POST /files/del). В dev допускаются прямые проверки Playwright.
- Доступ к PostgreSQL: pg_hba.prod.conf разрешает доступ к PG16 только с адреса L2 (172.20.0.20/32).

## WebSocket контракты
- **`/api` (:7777)**: лимит кадра `1 MiB`, причина закрытия `≤ 123` байт UTF-8; бинарный ответ `[u32 BE headerLen][UTF-8 header][MessagePack]`.
- **`/gateway` (:7777)**: subprotocol `echo-protocol`, лимит `32 MiB`, keepalive `10s / 5s`; в Rust обязательный секрет L2→L1 в заголовке до upgrade.

## HTTP маршруты L1 (14)
| Порт | Метод | Путь | Авторизация / ограничения | Коды ответа |
|---|---|---|---|---|
| :7777 | `POST` | `/auth/get_captcha` | 1 per 3s per IP (captcha_b_<ip> EX 3) | OK: `200` / ERR: `404` |
| :7777 | `POST` | `/auth/gen` | REGISTRATION_OFF checked before captcha for setUser; captchaMaxErr=3, captchaMaxUse=3; aborted on client close | OK: `200` / ERR: `404` |
| :7777 | `GET` | `/auth/getpwapubkey` | Публичный | OK: `200` / ERR: `—` |
| :7777 | `GET` | `/auth/getconfig` | Публичный | OK: `200` / ERR: `—` |
| :7777 | `POST` | `/auth/delmsgstateuser` | userHash (128 hex, rep_users.hash) | OK: `200` / ERR: `404` |
| :7778 | `POST` | `/files/set` | cookie fkey === header token + chat.checkMember | OK: `200` / ERR: `400` |
| :7778 | `GET` | `/files/get` | cookie fkey + Redis usr_<key> + chat.getMsgForMedia | OK: `200,206` / ERR: `404,416` |
| :7778 | `GET` | `/files/getphotouser` | cookie fkey + Redis usr_<key> + chat.checkAccessPhoto | OK: `200` / ERR: `404` |
| :7778 | `POST` | `/files/setphotouser` | cookie fkey === header token + Redis usr_<key> | OK: `200` / ERR: `400` |
| :7778 | `GET` | `/files/getphotogroup` | cookie fkey + Redis usr_<key> + chat.getGroupExists (incl. 10m private preview of main photo) | OK: `200` / ERR: `404` |
| :7778 | `POST` | `/files/setphotogroup` | cookie fkey === header token + header groupid + Redis usr_<key> | OK: `200` / ERR: `400` |
| :7779 | `POST` | `/export/push` | isGatewayPeer + L2->L1 secret + header X-Export-Key (48 hex) + atomic Redis GET+DEL exportTicket_<key> | OK: `200` (stream `ready/go/done`) / ERR: `403,404,500` |
| :7779 | `HEAD` | `/export/get` | Публичный | OK: `204` / ERR: `404` |
| :7779 | `GET` | `/export/get` | Публичный | OK: `200` / ERR: `404` |

## HTTP маршруты `files` (:3778, 11 маршрутов)
| Метод | Путь | Вход | Коды | Примечания |
|---|---|---|---|---|
| `POST` | `/files/get` | `{type:"base64"|"base64safe"|"text"|"binary", path:string|string[]}` | OK: `200` / ERR: `400` | Single path returns {result,mimeType} or raw binary; array path returns {result:zipBase64}; missing file returns 200 {message}; path outside storage returns 400 |
| `POST` | `/files/getlong` | `{path}` | OK: `200,206` / ERR: `400,404,416` | Video paths ^\d+/\d+/v/[0-9a-f]{8,64}$ sniff first 12 bytes (ftyp->video/mp4, 0x1a45dfa3->video/webm) + Range/206/416; other paths stream application/octet-stream attachment |
| `POST` | `/files/set` | `{path, base64|txt, path_remove?}` | OK: `200` / ERR: `400` | — |
| `POST` | `/files/setlong` | `raw stream` | OK: `200` / ERR: `400,500` | Rust writes unique temp file + atomic rename in target dir; cleans temp on abort |
| `POST` | `/files/del` | `{path:string|string[]}` | OK: `200` / ERR: `400,500` | Only route permitted for L2 in prod |
| `POST` | `/files/rename` | `{pathOld, pathNew}` | OK: `200` / ERR: `400` | — |
| `POST` | `/files/state` | `{path}` | OK: `200` / ERR: `400` | — |
| `POST` | `/dir/read` | `{path}` | OK: `200` / ERR: `400` | allowRoot=true |
| `POST` | `/dir/add` | `{path}` | OK: `200` / ERR: `400` | — |
| `POST` | `/dir/down` | `{path}` | OK: `200` / ERR: `400` | Streaming ZIP with entry/size limits |
| `POST` | `/dir/del` | `{path}` | OK: `200` / ERR: `400` | — |

## Мутирующие сценарии: транзакции, Redis, фон и сверка при потере ответа
| Сценарий | Таблицы PG | Границы транзакции | Redis | Фоновые задания / внешние эффекты | Сверка при потере ответа |
|---|---|---|---|---|---|
| Первичный вход (пароль+2FA / LDAP) | rep_users, rep_users_auth, rep_users_pwa_subscriptions, chat_logs | INSERT rep_users_auth + audit | auth2fa_<token> (EX 180, consume), usr_<key> (EX SESSION_TTL_SEC), sessions:<uid> | SMTP 2FA code / LDAP bind | Повторный вход создаёт новую сессию; незавершённый 2FA токен истекает за 180s |
| Восстановление сессии (restoreB1) | rep_users, rep_users_auth | UPDATE last_active, expires_at | usr_<key> (EX SESSION_TTL_SEC), sessions:<uid> | — | При сетевом сбое клиент повторяет challenge; недействительная подпись/отзыв очищает локальный ключ |
| Отзыв сессий, смена пароля, бан/удаление пользователя, смена прав | rep_users, rep_users_auth, rep_users_rights, rep_session_sync, chat_logs | Единая транзакция: мутация + INSERT rep_session_sync + chat_logs | DEL usr_<key>, SREM sessions:<uid>, patchSession (Lua CAS rightsVersion) | session_sync (15s + reconnect + startup preload, local holds revoked/pendingRights/deletedUsers); L1 kickUser | Локальные запреты держатся до завершения rep_session_sync; повтор задания идемпотентен |
| Загрузка вложения и отправка сообщения (files/set -> registerUpload -> setMsgTxt) | chat_pending_uploads, chat_msgs, chat_msgs_state_user, chat_logs | setMsgTxt: атомарное потребление chat_pending_uploads + INSERT chat_msgs | usr_<key> чтение | pendingUploads (40s TTL, FOR UPDATE SKIP LOCKED + retry_at -> POST /files/del); files /files/setlong; WS chatBroadcastMsg / Sync; Web Push rn=2 | До registerUpload L1 удаляет пути своей попытки; после registerUpload владеет pendingUploads; после вставки сообщения клиент догружает через chatSync |
| Загрузка и удаление фото пользователя / группы | rep_users_photos, chat_groups_photos, chat_logs | INSERT/DELETE метаданных фото + аудит | usr_<key> чтение | files /files/setlong (origin+mini); files /files/del при откате | При ошибке пары изображений L1 откатывает через delPhotoUser/delPhotoGroup |
| Редактирование, удаление, пересылка сообщений и реакции | chat_msgs, chat_msgs_state_user, chat_msgs_react, chat_logs | UPDATE/INSERT + пересчёт непрочитанных + chat_logs | usr_<key> чтение | WS broadcast (del/react без push; forward — 1 push) | При потере ответа клиент сверяет диапазоны через chatSync (upddate + stage=2 приоритет) |
| Создание/редактирование группы/канала и управление участниками/админами | chat_groups, chat_groups_reserved_names, chat_groups_members, chat_groups_admin, chat_msgs, chat_logs | Проверка резерва -> lock -> INSERT/UPDATE + системное сообщение + chat_logs | setGroupAddLock<uid> (NX EX 10) | WS broadcast ролей и системных сообщений | Идемпотентная сверка списка контактов по reconnectSeq |
| Экспорт переписки в CSV (exportMsgs) | chat_msgs (READ keyset) | Без долгой транзакции (короткие SELECT LIMIT 2000 с statement_timeout 120s) | exportTicket_<key> (SET EX -> MULTI GET+DEL в L1) | Потоковая задача с лимитом EXPORT_WORKERS; POST /export/push -> GET /export/get | Слот освобождается при done/timeout/abort/обрыве; ссылка одноразовая — при сбое формируется заново |
| OLAP таблица пользователей (getTableOLAP) | rep_users, rep_tab_info, OLAP_* | Создание/очистка OLAP_* + запись владельца в rep_tab_info | usr_<key> чтение | — | preDelete/onlyDelete очищают старые таблицы владельца; таблицы переживают смену соединения в пуле |
| Очистка файлов по TTL (cleanupUserFiles) | — | Нет (файловая система) | — | Почасовой обход <block>/<group>/<v|a|o>/<hex> старше USER_FILES_TTL_DAYS; unlink на диске | Сообщения остаются в БД, /files/get возвращает 404; каталоги не удаляются |
