#!/usr/bin/env sh
set -eu

# Скачивает архив Codex CLI в .devcontainer только если архив нужной версии и архитектуры ещё не скачан.
SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
DOCKERFILE_PATH="${SCRIPT_DIR}/Dockerfile"

if [ "$#" -ge 1 ] && [ -n "$1" ]; then
  CODEX_VERSION="$1"
elif [ -z "${CODEX_VERSION:-}" ]; then
  CODEX_VERSION="$(sed -n 's/^[[:space:]]*ARG[[:space:]]\{1,\}CODEX_VERSION=//p' "${DOCKERFILE_PATH}" | head -n 1 | tr -d '\r' | sed 's/[[:space:]]*$//')"
fi

if [ -z "${CODEX_VERSION}" ]; then
  echo "codex: failed to determine CODEX_VERSION from ${DOCKERFILE_PATH}" >&2
  exit 1
fi

ARCH="${CODEX_ARCH:-$(uname -m)}"
case "${ARCH}" in
  x86_64|amd64) codex_arch=x86_64 ;;
  aarch64|arm64) codex_arch=aarch64 ;;
  *)
    echo "codex: unsupported architecture ${ARCH}" >&2
    exit 1
    ;;
esac

ARCHIVE_NAME="codex-package-${CODEX_VERSION}-${codex_arch}-unknown-linux-musl.tar.gz"
ARCHIVE_PATH="${SCRIPT_DIR}/${ARCHIVE_NAME}"
DOWNLOAD_URL="https://github.com/openai/codex/releases/download/rust-v${CODEX_VERSION}/codex-package-${codex_arch}-unknown-linux-musl.tar.gz"

if [ -s "${ARCHIVE_PATH}" ]; then
  echo "codex: archive already exists (${ARCHIVE_NAME}), skipping download."
  exit 0
fi

TMP_PATH="${ARCHIVE_PATH}.tmp.$$"
cleanup() {
  rm -f "${TMP_PATH}"
}
trap cleanup EXIT INT TERM

echo "codex: downloading ${ARCHIVE_NAME} from ${DOWNLOAD_URL}..."
if command -v curl >/dev/null 2>&1; then
  curl -fSL --retry 3 --retry-delay 2 -o "${TMP_PATH}" "${DOWNLOAD_URL}"
elif command -v wget >/dev/null 2>&1; then
  wget -O "${TMP_PATH}" "${DOWNLOAD_URL}"
else
  echo "codex: neither curl nor wget is installed" >&2
  exit 1
fi

if command -v gzip >/dev/null 2>&1; then
  gzip -t "${TMP_PATH}"
fi

mv -f "${TMP_PATH}" "${ARCHIVE_PATH}"
trap - EXIT INT TERM
echo "codex: saved ${ARCHIVE_PATH}"
