FROM ghcr.io/fosawa/claudecode-devcontainer:latest

# Версия Codex CLI: https://github.com/openai/codex/releases
ARG CODEX_VERSION=0.177.4
# Версия Antigravity CLI (agy): https://antigravity.google/cli/install.sh
ARG AGY_VERSION=1.5.30
# Версия Kimi Code CLI: https://code.kimi.com/kimi-code/latest
ARG KIMI_VERSION=2.10.0

USER root

# Часовой пояс США (Массачусетс) и американская локаль контейнера.
ENV TZ=America/New_York

RUN apt-get update \
 && DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends locales tzdata \
 && ln -snf "/usr/share/zoneinfo/${TZ}" /etc/localtime \
 && printf '%s\n' "${TZ}" > /etc/timezone \
 && sed -i 's/^# en_US\.UTF-8 UTF-8$/en_US.UTF-8 UTF-8/' /etc/locale.gen \
 && locale-gen \
 && update-locale LANG=en_US.UTF-8 \
 && rm -rf /var/lib/apt/lists/*

ENV LANG=en_US.UTF-8

RUN mkdir -p /home/vscode/.vscode-server/extensions \
 && chown -R vscode:vscode /home/vscode/.vscode-server

# Убираем неполные установки Codex, иначе они перехватывают запуск
RUN rm -f /home/vscode/.local/bin/codex \
          /home/vscode/.local/bin/codex-code-mode-host \
          /home/vscode/.local/bin/codex-exec-server \
          /usr/local/bin/codex \
          /usr/local/bin/codex-code-mode-host \
          /usr/local/bin/codex-exec-server

COPY proxy-wrapper.sh /usr/local/libexec/proxy-wrapper.sh
COPY socks-http-bridge.js /usr/local/libexec/socks-http-bridge.js
RUN sed -i 's/\r$//' /usr/local/libexec/proxy-wrapper.sh /usr/local/libexec/socks-http-bridge.js \
 && chmod 0755 /usr/local/libexec/proxy-wrapper.sh \
 && chmod 0644 /usr/local/libexec/socks-http-bridge.js

# Полный пакет Codex: codex + codex-code-mode-host + codex-exec-server + ресурсы.
# Одиночный codex-<arch>-unknown-linux-musl.tar.gz не подходит: без
# codex-code-mode-host агент не может запускать команды (даже pwd).
# Архив предварительно скачивается в .devcontainer через initializeCommand (download-codex.sh).
COPY codex-package-${CODEX_VERSION}-*.tar.gz /tmp/
RUN set -eux; \
    arch="$(uname -m)"; \
    case "$arch" in \
      x86_64|amd64) codex_arch=x86_64 ;; \
      aarch64|arm64) codex_arch=aarch64 ;; \
      *) echo "codex: unsupported architecture $arch" >&2; exit 1 ;; \
    esac; \
    archive="/tmp/codex-package-${CODEX_VERSION}-${codex_arch}-unknown-linux-musl.tar.gz"; \
    test -s "$archive"; \
    mkdir -p /opt/codex; \
    tar -xzf "$archive" -C /opt/codex; \
    rm -f /tmp/codex-package-${CODEX_VERSION}-*.tar.gz; \
    chmod +x /opt/codex/bin/*; \
    ln -sf /usr/local/libexec/proxy-wrapper.sh /usr/local/bin/codex; \
    ln -sf /opt/codex/bin/codex-code-mode-host /usr/local/bin/codex-code-mode-host; \
    ln -sf /opt/codex/bin/codex-exec-server /usr/local/bin/codex-exec-server; \
    test -x /usr/local/bin/codex-code-mode-host; \
    codex --version

RUN mkdir -p /home/vscode/.codex && chown vscode:vscode /home/vscode/.codex

# Kimi Code CLI: архив предварительно скачивается в .devcontainer через initializeCommand (download-archives.sh).
# Расширение IDE и volume ~/.kimi-code настраивает feature kimi-dev (при installCli: false).
COPY kimi-code-${KIMI_VERSION}-*.tar.gz /tmp/
RUN set -eux; \
    arch="$(uname -m)"; \
    case "$arch" in \
      x86_64|amd64) kimi_arch=x64 ;; \
      aarch64|arm64) kimi_arch=arm64 ;; \
      *) echo "kimi: unsupported architecture $arch" >&2; exit 1 ;; \
    esac; \
    archive="/tmp/kimi-code-${KIMI_VERSION}-linux-${kimi_arch}.tar.gz"; \
    test -s "$archive"; \
    tar -xzf "$archive" -C /tmp kimi; \
    install -m 0755 /tmp/kimi /usr/local/bin/kimi; \
    rm -f /tmp/kimi /tmp/kimi-code-${KIMI_VERSION}-*.tar.gz; \
    /usr/local/bin/kimi --version

RUN install -d -m 0700 -o vscode -g vscode /home/vscode/.gemini

USER vscode

ENV PATH="${PATH}:/home/vscode/.local/bin"

# Antigravity CLI (agy): архив предварительно скачивается в .devcontainer через initializeCommand (download-archives.sh).
# Бинарник переносим в libexec, чтобы автообновление не перезаписало обёртку в .local/bin/agy.
COPY --chown=vscode:vscode agy-package-${AGY_VERSION}-*.tar.gz /tmp/
RUN set -eux; \
    arch="$(uname -m)"; \
    case "$arch" in \
      x86_64|amd64) agy_arch=amd64 ;; \
      aarch64|arm64) agy_arch=arm64 ;; \
      *) echo "agy: unsupported architecture $arch" >&2; exit 1 ;; \
    esac; \
    archive="/tmp/agy-package-${AGY_VERSION}-linux-${agy_arch}.tar.gz"; \
    test -s "$archive"; \
    mkdir -p /home/vscode/.local/bin /home/vscode/.local/libexec; \
    tar -xzf "$archive" -C /home/vscode/.local/libexec antigravity; \
    mv -f /home/vscode/.local/libexec/antigravity /home/vscode/.local/libexec/agy; \
    chmod 0755 /home/vscode/.local/libexec/agy; \
    /home/vscode/.local/libexec/agy install --dir /home/vscode/.local/bin || true; \
    ln -sf /usr/local/libexec/proxy-wrapper.sh /home/vscode/.local/bin/agy; \
    rm -f /tmp/agy-package-${AGY_VERSION}-*.tar.gz; \
    /home/vscode/.local/bin/agy --version
