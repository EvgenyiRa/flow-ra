создание образа:
docker build -f ./Dockerfile.playwright-novnc-base -t playwright-novnc-base:v1.0 .
docker build -f ./Dockerfile.playwright-novnc-base -t playwright-novnc-base:v1.0 --no-cache .
сохранение образа
docker save playwright-novnc-base:v1.0 | gzip > playwright-novnc-base-v1.0.tar.gz