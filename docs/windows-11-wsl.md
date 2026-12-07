# Подготовка Windows 11 для Flow-ra

Эта инструкция готовит компьютер к локальному запуску Flow-ra. В Windows будет работать Docker Desktop, а в Ubuntu 26.04 LTS под WSL 2 вы будете выполнять команды Git и скрипты проекта. Для первоначальной настройки понадобятся права администратора Windows и доступ в интернет.

## 1. Установите WSL 2 и Ubuntu 26.04 LTS

В Windows откройте **Диспетчер задач → Производительность → ЦП**. Убедитесь, что указано «Виртуализация: включено». Если она отключена, включите аппаратную виртуализацию в UEFI/BIOS компьютера. В том же окне видно число логических процессоров. [Системные требования Docker Desktop](https://docs.docker.com/desktop/setup/install/windows-install/)

При первой установке WSL откройте **PowerShell от имени администратора**, выполните команду и перезагрузите компьютер. Если WSL уже установлен, переходите сразу к обновлению.

```powershell
wsl --install --no-distribution
```

После перезагрузки откройте **PowerShell** под своей обычной учётной записью Windows. Обновите WSL и проверьте список дистрибутивов. Для образа Ubuntu 26.04 требуется WSL версии 2.4.10 или новее. [Установка Ubuntu в WSL](https://ubuntu.com/wsl/docs/stable/howto/install-ubuntu-wsl2/)

```powershell
wsl --update
wsl --version
wsl --list --online
```

В столбце `NAME` найдите `Ubuntu-26.04`. Установите её следующей командой. Если эта Ubuntu уже установлена, откройте её командой `wsl -d Ubuntu-26.04`.

```powershell
wsl --install -d Ubuntu-26.04
```

При первом открытии Ubuntu создайте пользователя Linux и задайте ему пароль. Он понадобится для команд с `sudo`. При вводе пароля символы на экране скрыты.

Откройте **новую вкладку PowerShell** и проверьте режим дистрибутива. В строке `Ubuntu-26.04` в столбце `VERSION` должно быть `2`. Если там `1`, закройте сеанс Ubuntu и выполните `wsl --set-version Ubuntu-26.04 2` в PowerShell. [Команды WSL](https://learn.microsoft.com/ru-ru/windows/wsl/basic-commands)

```powershell
wsl --list --verbose
```

## 2. Подключите Docker Desktop к Ubuntu

1. Скачайте **Docker Desktop for Windows** для своего процессора. Для обычного ПК с Intel или AMD выберите **x86_64**. Установите Docker Desktop и запустите его из меню «Пуск». [Скачать Docker Desktop](https://docs.docker.com/desktop/setup/install/windows-install/)
2. В **Settings → General** выберите **Use the WSL 2 based engine**, если настройка доступна.
3. В **Settings → Resources → WSL Integration** включите **Ubuntu-26.04** и нажмите **Apply** или **Apply & restart**. Если раздел интеграции отсутствует, проверьте режим Linux-контейнеров в меню значка Docker возле часов. [Интеграция Docker Desktop с WSL](https://docs.docker.com/desktop/features/wsl/)

Дождитесь запуска движка. Откройте **Ubuntu** из PowerShell. Эта же команда пригодится при следующем входе.

```powershell
wsl -d Ubuntu-26.04 --cd ~
```

Дальнейшие команды выполняйте **в Ubuntu** от созданного пользователя. Проверьте Docker без `sudo`.

```bash
docker info --format 'Тип контейнеров: {{.OSType}}, доступно процессоров: {{.NCPU}}'
docker run --rm hello-world
```

Ожидается тип `linux` и сообщение `Hello from Docker!`. Если команда `docker` не найдена или клиент не может подключиться к серверу, проверьте, что Docker Desktop запущен и интеграция включена именно для `Ubuntu-26.04`, затем заново откройте Ubuntu. Команду `docker` в этой схеме предоставляет Docker Desktop.

По умолчанию dev-контейнеры `backend_l1`, `backend_l2` и `files` получают лимиты 5, 3 и 2 CPU соответственно. Они рассчитываются по числу воркеров из `configs.json`. [Лимиты CPU и число воркеров](../README.md#лимиты-cpu-и-число-воркеров)

Для PostgreSQL лимит по умолчанию составляет 4 CPU. Его можно изменить в поле `postgres.cpus` в `configs.json`. Для `frontend` лимит 4 CPU задан в `run_docker_dev.sh`.

Если Docker видит меньше 5 CPU, сравните это число с показанием в Диспетчере задач и проверьте параметр **Processors** в настройках WSL. Подберите лимиты так, чтобы каждый контейнер укладывался в число доступных Docker CPU. [Настройки ресурсов WSL](https://learn.microsoft.com/ru-ru/windows/wsl/wsl-config)

## 3. Установите Git и утилиты проекта

В **Ubuntu** установите Git для скачивания и обновления репозитория, `jq` для чтения конфигурации и OpenSSL для создания локальных HTTPS-сертификатов.

```bash
sudo apt update
sudo apt install -y git jq openssl ca-certificates
git --version
jq --version
openssl version
```

Проверьте доступ к публичному репозиторию. Команда запрашивает идентификатор последнего коммита. В ответ должна появиться строка с хешем и словом `HEAD`. Для чтения по HTTPS учётная запись GitHub и SSH-ключ не требуются.

```bash
git ls-remote --exit-code https://github.com/EvgenyiRa/flow-ra.git HEAD
```

## 4. Подключитесь к Ubuntu из VS Code (необязательно)

Установите Visual Studio Code в Windows и добавьте в редактор официальное расширение **WSL** от Microsoft. [Скачать Visual Studio Code](https://code.visualstudio.com/download) · [Расширение WSL](https://marketplace.visualstudio.com/items?itemName=ms-vscode-remote.remote-wsl)

В VS Code нажмите **F1**, выберите **WSL: Connect to WSL using Distro** и укажите **Ubuntu-26.04**. Проверьте, что в левом нижнем углу окна появилось **WSL: Ubuntu-26.04**.

Теперь встроенный терминал, Git и скрипты работают непосредственно в Ubuntu 26.04 LTS. Следующие команды можно выполнить в терминале VS Code, а после клонирования открыть папку `~/nodejs/flow-ra` через **File → Open Folder** в этом же окне. [Работа с WSL в Visual Studio Code](https://code.visualstudio.com/docs/remote/wsl)

## 5. Подготовьте каталоги и перейдите к установке

В каталоге `~/flow-ra-data/files` файловый сервер Flow-ra будет хранить вложения из чатов. Каталог `~/nodejs` нужен для исходного кода проекта, который будет скачан в `~/nodejs/flow-ra`.

Создайте оба каталога в домашней папке **Ubuntu**. При работе через WSL здесь быстрее выполняются операции с большим количеством файлов. [Работа с файлами в WSL](https://learn.microsoft.com/ru-ru/windows/wsl/filesystems)

```bash
mkdir -p "$HOME/nodejs" "$HOME/flow-ra-data/files"
realpath "$HOME/flow-ra-data/files"
```

Сохраните абсолютный путь к каталогу вложений, который выведет `realpath`. Позже при заполнении `configs.json` укажите его в поле `pathFilesMount` сервиса `files`. Например, для пользователя `ivan` это будет `/home/ivan/flow-ra-data/files`.

Теперь переходите к команде `git clone` в разделе [«Быстрый старт (разработка)»](../README.md#быстрый-старт-разработка). Выполняйте её и следующие команды в этой же Ubuntu. Репозиторий появится в `~/nodejs/flow-ra`.
