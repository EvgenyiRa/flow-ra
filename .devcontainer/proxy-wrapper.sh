#!/usr/bin/env bash
set -euo pipefail

# Единая обёртка запуска CLI-инструментов (agy, codex) с опциональным проксированием.
# Целевой бинарник и файл конфигурации выбираются по имени команды запуска.
cmd_name="${0##*/}"

case "$cmd_name" in
  agy)
    TARGET_BIN="/home/vscode/.local/libexec/agy"
    PROXY_VAR="AGY_PROXY"
    PROXY_FILE_VAR="AGY_PROXY_FILE"
    ENV_REL_PATH=".devcontainer/agy-proxy.env"
    USE_HTTP_BRIDGE=0
    ;;
  codex)
    TARGET_BIN="/opt/codex/bin/codex"
    PROXY_VAR="CODEX_PROXY"
    PROXY_FILE_VAR="CODEX_PROXY_FILE"
    ENV_REL_PATH=".devcontainer/codex-proxy.env"
    # HTTP-клиент codex (reqwest) не подключается через socks5:// / socks5h:// напрямую,
    # поэтому для SOCKS5 автоматически поднимается локальный HTTP CONNECT -> SOCKS5 мост.
    USE_HTTP_BRIDGE=1
    ;;
  *)
    printf 'proxy-wrapper: неизвестная команда "%s"\n' "$cmd_name" >&2
    exit 1
    ;;
esac

# Ищем файл с прокси: сначала явный *_PROXY_FILE, затем вверх от $PWD,
# и в качестве запасного варианта — в /workspaces/*/.devcontainer/<name>-proxy.env.
find_proxy_file() {
  local explicit_file="${!PROXY_FILE_VAR:-}"
  if [[ -n "$explicit_file" && -f "$explicit_file" && -r "$explicit_file" ]]; then
    printf '%s\n' "$explicit_file"
    return 0
  fi

  local dir="$PWD"
  while true; do
    if [[ -f "$dir/$ENV_REL_PATH" && -r "$dir/$ENV_REL_PATH" ]]; then
      printf '%s\n' "$dir/$ENV_REL_PATH"
      return 0
    fi
    if [[ "$dir" == "/" ]]; then
      break
    fi
    dir="${dir%/*}"
    [[ -z "$dir" ]] && dir="/"
  done

  local candidate
  for candidate in /workspaces/*/"$ENV_REL_PATH"; do
    if [[ -f "$candidate" && -r "$candidate" ]]; then
      printf '%s\n' "$candidate"
      return 0
    fi
  done

  return 1
}

# Читаем переменную из env-файла без eval/source, чтобы спецсимволы в пароле не раскрывались shell.
read_env_value() {
  local file="$1"
  local key="$2"
  local line="" value=""

  while IFS= read -r line || [[ -n "$line" ]]; do
    line="${line%$'\r'}"
    # Пропускаем пустые строки и комментарии.
    [[ "$line" =~ ^[[:space:]]*(#|$) ]] && continue
    # Поддерживаем форматы KEY=... и export KEY=...
    if [[ "$line" =~ ^[[:space:]]*(export[[:space:]]+)?([A-Za-z_][A-Za-z0-9_]*)[[:space:]]*=(.*)$ ]]; then
      [[ "${BASH_REMATCH[2]}" == "$key" ]] || continue
      value="${BASH_REMATCH[3]}"
      # Убираем пробелы по краям.
      value="${value#"${value%%[![:space:]]*}"}"
      value="${value%"${value##*[![:space:]]}"}"
      # Снимаем парные внешние кавычки ('...' или "...").
      if [[ ${#value} -ge 2 ]]; then
        if [[ "${value:0:1}" == '"' && "${value: -1}" == '"' ]]; then
          value="${value:1:${#value}-2}"
        elif [[ "${value:0:1}" == "'" && "${value: -1}" == "'" ]]; then
          value="${value:1:${#value}-2}"
        fi
      fi
    fi
  done < "$file"

  printf '%s' "$value"
}

find_node_bin() {
  local cand
  if command -v node >/dev/null 2>&1; then
    command -v node
    return 0
  fi
  for cand in /vscode/vscode-server/bin/linux-x64/*/node /home/vscode/.vscode-server/bin/*/node; do
    if [[ -x "$cand" ]]; then
      printf '%s\n' "$cand"
      return 0
    fi
  done
  return 1
}

# Запускает или переиспользует локальный HTTP-мост поверх SOCKS5.
# Мост остаётся работать в фоне, чтобы фоновый app-server-daemon codex не терял прокси.
ensure_http_bridge() {
  local upstream="$1"
  local uid state_file lock_file node_bin bridge_script
  local desired_hash old_pid old_port old_hash old_start bridge_url
  local -a bridge_args

  uid="$(id -u)"
  state_file="/tmp/${cmd_name}-http-bridge-${uid}.state"
  lock_file="/tmp/${cmd_name}-http-bridge-${uid}.lock"
  bridge_script="/usr/local/libexec/socks-http-bridge.js"
  if [[ ! -r "$bridge_script" ]]; then
    bridge_script="$(dirname "$(readlink -f "$0")")/socks-http-bridge.js"
  fi

  node_bin="$(find_node_bin)" || {
    printf 'proxy-wrapper: node не найден для запуска HTTP-SOCKS5 моста\n' >&2
    return 1
  }

  desired_hash="$(printf '%s' "$upstream" | sha256sum | awk '{print $1}')"

  {
    flock -x 9
    if [[ -r "$state_file" ]]; then
      IFS=$'\t' read -r old_pid old_port old_hash old_start < "$state_file" || true
      # Поле 22 в /proc/PID/stat — время запуска. Имя процесса в скобках может содержать пробелы.
      if [[ "$old_pid" =~ ^[1-9][0-9]*$ && "$old_port" =~ ^[1-9][0-9]{0,4}$ && "$old_start" =~ ^[0-9]+$ ]] \
         && [[ "$old_hash" == "$desired_hash" && -O "/proc/$old_pid" ]] \
         && mapfile -d '' -t bridge_args 2>/dev/null < "/proc/$old_pid/cmdline" \
         && [[ "${bridge_args[1]:-}" == "$bridge_script" && "${bridge_args[2]:-}" == --serve ]] \
         && [[ "$(awk '{sub(/^.*\) /, ""); print $20}' "/proc/$old_pid/stat" 2>/dev/null)" == "$old_start" ]] \
         && (exec 3<>"/dev/tcp/127.0.0.1/$old_port") 2>/dev/null; then
        printf 'http://127.0.0.1:%s\n' "$old_port"
        return 0
      fi
    fi

    bridge_url="$(UPSTREAM_SOCKS_URL="$upstream" BRIDGE_STATE_FILE="$state_file" "$node_bin" "$bridge_script" --daemon)"
    printf '%s\n' "$bridge_url"
  } 9>"$lock_file"
}

proxy_url=""
proxy_file=""
if declare -p "$PROXY_VAR" &>/dev/null; then
  proxy_url="${!PROXY_VAR}"
elif proxy_file="$(find_proxy_file)"; then
  proxy_url="$(read_env_value "$proxy_file" "$PROXY_VAR")"
fi

# Устанавливаем переменные прокси только если значение задано и непустое.
if [[ -n "$proxy_url" ]]; then
  if [[ "$USE_HTTP_BRIDGE" -eq 1 && "$proxy_url" =~ ^socks5h?:// ]]; then
    proxy_url="$(ensure_http_bridge "$proxy_url")"
  fi

  export HTTP_PROXY="$proxy_url"
  export HTTPS_PROXY="$proxy_url"
  export ALL_PROXY="$proxy_url"

  if ! declare -p NO_PROXY &>/dev/null && [[ -n "$proxy_file" ]]; then
    file_no_proxy="$(read_env_value "$proxy_file" "NO_PROXY")"
    if [[ -n "$file_no_proxy" ]]; then
      export NO_PROXY="$file_no_proxy"
    fi
  fi
fi

exec "$TARGET_BIN" "$@"
