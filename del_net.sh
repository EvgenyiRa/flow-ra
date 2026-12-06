#!/bin/sh
aliasForD="flow-ra";
redisName="d-redis";
pgName="d-pg";
backL1Name="backend_l1";
backL2Name="backend_l2";

networkName="network-$aliasForD";
networkIpBeg="172.18.0.";

if docker network inspect "$networkName" >/dev/null 2>&1; then
    echo "Удаление старых членов сети $networkName..." 
    # Получаем список контейнеров, подключённых к сети, и отключаем их
    containers=$(docker network inspect "$networkName" --format '{{range .Containers}}{{.Name}} {{end}}')
    for container in $containers; do
        if [ -n "$container" ]; then
        docker network disconnect "$networkName" "$container" 2>/dev/null || true
        fi
    done
    # Теперь можно безопасно удалить сеть
    docker network rm "$networkName"
else
    echo "Сеть $networkName не существует — пропускаем удаление."
fi




