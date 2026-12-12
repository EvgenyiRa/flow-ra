FROM ghcr.io/fosawa/claudecode-devcontainer:latest

# Версия Codex CLI: https://github.com/openai/codex/releases
ARG CODEX_VERSION=0.177.3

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

RUN install -d -m 0700 -o vscode -g vscode /home/vscode/.gemini

USER vscode

ENV PATH="${PATH}:/home/vscode/.local/bin"

# Официальный установщик Antigravity CLI: https://antigravity.google/docs/getting-started/?tab=cli
# Бинарник переносим в libexec, чтобы автообновление не перезаписало обёртку в .local/bin/agy.
RUN set -eu; \
    installer="$(mktemp)"; \
    trap 'rm -f "$installer"' EXIT; \
    curl -fsSL --retry 3 --retry-delay 2 -o "$installer" https://antigravity.google/cli/install.sh; \
    bash "$installer" --dir /home/vscode/.local/bin; \
    mkdir -p /home/vscode/.local/libexec; \
    mv /home/vscode/.local/bin/agy /home/vscode/.local/libexec/agy; \
    ln -sf /usr/local/libexec/proxy-wrapper.sh /home/vscode/.local/bin/agy; \
    /home/vscode/.local/bin/agy --version
