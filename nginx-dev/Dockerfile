FROM nginx:1.27-alpine

# Удаление стандартного конфигурационного файла Nginx
RUN rm /etc/nginx/conf.d/default.conf

# Создание директории для кэша в контейнере
RUN mkdir -p /dev/shm/nginx_cache && \
    chown -R nginx:nginx /dev/shm/nginx_cache && \
    chmod -R 750 /dev/shm/nginx_cache

# Копирование вашего собственного конфигурационного файла Nginx
COPY d-flow-ra.conf /etc/nginx/conf.d/flow-ra.conf

# Сертификат и ключ подключает run_docker_dev.sh при запуске контейнера
RUN mkdir -p /etc/nginx/certs

# Открытие портов 80 и 443
EXPOSE 80 443 3000

# Запуск Nginx в режиме демона
CMD ["nginx", "-g", "daemon off;"]
