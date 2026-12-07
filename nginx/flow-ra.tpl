# HTTP нужен только для проверки Let's Encrypt и перехода на HTTPS.
server {
    listen      %ip%:%proxy_port%;
    server_name %domain_idn% %alias_idn%;
    root        %docroot%;
    error_log   /var/log/%web_system%/domains/%domain%.error.log error;

    # Разовые ключи выгрузок и старые параметры файлов не должны попадать в access-log.
    access_log  off;

    # Regexp из nginx.conf_letsencrypt имеет приоритет над файловым fallback.
    location /.well-known/acme-challenge/ {
        try_files $uri =404;
    }

    location / {
        return 301 https://$host$request_uri;
    }

    disable_symlinks if_not_owner from=%docroot%;

    include %home%/%user%/conf/web/%domain%/nginx.conf_*;
}
