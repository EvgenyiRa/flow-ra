# Контрольные фикстуры криптографии и Redis (задача 0.9)

- Все ключи, пароли и секреты строго синтетические (без боевых данных).
- Файл векторов: [vectors.json](vectors.json) (Node `v22.22.0`, `bcryptjs@2.4.3`, `backend_l2/forApi/sessionCrypto.js`).
- `bcrypt`: **4** вектора (`$2b$10$`, `$2a$10$`, Unicode, граница 72 байт).
- ECDSA P-256: 1 ключевая пара (`prime256v1`, SPKI DER 91 байт, подпись IEEE P1363 64 байта, каноническая строка `flow-ra-session-restore:v1\n...`) + **6** негативных кейсов (включая ASN.1 DER и кривую P-384).
- `fkey` HMAC-SHA256: **3** валидных и **7** невалидных векторов (43-символьный `base64url`-тег, проверка границ длины `<=133` и `split<90`, поведение при пустом секрете).
- Схемы Redis: **9** групп ключей (`usr_<key>`, `sessions:<uid>`, `auth2fa_<token>`, `roomBanC_*`, `roomBanH_*`, `exportTicket_*`, `b1Key`, `captcha_*`, блокировки).
