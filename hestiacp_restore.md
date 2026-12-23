# Инструкция по восстановлению HestiaCP из бэкапа

Данная инструкция описывает полный цикл переноса и восстановления пользователей HestiaCP на чистый сервер с учётом типовых проблем после миграции: отличия имени администратора, ложного определения NAT при использовании PPP/L2TP (`ppp0`) и ошибок `500` при переходе на PHP-FPM.

> **Важно:** Все утилиты `/usr/local/hestia/bin/v-*` необходимо запускать от имени `root` или через `sudo`.

## Шаг 1. Копирование бэкапов на целевой сервер по SSH

Напрямую загружать файлы в `/backup/` под обычным пользователем нельзя из-за прав доступа (`root:root`). Поэтому сначала скопируйте `.tar`-архивы в домашний каталог пользователя на новом сервере, а затем переместите их в `/backup/` через `sudo`.

### Вариант А: через `rsync` (рекомендуется для больших архивов)

Показывает прогресс передачи и позволяет докачать файл при обрыве связи. Выполните на **локальном ПК** или **старом сервере** (откуда забираете архивы):

```bash
rsync -avP -e "ssh -p 22" /путь/к/hadmin.YYYY-MM-DD_HH-MM-SS.tar ПОЛЬЗОВАТЕЛЬ@IP_НОВОГО_СЕРВЕРА:~/
```

*(Если SSH на новом сервере работает на нестандартном порту, замените `22` на ваш порт.)*

### Вариант Б: через `scp`

Если `rsync` не установлен:

```bash
scp -P 22 /путь/к/hadmin.YYYY-MM-DD_HH-MM-SS.tar ПОЛЬЗОВАТЕЛЬ@IP_НОВОГО_СЕРВЕРА:~/
```

### Перемещение архивов в `/backup/` на новом сервере

Подключитесь к новому серверу по SSH и перенесите загруженные файлы в каталог бэкапов HestiaCP:

```bash
sudo mkdir -p /backup
sudo mv ~/*.tar /backup/
sudo chown root:root /backup/*.tar
sudo ls -lh /backup/
```

**Критерий успеха:** архивы находятся в `/backup/`, их размер совпадает с исходным.

## Шаг 2. Восстановление пользователей из архивов

Запустите восстановление рабочего пользователя (например, `hadmin`) на новом сервере:

```bash
sudo /usr/local/hestia/bin/v-restore-user hadmin hadmin.YYYY-MM-DD_HH-MM-SS.tar
```

### Что делать с бэкапом старого `admin`, если на новом сервере другое имя администратора?

* **Если под старым `admin` нет рабочих сайтов, почты и баз данных** — вообще не восстанавливайте его архив. Ваш новый администратор останется нетронутым, менять его пароль не нужно.

* **Если вы уже восстановили старого `admin`** — проверьте, что именно в нём находится:

  ```bash
  sudo /usr/local/hestia/bin/v-list-user admin
  sudo /usr/local/hestia/bin/v-list-web-domains admin
  sudo /usr/local/hestia/bin/v-list-mail-domains admin
  sudo /usr/local/hestia/bin/v-list-databases admin
  sudo /usr/local/hestia/bin/v-list-cron-jobs admin
  sudo grep '^ROLE=' /usr/local/hestia/data/users/admin/user.conf
  ```

* **Если под `admin` только технический домен старого хостинга или пустая заглушка** — удалите лишнего администратора (чтобы не оставлять на сервере лишнюю учётку со старым паролем и дублирующимися системными cron-задачами):

  ```bash
  sudo /usr/local/hestia/bin/v-delete-user admin
  ```

  *(Если панель откажется удалять админа, сначала понизьте его роль: `sudo /usr/local/hestia/bin/v-change-user-role admin user`, затем повторите удаление.)*

* **Если под `admin` нашлись нужные ресурсы** — перенесите их на рабочего пользователя (`hadmin`) или нового админа, после чего удалите старого `admin`:

  ```bash
  sudo /usr/local/hestia/bin/v-change-domain-owner ДОМЕН hadmin
  sudo /usr/local/hestia/bin/v-change-database-owner ИМЯ_БД hadmin
  sudo /usr/local/hestia/bin/v-delete-user admin
  ```

## Шаг 3. Первичная проверка данных и служб

Убедитесь, что все пользователи, домены и базы восстановились, конфиги веб-серверов валидны, а службы запущены:

```bash
sudo /usr/local/hestia/bin/v-list-users
sudo /usr/local/hestia/bin/v-list-web-domains hadmin
sudo /usr/local/hestia/bin/v-list-databases hadmin
sudo /usr/local/hestia/bin/v-list-mail-domains hadmin
sudo nginx -t && sudo apache2ctl configtest
sudo systemctl is-active nginx apache2 mariadb exim4 dovecot hestia
```

**Критерий успеха:**

* `nginx -t` возвращает `syntax is ok` / `test is successful`.
* `apache2ctl configtest` возвращает `Syntax OK` (предупреждение `AH00558` безобидно).
* Все службы имеют статус `active`.

## Шаг 4. Проверка привязки IP-адресов (решение `ERR_CONNECTION_REFUSED`)

Если белый IP поднят напрямую на туннельном интерфейсе (например, `ppp0`), а на физическом интерфейсе (`enp1s0`) висит локальный адрес (например, `10.0.99.4`), HestiaCP при установке может ошибочно посчитать, что сервер находится за NAT. В этом случае Nginx будет слушать только локальный адрес, а обращения на внешний IP получат `Connection refused`.

### 4.1. Диагностика

```bash
ip -4 -br a
sudo ss -tulpn | grep -E ':80\b|:443\b|:8083\b'
sudo /usr/local/hestia/bin/v-list-sys-ips
```

> **Внимание!** Не удаляйте локальный IP (`10.0.99.4`) командой `v-delete-sys-ip` — это удалит адрес с физического интерфейса и оборвёт туннель и SSH-сессию.

### 4.2. Исправление привязки IP

1. Разрешите службам привязываться к адресу до подъёма `ppp0` (чтобы Nginx/Apache не падали после перезагрузки сервера):

   ```bash
   echo 'net.ipv4.ip_nonlocal_bind = 1' | sudo tee /etc/sysctl.d/99-nonlocal-bind.conf
   sudo sysctl --system
   ```

2. Снимите ложный `NAT` с локального IP и добавьте внешний IP на интерфейс `ppp0` (замените `10.0.99.4` и `ВНЕШНИЙ_IP` на ваши значения):

   ```bash
   sudo sed -i "s/NAT='[^']*'/NAT=''/" /usr/local/hestia/data/ips/10.0.99.4
   sudo /usr/local/hestia/bin/v-add-sys-ip ВНЕШНИЙ_IP 255.255.255.255 ppp0
   sudo /usr/local/hestia/bin/v-list-sys-ips
   ```

   *Проверка:* выполните `ls -la /etc/netplan/` и убедитесь, что не появилось новых конфигов с `ppp0`.

3. Переведите все домены администратора и рабочего пользователя на внешний IP и пересоберите конфиги:

   ```bash
   for d in $(sudo /usr/local/hestia/bin/v-list-web-domains ИМЯ_АДМИНА plain | awk '{print $1}'); do
     sudo /usr/local/hestia/bin/v-change-web-domain-ip ИМЯ_АДМИНА "$d" ВНЕШНИЙ_IP no
   done
   for d in $(sudo /usr/local/hestia/bin/v-list-web-domains hadmin plain | awk '{print $1}'); do
     sudo /usr/local/hestia/bin/v-change-web-domain-ip hadmin "$d" ВНЕШНИЙ_IP no
   done
   sudo /usr/local/hestia/bin/v-update-sys-ip-counters
   sudo /usr/local/hestia/bin/v-rebuild-web-domains hadmin no
   sudo /usr/local/hestia/bin/v-rebuild-web-domains ИМЯ_АДМИНА yes
   sudo /usr/local/hestia/bin/v-update-firewall
   sudo systemctl restart nginx apache2
   ```

   *(Сообщения `Error: mail domain ... doesn't exist` безобидны, если почтовые домены не используются.)*

4. Проверьте, что в конфигах и сокетах прописался внешний IP:

   ```bash
   sudo ss -tulpn | grep -E ':80\b|:443\b|:8080\b|:8443\b'
   sudo grep -rn -E 'listen |VirtualHost' /home/hadmin/conf/web/ВАШ_ДОМЕН/nginx*.conf /home/hadmin/conf/web/ВАШ_ДОМЕН/apache2*.conf
   ```

## Шаг 5. Локальное тестирование сайтов до смены DNS

На вашем **локальном ПК** временно добавьте строку в `/etc/hosts`:

```text
ВНЕШНИЙ_IP  site1.ru www.site1.ru site2.ru www.site2.ru
```

Проверьте отклик без участия кэша браузера, прокси и DoH:

```bash
getent hosts site1.ru
curl -vI --noproxy '*' http://site1.ru
curl -vIk --noproxy '*' https://site1.ru
```

Для массовой проверки всех доменов прямо с сервера:

```bash
for d in site1.ru site2.ru site3.ru; do
  code=$(curl -s -o /dev/null -w "%{http_code}" -H "Host: $d" http://ВНЕШНИЙ_IP)
  echo "$d -> HTTP $code"
done
```

## Шаг 6. Решение ошибки `HTTP 500` после переноса

Если сервер отдаёт `500 Internal Server Error`, посмотрите лог ошибок Apache конкретного домена:

```bash
sudo tail -n 40 /var/log/apache2/domains/ВАШ_ДОМЕН.error.log
```

### Причина А: `Invalid command 'php_value'` / `'php_flag'` в `.htaccess`

На новом сервере PHP работает через **PHP-FPM**, поэтому Apache не поддерживает директивы `php_value` и `php_flag` в `.htaccess`.

1. Найдите все такие строки во всех сайтах пользователя:

   ```bash
   sudo find /home/hadmin/web -name '.htaccess' -exec grep -Hn -iE '^\s*(php_value|php_flag)\b' {} +
   ```

2. Закомментируйте их в найденных файлах `.htaccess` (не создавайте `.bak`-файлы внутри `public_html`):

   ```bash
   sudo sed -i -E 's/^([[:space:]]*)(php_value|php_flag)\b/\1# \2/I' /путь/к/.htaccess
   ```

3. Если среди закомментированных параметров были нужные лимиты (например, `upload_max_filesize`, `memory_limit`), перенесите их в файл `.user.ini` в той же папке в формате `параметр = значение` и задайте владельца `sudo chown hadmin:hadmin /путь/к/.user.ini`.
   *(Параметры `display_errors 1` и `zlib.output_compression` переносить не нужно — сжатие выполняет Nginx, а вывод ошибок на продакшне небезопасен.)*

### Причина Б: `PHP Fatal error` (несовместимость кода со свежей версией PHP)

Посмотрите установленные версии и переключите бэкенд домена на подходящую:

```bash
sudo /usr/local/hestia/bin/v-list-sys-php
sudo /usr/local/hestia/bin/v-list-web-templates-backend
sudo /usr/local/hestia/bin/v-change-web-domain-backend-tpl hadmin ВАШ_ДОМЕН PHP-8_1
```

*(Если нужной версии нет, установите её командой `sudo /usr/local/hestia/bin/v-add-web-php 8.1`.)*

## Шаг 7. Переключение DNS и выпуск SSL-сертификатов

1. Убедитесь, что все сайты после редиректов отдают `200 OK` и корректно работают с базами MySQL:

   ```bash
   for u in http://site1.ru http://site2.ru; do
     curl -sLk --noproxy '*' -o /dev/null -w "$u -> %{http_code} (%{url_effective})\n" "$u"
   done
   ```

2. Обновите A-записи у регистратора (или в Cloudflare) на `ВНЕШНИЙ_IP` для панели (`panel.example.com`), всех публичных доменов и их `www`-алиасов.

3. Удалите временные записи из `/etc/hosts` на локальном ПК и проверьте обновление DNS:

   ```bash
   dig +short panel.example.com site1.ru site2.ru
   ```

4. Выпустите свежие сертификаты Let's Encrypt на сервере (только для публичных доменов, указывая `www`-алиасы, если для них настроена A-запись):

   ```bash
   sudo /usr/local/hestia/bin/v-add-letsencrypt-host
   sudo /usr/local/hestia/bin/v-add-letsencrypt-domain hadmin site1.ru www.site1.ru
   sudo /usr/local/hestia/bin/v-add-letsencrypt-domain hadmin site2.ru www.site2.ru
   ```

## Шаг 8. Финальные проверки и очистка

* **Проверка перезагрузки:** выполните плановый `sudo reboot` и убедитесь, что после старта `ppp0`, `nginx`, `apache2` и `mariadb` поднимаются автоматически, а сайты открываются без ручного вмешательства.

* **Безопасность:** при необходимости смените пароль восстановленного пользователя со старого на новый:

  ```bash
  sudo /usr/local/hestia/bin/v-change-user-password hadmin 'НОВЫЙ_ПАРОЛЬ'
  ```

* **Очистка места:** через пару дней, когда убедитесь в стабильной работе и создании нового планового бэкапа HestiaCP, удалите старые перенесённые `.tar`-архивы из `/backup/`.

* **На будущее:** при добавлении новых доменов в веб-панели HestiaCP вручную выбирайте в выпадающем списке внешний IP (`ppp0`), а не локальный адрес физического интерфейса.