#!/bin/sh
# Создаёт dev-сертификаты nginx-dev, если их нет (свежий клон репозитория: ключи и сертификаты в git не хранятся).
# Существующие файлы не трогает. Перевыпуск и подробности - README.md в этой папке.
# Нужен OpenSSL 1.1.1 или новее.
set -e
cd "$(dirname "$0")"

if [ -f selfsigned.crt ] && [ -f selfsigned.key ]; then
  echo "Dev-сертификат nginx-dev уже есть: $(pwd)/selfsigned.crt"
  exit 0
fi

if ! command -v openssl >/dev/null 2>&1; then
  echo "Не найден openssl - установите его и запустите скрипт снова"
  exit 1
fi

mkdir -p ca

# корневой CA: нет ключа - создаём новый CA; есть ключ без сертификата - выпускаем сертификат на этот ключ
if [ ! -f ca/rootCA.key ]; then
  echo "Создание локального корневого CA (ca/rootCA.key, ca/rootCA.crt)..."
  openssl req -x509 -newkey rsa:2048 -nodes -sha256 -days 3650 \
    -keyout ca/rootCA.key -out ca/rootCA.crt \
    -subj "/CN=Flow-Ra Dev Local CA/O=flow-ra dev" \
    -addext "basicConstraints=critical,CA:TRUE" \
    -addext "keyUsage=critical,keyCertSign,cRLSign"
  chmod 600 ca/rootCA.key
  rm -f ca/rootCA.srl
  NEW_CA=1
elif [ ! -f ca/rootCA.crt ]; then
  echo "Выпуск ca/rootCA.crt на существующий ca/rootCA.key..."
  openssl req -x509 -new -key ca/rootCA.key -sha256 -days 3650 -out ca/rootCA.crt \
    -subj "/CN=Flow-Ra Dev Local CA/O=flow-ra dev" \
    -addext "basicConstraints=critical,CA:TRUE" \
    -addext "keyUsage=critical,keyCertSign,cRLSign"
  NEW_CA=1
fi

# расширения серверного сертификата: имена и IP (SAN); свои IP можно дописать в ca/server.ext и перевыпустить
if [ ! -f ca/server.ext ]; then
  cat > ca/server.ext <<'EOF'
basicConstraints=critical,CA:FALSE
keyUsage=critical,digitalSignature,keyEncipherment
extendedKeyUsage=serverAuth
subjectAltName=DNS:localhost,DNS:nginx-dev,IP:127.0.0.1,IP:172.18.0.12
EOF
fi

echo "Выпуск серверного сертификата selfsigned.crt..."
openssl req -new -newkey rsa:2048 -nodes -keyout selfsigned.key \
  -out server.csr -subj "/CN=localhost"
# срок не больше 825 дней: сертификаты с большим сроком отвергают iOS и macOS
openssl x509 -req -in server.csr -CA ca/rootCA.crt -CAkey ca/rootCA.key \
  -CAcreateserial -out selfsigned.crt -days 825 -sha256 -extfile ca/server.ext
rm -f server.csr
chmod 600 selfsigned.key

echo "Готово: $(pwd)/selfsigned.crt"
if [ "${NEW_CA:-0}" = "1" ]; then
  echo "Новый корневой CA: $(pwd)/ca/rootCA.crt - установите его доверенным в браузерах и на устройствах (README.md в этой папке)"
fi
