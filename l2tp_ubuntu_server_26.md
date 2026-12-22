# Инструкция по настройке L2TP на Ubuntu Server 26 (с временным Wi-Fi)

Данная инструкция описывает полную настройку проводного подключения по протоколу **L2TP без IPsec** (на примере провайдера FREEDOM / оборудования RedBack Networks) на Ubuntu Server 26. Настройка выполняется по SSH через временный Wi-Fi, который отключается только в самом конце после проверки работы внешнего статического IP.

---

## Исходные данные (пример)
* **Временный Wi-Fi интерфейс:** `wlo1`
* **Проводной Ethernet-интерфейс:** `enp1s0`
* **Сервер L2TP:** `l2tp.freedom` (без IPsec)
* **Локальная сеть провайдера:** DHCP (IPoE-транспорт до L2TP-сервера)
* **Учётные данные:** `<ЛОГИН>` и `<ПАРОЛЬ>` (подставьте свои значения)
* **Внешний статический IP:** `<ВАШ_СТАТИЧЕСКИЙ_IP>` (выдаётся автоматически на интерфейс `ppp0`)

---

## Этап 1. Переход на NetworkManager и установка пакетов (через Wi-Fi)

По умолчанию Ubuntu Server использует `systemd-networkd`, но для удобного управления связкой Ethernet + L2TP через `nmcli` переводим сеть на `NetworkManager`.

1. **Установите необходимые пакеты:**
   ```bash
   sudo apt update
   sudo apt install -y network-manager network-manager-l2tp xl2tpd ppp tcpdump
   ```

2. **Отключите системную службу `xl2tpd`**, чтобы она не занимала порт UDP `1701` и не мешала `NetworkManager`:
   ```bash
   sudo systemctl mask --now xl2tpd.service
   ```

3. **Удалите пакет `go-l2tp` (`kl2tpd`)**:
   > **Важно:** В Ubuntu 26 плагин `network-manager-l2tp` по умолчанию запускает новый клиент `kl2tpd` (из пакета `go-l2tp`), который несовместим с частью операторского оборудования (например, RedBack Networks — обрывает сессию с ошибкой `missing mandatory AVP avpTypeHostName`). При удалении `go-l2tp` плагин автоматически переключается на классический `xl2tpd`.

   ```bash
   sudo apt remove go-l2tp
   ```
   *(Если `apt` попытается удалить вместе с ним `network-manager-l2tp`, откажитесь и просто скройте бинарник командой: `sudo dpkg-divert --add --rename --divert /usr/sbin/kl2tpd.disabled /usr/sbin/kl2tpd`.)*

   *Проверка:*
   ```bash
   which kl2tpd    # должен быть пустой вывод
   which xl2tpd    # должно вывести /usr/sbin/xl2tpd
   ```

4. **Переведите Netplan на `NetworkManager`** (сохранив текущий блок `wifis:` для временного Wi-Fi):
   В файле `/etc/netplan/00-installer-config.yaml` укажите `renderer: NetworkManager` в секции `network:`, примените настройки и отключите `systemd-networkd`:
   ```bash
   sudo netplan generate
   sudo netplan apply
   sudo systemctl mask --now systemd-networkd.service systemd-networkd.socket
   sudo systemctl enable --now NetworkManager
   ```
   *Проверка:* `nmcli device status` должен показать `wlo1` в статусе `connected`, а `enp1s0` — в статусе `disconnected` (после подключения кабеля).

---

## Этап 2. Настройка локального проводного соединения (`isp-eth`)

Подключите кабель провайдера в порт `enp1s0`. Создаём профиль с метрикой `100` (выше, чем `600` у Wi-Fi) и приоритетом DNS `50`, чтобы имя `l2tp.freedom` разрешалось через DNS провайдера, а текущая SSH-сессия по Wi-Fi не прерывалась.

1. **Создайте и активируйте профиль `isp-eth`:**
   ```bash
   sudo nmcli connection add type ethernet ifname enp1s0 con-name isp-eth \
     ipv4.method auto ipv4.route-metric 100 ipv4.dns-priority 50 \
     ipv6.method ignore connection.autoconnect yes connection.autoconnect-retries 0

   sudo nmcli connection up isp-eth
   ```
   *(Если провайдер не выдаёт настройки по DHCP, задайте локальные IP, шлюз и DNS вручную через `ipv4.method manual`.)*

2. **Проверьте получение локального IP и доступность L2TP-сервера:**
   ```bash
   ip a show enp1s0
   getent hosts l2tp.freedom
   ip route
   ```
   *Проверка:*
   * На `enp1s0` появился локальный IP провайдера (например, `10.0.99.4/26`).
   * `getent hosts l2tp.freedom` вернул IP-адрес сервера авторизации.
   * *(Если `getent` ничего не вернул из-за DNS домашнего роутера, закрепите DNS провайдера на `isp-eth`: `sudo nmcli connection modify isp-eth ipv4.dns "<DNS1> <DNS2>" ipv4.dns-search "~." && sudo nmcli connection up isp-eth`.)*

---

## Этап 3. Настройка и запуск L2TP-туннеля (`isp-l2tp`)

Параметры `ephemeral-port=yes` (динамический исходный порт вместо фиксированного `1701`) и отключение `eap`/`mschap`/`mschapv2` обеспечивают стабильное подключение к BRAS провайдера (RedBack Networks) по стандартному CHAP/PAP.

1. **Создайте и поднимите профиль `isp-l2tp`** (подставьте свои `<ЛОГИН>` и `<ПАРОЛЬ>`):
   ```bash
   sudo nmcli connection add type vpn vpn-type l2tp con-name isp-l2tp \
     vpn.data 'gateway=l2tp.freedom, user=<ЛОГИН>, password-flags=0, mru=1400, mtu=1400, ephemeral-port=yes, refuse-eap=yes, refuse-mschap=yes, refuse-mschapv2=yes' \
     vpn.secrets 'password=<ПАРОЛЬ>'

   sudo nmcli connection up isp-l2tp
   ```
   *(Если за именем `l2tp.freedom` стоит несколько серверов и первая попытка завершилась ошибкой `Unknown reason`, повторите `sudo nmcli connection up isp-l2tp` — клиент подключится к другому серверу из пула.)*

2. **Проверьте интерфейс `ppp0`, маршрутизацию и внешний статический IP:**
   ```bash
   ip a show ppp0
   ip route get 1.1.1.1
   curl --interface ppp0 -I https://ya.ru
   curl --interface ppp0 ifconfig.me
   ```
   *Проверка:* на `ppp0` назначен `<ВАШ_СТАТИЧЕСКИЙ_IP>` с `mtu 1400`, маршрут до `1.1.1.1` идёт через `dev ppp0`, `ya.ru` отдаёт HTTP-заголовки, а `ifconfig.me` возвращает `<ВАШ_СТАТИЧЕСКИЙ_IP>`.

---

## Этап 4. Автозапуск и автоматическое переподключение (Watchdog)

Привязка `connection.secondaries` поднимает туннель при старте системы, а systemd-таймер проверяет его состояние каждые 30 секунд и восстанавливает связь при любом обрыве со стороны провайдера.

1. **Привяжите `isp-l2tp` к проводному соединению `isp-eth`:**
   ```bash
   VPN_UUID=$(nmcli -g connection.uuid connection show isp-l2tp)
   sudo nmcli connection modify isp-eth connection.secondaries "$VPN_UUID"
   ```
   *Проверка:* `nmcli -g connection.secondaries connection show isp-eth` выведет UUID профиля `isp-l2tp`.

2. **Создайте сервис и таймер `l2tp-watchdog`:**
   ```bash
   sudo tee /etc/systemd/system/l2tp-watchdog.service > /dev/null <<'EOF'
   [Unit]
   Description=Ensure isp-l2tp VPN is up
   After=NetworkManager.service

   [Service]
   Type=oneshot
   TimeoutStartSec=25
   ExecStart=/bin/sh -c 'nmcli -t -f NAME,STATE con show --active | grep -qE "^isp-l2tp:(activated|activating)$" || nmcli con up isp-l2tp'
   EOF

   sudo tee /etc/systemd/system/l2tp-watchdog.timer > /dev/null <<'EOF'
   [Unit]
   Description=Check isp-l2tp every 30 seconds

   [Timer]
   OnBootSec=30s
   OnUnitActiveSec=30s

   [Install]
   WantedBy=timers.target
   EOF

   sudo systemctl daemon-reload
   sudo systemctl enable --now l2tp-watchdog.timer
   ```
   *Проверка:* `systemctl is-active l2tp-watchdog.timer` вернёт `active`.

---

## Этап 5. Проверка безопасности и SSH по внешнему IP (до отключения Wi-Fi)

Так как сервер теперь доступен напрямую из интернета, убедитесь, что SSH защищён и принимает подключения по статическому IP.

1. **Проверьте настройки SSH и открытые порты:**
   ```bash
   sudo sshd -T | grep -E '^(passwordauthentication|kbdinteractiveauthentication|permitrootlogin|port)'
   sudo ss -tlnp
   ```
   *Проверка:* `passwordauthentication`, `kbdinteractiveauthentication` и `permitrootlogin` должны быть в значении `no`; наружу (`0.0.0.0:22`) слушает только `sshd`.

2. **Откройте новое окно терминала на вашем ПК и подключитесь по внешнему IP:**
   ```bash
   ssh <ваш_пользователь>@<ВАШ_СТАТИЧЕСКИЙ_IP>
   ```
   *Проверка:* вход проходит по SSH-ключу без запроса пароля.

---

## Этап 6. Финальное отключение временного Wi-Fi

Выполняйте этот шаг только после успешной проверки входа по внешнему статическому IP.

1. **Уберите блок `wifis:` из конфига Netplan:**
   ```bash
   sudo tee /etc/netplan/00-installer-config.yaml > /dev/null <<'EOF'
   network:
     version: 2
     renderer: NetworkManager
   EOF
   sudo chmod 600 /etc/netplan/00-installer-config.yaml
   sudo netplan generate
   ```
   *(Не обязательно запускать `netplan apply` по SSH при замаскированном `systemd-networkd` — чистый YAML применится автоматически после перезагрузки.)*

2. **Удалите временный профиль Wi-Fi, выключите радиомодуль и перезагрузите сервер:**
   ```bash
   sudo nmcli connection delete <ИМЯ_ПРОФИЛЯ_WIFI> 2>/dev/null || true
   sudo nmcli radio wifi off
   sudo reboot
   ```

---

## Этап 7. Финальная проверка после перезагрузки

Через 45–60 секунд подключитесь по `ssh <ваш_пользователь>@<ВАШ_СТАТИЧЕСКИЙ_IP>` и выполните проверочный чек-лист:

1. **Проверка Wi-Fi, внешнего IP, маршрутов и работы `apt`:**
   ```bash
   echo "$SSH_CONNECTION"
   nmcli radio wifi
   nmcli connection show --active
   ip a show ppp0
   curl -s https://ifconfig.me; echo
   sudo apt update
   ```
   *Ожидаемый результат:* `nmcli radio wifi` выводит `disabled`; активны только `isp-eth` и `isp-l2tp`; `ifconfig.me` возвращает `<ВАШ_СТАТИЧЕСКИЙ_IP>`; `apt update` отрабатывает без зависаний.

2. **Проверка служб и таймера:**
   ```bash
   systemctl is-active l2tp-watchdog.timer NetworkManager systemd-networkd xl2tpd
   ```
   *Ожидаемый результат:* `active`, `active`, `inactive`, `inactive`.

3. **Тест автовосстановления при обрыве туннеля:**
   ```bash
   sudo nmcli connection down isp-l2tp
   ```
   Текущая SSH-сессия оборвётся. Подождите 35–45 секунд и снова подключитесь по `ssh <ваш_пользователь>@<ВАШ_СТАТИЧЕСКИЙ_IP>` — `l2tp-watchdog` должен поднять туннель автоматически.

---

### Полезные команды для диагностики (на будущее)
* Сменить пароль L2TP в профиле:
  ```bash
  sudo nmcli connection modify isp-l2tp vpn.secrets 'password=<НОВЫЙ_ПАРОЛЬ>'
  ```
* Посмотреть логи подключения L2TP:
  ```bash
  sudo journalctl -u NetworkManager -u l2tp-watchdog.service -n 50 --no-pager
  ```