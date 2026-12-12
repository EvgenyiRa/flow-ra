#!/usr/bin/env sh
set -eu

# Скачивает архивы Codex, Antigravity (agy) и Kimi Code CLI в .devcontainer,
# только если архив нужной версии и архитектуры ещё отсутствует на диске.
SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
DOCKERFILE_PATH="${SCRIPT_DIR}/Dockerfile"

read_dockerfile_arg() {
  arg_name="$1"
  sed -n "s/^[[:space:]]*ARG[[:space:]]\{1,\}${arg_name}=//p" "${DOCKERFILE_PATH}" \
    | head -n 1 \
    | tr -d '\r' \
    | sed 's/[[:space:]]*$//'
}

fetch_text() {
  url="$1"
  if command -v curl >/dev/null 2>&1; then
    curl -fsSL "$url"
  elif command -v wget >/dev/null 2>&1; then
    wget -q -O - "$url"
  else
    echo "download-archives: neither curl nor wget is installed" >&2
    return 1
  fi
}

download_file() {
  url="$1"
  dest="$2"
  if command -v curl >/dev/null 2>&1; then
    curl -fSL --retry 3 --retry-delay 2 -o "$dest" "$url"
  elif command -v wget >/dev/null 2>&1; then
    wget -O "$dest" "$url"
  else
    echo "download-archives: neither curl nor wget is installed" >&2
    return 1
  fi
}

verify_sha() {
  algo="$1"
  file="$2"
  expected="$3"
  actual=""
  if [ "$algo" = "512" ]; then
    if command -v sha512sum >/dev/null 2>&1; then
      actual="$(sha512sum "$file" | awk '{print $1}')"
    elif command -v shasum >/dev/null 2>&1; then
      actual="$(shasum -a 512 "$file" | awk '{print $1}')"
    fi
  elif [ "$algo" = "256" ]; then
    if command -v sha256sum >/dev/null 2>&1; then
      actual="$(sha256sum "$file" | awk '{print $1}')"
    elif command -v shasum >/dev/null 2>&1; then
      actual="$(shasum -a 256 "$file" | awk '{print $1}')"
    fi
  fi
  if [ -n "$actual" ] && [ "$actual" != "$expected" ]; then
    echo "download-archives: sha${algo} mismatch for $file (expected $expected, got $actual)" >&2
    return 1
  fi
}

parse_json_key() {
  payload="$1"
  key="$2"
  printf '%s\n' "$payload" | sed -n 's/.*"'"$key"'"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p' | head -n 1
}

ARCH="$(uname -m)"
case "${ARCH}" in
  x86_64|amd64)
    codex_arch="x86_64"
    agy_arch="amd64"
    kimi_arch="x64"
    ;;
  aarch64|arm64)
    codex_arch="aarch64"
    agy_arch="arm64"
    kimi_arch="arm64"
    ;;
  *)
    echo "download-archives: unsupported architecture ${ARCH}" >&2
    exit 1
    ;;
esac

TMP_FILES=""
cleanup() {
  for f in ${TMP_FILES}; do
    rm -rf "$f"
  done
}
trap cleanup EXIT INT TERM

register_tmp() {
  TMP_FILES="${TMP_FILES} $1"
}

# 1. Codex CLI
CODEX_VERSION="${CODEX_VERSION:-$(read_dockerfile_arg CODEX_VERSION)}"
if [ -z "${CODEX_VERSION}" ]; then
  echo "codex: failed to determine CODEX_VERSION from ${DOCKERFILE_PATH}" >&2
  exit 1
fi
codex_archive="codex-package-${CODEX_VERSION}-${codex_arch}-unknown-linux-musl.tar.gz"
codex_path="${SCRIPT_DIR}/${codex_archive}"
if [ -s "${codex_path}" ]; then
  echo "codex: archive already exists (${codex_archive}), skipping download."
else
  codex_url="https://github.com/openai/codex/releases/download/rust-v${CODEX_VERSION}/codex-package-${codex_arch}-unknown-linux-musl.tar.gz"
  codex_tmp="${codex_path}.tmp.$$"
  register_tmp "${codex_tmp}"
  echo "codex: downloading ${codex_archive} from ${codex_url}..."
  download_file "${codex_url}" "${codex_tmp}"
  if command -v gzip >/dev/null 2>&1; then
    gzip -t "${codex_tmp}"
  fi
  mv -f "${codex_tmp}" "${codex_path}"
  echo "codex: saved ${codex_path}"
fi

# 2. Antigravity CLI (agy)
AGY_VERSION="${AGY_VERSION:-$(read_dockerfile_arg AGY_VERSION)}"
if [ -z "${AGY_VERSION}" ]; then
  echo "agy: failed to determine AGY_VERSION from ${DOCKERFILE_PATH}" >&2
  exit 1
fi
agy_archive="agy-package-${AGY_VERSION}-linux-${agy_arch}.tar.gz"
agy_path="${SCRIPT_DIR}/${agy_archive}"
if [ -s "${agy_path}" ]; then
  echo "agy: archive already exists (${agy_archive}), skipping download."
else
  agy_manifest_url="https://antigravity-cli-auto-updater-974169037036.us-central1.run.app/manifests/linux_${agy_arch}.json"
  echo "agy: querying manifest ${agy_manifest_url}..."
  agy_manifest="$(fetch_text "${agy_manifest_url}")"
  agy_manifest_ver="$(parse_json_key "${agy_manifest}" "version")"
  agy_url="$(parse_json_key "${agy_manifest}" "url")"
  agy_sha512="$(parse_json_key "${agy_manifest}" "sha512")"
  if [ -z "${agy_url}" ] || [ -z "${agy_sha512}" ]; then
    echo "agy: failed to parse manifest from ${agy_manifest_url}" >&2
    exit 1
  fi
  if [ "${agy_manifest_ver}" != "${AGY_VERSION}" ]; then
    echo "agy: Dockerfile AGY_VERSION=${AGY_VERSION}, но актуальный манифест отдаёт ${agy_manifest_ver}. Обновите ARG AGY_VERSION в Dockerfile или положите ${agy_archive} в .devcontainer." >&2
    exit 1
  fi
  agy_tmp="${agy_path}.tmp.$$"
  register_tmp "${agy_tmp}"
  echo "agy: downloading ${agy_archive} from ${agy_url}..."
  download_file "${agy_url}" "${agy_tmp}"
  verify_sha "512" "${agy_tmp}" "${agy_sha512}"
  if command -v gzip >/dev/null 2>&1; then
    gzip -t "${agy_tmp}"
  fi
  mv -f "${agy_tmp}" "${agy_path}"
  echo "agy: saved ${agy_path}"
fi

# 3. Kimi Code CLI
KIMI_VERSION="${KIMI_VERSION:-$(read_dockerfile_arg KIMI_VERSION)}"
if [ -z "${KIMI_VERSION}" ]; then
  echo "kimi: failed to determine KIMI_VERSION from ${DOCKERFILE_PATH}" >&2
  exit 1
fi
kimi_archive="kimi-code-${KIMI_VERSION}-linux-${kimi_arch}.tar.gz"
kimi_path="${SCRIPT_DIR}/${kimi_archive}"
if [ -s "${kimi_path}" ]; then
  echo "kimi: archive already exists (${kimi_archive}), skipping download."
else
  kimi_url="https://code.kimi.com/kimi-code/binaries/${KIMI_VERSION}/kimi-code-linux-${kimi_arch}.tar.gz"
  kimi_manifest_url="https://code.kimi.com/kimi-code/binaries/${KIMI_VERSION}/manifest.json"
  kimi_tmp="${kimi_path}.tmp.$$"
  kimi_extract_dir="${kimi_path}.extract.$$"
  register_tmp "${kimi_tmp}"
  register_tmp "${kimi_extract_dir}"
  echo "kimi: downloading ${kimi_archive} from ${kimi_url}..."
  download_file "${kimi_url}" "${kimi_tmp}"
  if command -v gzip >/dev/null 2>&1; then
    gzip -t "${kimi_tmp}"
  fi
  kimi_manifest="$(fetch_text "${kimi_manifest_url}")"
  kimi_sha256="$(printf '%s' "${kimi_manifest}" | tr -d '\r\n' | sed -n 's/.*"linux-'"${kimi_arch}"'"[[:space:]]*:[[:space:]]*{[^}]*"checksum"[[:space:]]*:[[:space:]]*"\([a-f0-9]\{64\}\)".*/\1/p' | head -n 1)"
  if [ -z "${kimi_sha256}" ]; then
    echo "kimi: failed to parse sha256 checksum from ${kimi_manifest_url}" >&2
    exit 1
  fi
  mkdir -p "${kimi_extract_dir}"
  tar -xzf "${kimi_tmp}" -C "${kimi_extract_dir}"
  kimi_bin="${kimi_extract_dir}/kimi"
  if [ ! -f "${kimi_bin}" ]; then
    echo "kimi: extracted archive does not contain kimi binary" >&2
    exit 1
  fi
  verify_sha "256" "${kimi_bin}" "${kimi_sha256}"
  rm -rf "${kimi_extract_dir}"
  mv -f "${kimi_tmp}" "${kimi_path}"
  echo "kimi: saved ${kimi_path}"
fi

trap - EXIT INT TERM
