#!/usr/bin/env bash
set -euo pipefail
# Chromium: нью-йоркское время/локаль, поддержка русского языка, выход через HTTP->SOCKS5 мост, постоянный профиль

UID_NUM="$(id -u)"
RUNTIME_DIR="${XDG_RUNTIME_DIR:-/tmp}"
SCRIPT_DIR="$(cd -- "$(dirname -- "$(readlink -f -- "${BASH_SOURCE[0]}")")" && pwd)"
PROXY_ENV_FILE="$SCRIPT_DIR/proxy.env"

# Читаем SOCKS_PROXY из файла рядом со скриптом без source, чтобы спецсимволы в пароле не раскрывались shell
read_proxy_env() {
    local file="$1" line="" val=""
    while IFS= read -r line || [ -n "$line" ]; do
    line="${line%$'\r'}"
    [[ "$line" =~ ^[[:space:]]*(#|$) ]] && continue
    if [[ "$line" =~ ^[[:space:]]*(export[[:space:]]+)?SOCKS_PROXY[[:space:]]*=(.*)$ ]]; then
        val="${BASH_REMATCH[2]}"
        val="${val#"${val%%[![:space:]]*}"}"
        val="${val%"${val##*[![:space:]]}"}"
        if [ "${#val}" -ge 2 ]; then
        if [[ "${val:0:1}" == '"' && "${val: -1}" == '"' ]] || [[ "${val:0:1}" == "'" && "${val: -1}" == "'" ]]; then
            val="${val:1:${#val}-2}"
        fi
        fi
    fi
    done < "$file"
    printf '%s' "$val"
}

if [ -z "${SOCKS_PROXY:-}" ] && [ -r "$PROXY_ENV_FILE" ]; then
    SOCKS_PROXY="$(read_proxy_env "$PROXY_ENV_FILE")"
fi

if [ -z "${SOCKS_PROXY:-}" ]; then
    echo "SOCKS_PROXY не задан: скопируйте $SCRIPT_DIR/proxy.env.example в $PROXY_ENV_FILE и укажите прокси" >&2
    exit 1
fi

CHROMIUM_BIN="$(command -v chromium || command -v chromium-browser || true)"
if [ -z "$CHROMIUM_BIN" ]; then
    echo "chromium не найден в PATH" >&2
    exit 1
fi
CHROMIUM_REAL="$(readlink -f "$CHROMIUM_BIN" 2>/dev/null || printf '%s' "$CHROMIUM_BIN")"

# snap-версия пишет только в разрешённые пути, поэтому профиль в ~/snap/chromium/common
if [[ "$CHROMIUM_BIN" == /snap/* || "$CHROMIUM_REAL" == /snap/* || -d "$HOME/snap/chromium" ]]; then
    PROFILE="$HOME/snap/chromium/common/mas"
else
    PROFILE="${XDG_CONFIG_HOME:-$HOME/.config}/chromium-mas"
fi
mkdir -p "$PROFILE" || { echo "нет доступа к $PROFILE" >&2; exit 1; }

is_profile_running() {
    local proc arg
    local -a args
    # Сравниваем отдельные аргументы Chromium, включая пути с пробелами.
    for proc in /proc/[0-9]*; do
        [[ -O "$proc" ]] || continue
        mapfile -d '' -t args 2>/dev/null < "$proc/cmdline" || continue
        (( ${#args[@]} )) || continue
        case "${args[0]##*/}" in
            chromium|chromium-browser|chrome) ;;
            *) continue ;;
        esac
        for arg in "${args[@]}"; do
            if [[ "$arg" == "--user-data-dir=$PROFILE" ]]; then
                return 0
            fi
        done
    done
    return 1
}

BRIDGE_STATE="$RUNTIME_DIR/chromium-mas-bridge-${UID_NUM}.state"
BRIDGE_LOCK="$RUNTIME_DIR/chromium-mas-bridge-${UID_NUM}.lock"
BRIDGE_LOG="$RUNTIME_DIR/chromium-mas-bridge-${UID_NUM}.log"
PROXY_HASH="$(printf '%s' "$SOCKS_PROXY" | sha256sum | awk '{print $1}')"
BRIDGE_PID=""
BRIDGE_PORT=""
BRIDGE_START=""

reuse_bridge() {
    local pid port hash start
    local -a args
    [[ -r "$BRIDGE_STATE" ]] || return 1
    IFS=$'\t' read -r pid port hash start < "$BRIDGE_STATE" || return 1
    [[ "$pid" =~ ^[1-9][0-9]*$ && "$port" =~ ^[1-9][0-9]{0,4}$ && "$start" =~ ^[0-9]+$ ]] || return 1
    [[ "$hash" == "$PROXY_HASH" && -O "/proc/$pid" ]] || return 1
    mapfile -d '' -t args 2>/dev/null < "/proc/$pid/cmdline" || return 1
    [[ "${args[1]:-}" == -c && "${args[3]:-}" == flow-ra-chromium-bridge ]] || return 1
    # Поле 22 — время запуска процесса, после удаления PID и имени это поле 20.
    [[ "$(awk '{sub(/^.*\) /, ""); print $20}' "/proc/$pid/stat" 2>/dev/null)" == "$start" ]] || return 1
    (exec 3<>"/dev/tcp/127.0.0.1/$port") 2>/dev/null || return 1
    BRIDGE_PID="$pid"
    BRIDGE_PORT="$port"
    BRIDGE_START="$start"
}

{
    flock -x 9
    # Меняем настройки и удаляем старые блокировки только у закрытого профиля.
    if ! is_profile_running; then
        rm -f "$PROFILE/SingletonLock" "$PROFILE/SingletonSocket" "$PROFILE/SingletonCookie"

        mkdir -p "$PROFILE/Default"
        python3 -c '
import json, os, sys
pref_path = sys.argv[1]
prefs = {}
if os.path.exists(pref_path):
    try:
        with open(pref_path, "r", encoding="utf-8") as f:
            prefs = json.load(f)
    except Exception:
        prefs = {}
intl = prefs.setdefault("intl", {})
raw_langs = intl.get("accept_languages", "")
langs = [x.strip() for x in raw_langs.split(",") if x.strip()] if isinstance(raw_langs, str) and raw_langs else ["en-US", "en"]
for code in ("en-US", "en", "ru-RU", "ru"):
    if code not in langs:
        langs.append(code)
intl["accept_languages"] = ",".join(langs)
spell = prefs.setdefault("spellcheck", {})
dicts = spell.get("dictionaries")
if not isinstance(dicts, list):
    dicts = []
for d in ("en-US", "ru"):
    if d not in dicts:
        dicts.append(d)
spell["dictionaries"] = dicts
tmp = pref_path + ".tmp"
with open(tmp, "w", encoding="utf-8") as f:
    json.dump(prefs, f, ensure_ascii=False, separators=(",", ":"))
os.replace(tmp, pref_path)
' "$PROFILE/Default/Preferences"
    fi

    if ! reuse_bridge; then
        read -r BRIDGE_PID BRIDGE_PORT BRIDGE_START < <(
            SOCKS_PROXY="$SOCKS_PROXY" BRIDGE_LOG="$BRIDGE_LOG" BRIDGE_STATE="$BRIDGE_STATE" PROXY_HASH="$PROXY_HASH" python3 -c '
import asyncio, os, socket, struct, sys, urllib.parse

u = urllib.parse.urlsplit(os.environ["SOCKS_PROXY"])
if u.scheme not in ("socks5", "socks5h") or not u.hostname:
    sys.stderr.write("Некорректный SOCKS_PROXY (ожидается socks5:// или socks5h://)\n")
    sys.exit(1)

SOCKS_HOST = u.hostname
SOCKS_PORT = u.port or 1080
SOCKS_USER = urllib.parse.unquote(u.username or "")
SOCKS_PASS = urllib.parse.unquote(u.password or "")

def encode_addr(host: str) -> bytes:
    try:
        return b"\x01" + socket.inet_aton(host)
    except OSError:
        pass
    try:
        return b"\x04" + socket.inet_pton(socket.AF_INET6, host)
    except OSError:
        pass
    hb = host.encode("utf-8")
    return bytes([3, len(hb)]) + hb

async def open_socks5(host: str, port: int):
    r, w = await asyncio.wait_for(asyncio.open_connection(SOCKS_HOST, SOCKS_PORT), timeout=15)
    try:
        has_auth = bool(SOCKS_USER or SOCKS_PASS)
        w.write(b"\x05\x02\x00\x02" if has_auth else b"\x05\x01\x00")
        await w.drain()
        ver, method = await r.readexactly(2)
        if ver != 5:
            raise RuntimeError("Invalid SOCKS5 version")
        if method == 2 and has_auth:
            ub, pb = SOCKS_USER.encode("utf-8"), SOCKS_PASS.encode("utf-8")
            w.write(bytes([1, len(ub)]) + ub + bytes([len(pb)]) + pb)
            await w.drain()
            _, status = await r.readexactly(2)
            if status != 0:
                raise RuntimeError("SOCKS5 auth failed")
        elif method != 0:
            raise RuntimeError(f"SOCKS5 method rejected: {method}")

        w.write(b"\x05\x01\x00" + encode_addr(host) + struct.pack("!H", port))
        await w.drain()
        hdr = await r.readexactly(4)
        if hdr[1] != 0:
            raise RuntimeError(f"SOCKS5 connect failed: {hdr[1]}")
        atyp = hdr[3]
        if atyp == 1:
            await r.readexactly(6)
        elif atyp == 4:
            await r.readexactly(18)
        elif atyp == 3:
            ln = (await r.readexactly(1))[0]
            await r.readexactly(ln + 2)
        else:
            raise RuntimeError(f"Unsupported ATYP: {atyp}")
        return r, w
    except Exception:
        w.close()
        raise

async def pump(src: asyncio.StreamReader, dst: asyncio.StreamWriter):
    try:
        while True:
            data = await src.read(65536)
            if not data:
                break
            dst.write(data)
            await dst.drain()
    except Exception:
        pass
    finally:
        try:
            dst.close()
        except Exception:
            pass

async def handle_client(cr: asyncio.StreamReader, cw: asyncio.StreamWriter):
    uw = None
    try:
        head = await asyncio.wait_for(cr.readuntil(b"\r\n\r\n"), timeout=15)
        lines = head.decode("latin-1").split("\r\n")
        parts = lines[0].split(" ", 2)
        if len(parts) != 3:
            cw.close()
            return
        method, target, proto = parts
        if method.upper() == "CONNECT":
            host, _, p = target.rpartition(":")
            host = host.strip("[]")
            port = int(p) if p else 443
            ur, uw = await open_socks5(host, port)
            cw.write(b"HTTP/1.1 200 Connection Established\r\n\r\n")
            await cw.drain()
        else:
            pu = urllib.parse.urlsplit(target)
            host = pu.hostname
            if not host:
                cw.close()
                return
            port = pu.port or (443 if pu.scheme == "https" else 80)
            path = urllib.parse.urlunsplit(("", "", pu.path or "/", pu.query, ""))
            ur, uw = await open_socks5(host, port)
            hdrs = [f"{method} {path} {proto}"]
            for h in lines[1:]:
                if h and not h.lower().startswith(("proxy-connection:", "connection:")):
                    hdrs.append(h)
            hdrs.append("Connection: close")
            uw.write(("\r\n".join(hdrs) + "\r\n\r\n").encode("latin-1"))
            await uw.drain()

        await asyncio.gather(pump(cr, uw), pump(ur, cw))
    except Exception:
        try:
            if uw is None:
                cw.write(b"HTTP/1.1 502 Bad Gateway\r\n\r\n")
        except Exception:
            pass
    finally:
        for s in (cw, uw):
            if s is not None:
                try:
                    s.close()
                except Exception:
                    pass

async def serve(w_fd: int):
    srv = await asyncio.start_server(handle_client, "127.0.0.1", 0)
    port = srv.sockets[0].getsockname()[1]
    with open("/proc/self/stat") as stat:
        start = stat.read().rsplit(") ", 1)[1].split()[19]
    state = os.environ["BRIDGE_STATE"]
    record = "{}\t{}\t{}\t{}\n".format(os.getpid(), port, os.environ["PROXY_HASH"], start)
    tmp = f"{state}.{os.getpid()}.tmp"
    with os.fdopen(os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600), "w") as out:
        out.write(record)
    os.replace(tmp, state)
    os.write(w_fd, f"{os.getpid()} {port} {start}\n".encode("ascii"))
    os.close(w_fd)
    # Мост завершает себя сам, когда его запись заменена или удалена.
    async with srv:
        while True:
            await asyncio.sleep(1)
            try:
                with open(state) as current:
                    if current.read() != record:
                        return
            except FileNotFoundError:
                return

r_fd, w_fd = os.pipe()
pid = os.fork()
if pid == 0:
    os.close(r_fd)
    os.setsid()
    max_fd = min(os.sysconf("SC_OPEN_MAX"), 65536)
    for fd in range(3, max_fd):
        if fd != w_fd:
            try:
                os.close(fd)
            except OSError:
                pass
    devnull = os.open(os.devnull, os.O_RDWR)
    logfd = os.open(os.environ["BRIDGE_LOG"], os.O_WRONLY | os.O_CREAT | os.O_APPEND, 0o600)
    os.dup2(devnull, 0)
    os.dup2(devnull, 1)
    os.dup2(logfd, 2)
    if devnull > 2:
        os.close(devnull)
    if logfd > 2:
        os.close(logfd)
    asyncio.run(serve(w_fd))
    sys.exit(0)
else:
    os.close(w_fd)
    data = os.read(r_fd, 128)
    os.close(r_fd)
    if not data:
        sys.stderr.write("Не удалось запустить локальный HTTP->SOCKS5 мост\n")
        sys.exit(1)
    sys.stdout.write(data.decode("ascii"))
' flow-ra-chromium-bridge
        )
        if [[ -z "$BRIDGE_PID" || -z "$BRIDGE_PORT" || -z "$BRIDGE_START" ]]; then
            echo "Не удалось получить порт локального моста" >&2
            exit 1
        fi
    fi
} 9>"$BRIDGE_LOCK"

cleanup() {
    local record
    printf -v record '%s\t%s\t%s\t%s' "$BRIDGE_PID" "$BRIDGE_PORT" "$PROXY_HASH" "$BRIDGE_START"
    {
        flock -x 9
        if [[ -r "$BRIDGE_STATE" && "$(<"$BRIDGE_STATE")" == "$record" ]] && ! is_profile_running; then
            rm -f -- "$BRIDGE_STATE"
        fi
    } 9>"$BRIDGE_LOCK"
}
trap cleanup EXIT

export TZ="America/New_York"
if locale -a 2>/dev/null | grep -iE '^en_US\.utf-?8$' >/dev/null; then
    export LANG="en_US.UTF-8"
else
    export LANG="C.UTF-8"
fi
export LANGUAGE="en_US:en:ru"
unset LC_ALL LC_MESSAGES

"$CHROMIUM_BIN" \
    --user-data-dir="$PROFILE" \
    --lang=en-US \
    --force-webrtc-ip-handling-policy=disable_non_proxied_udp \
    --proxy-server="http://127.0.0.1:${BRIDGE_PORT}" \
    --host-resolver-rules="MAP * ~NOTFOUND , EXCLUDE 127.0.0.1" \
    --no-first-run --no-default-browser-check \
    "$@"
