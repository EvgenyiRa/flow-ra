#!/bin/bash
# Запускается в фоне в контейнере. Для тестов из терминала VS Code не требуется.
extension=ms-playwright.playwright
agent_dir="$HOME/.vscode-server"

# На чистом томе Dev Containers распакует сервер только при первом подключении.
# При обновлениях VS Code в томе могут остаться несколько версий.
echo "Ожидаю VS Code Server для проверки $extension..."
server=""
while [[ -z "$server" ]]; do
  for candidate in "$agent_dir"/bin/*/bin/code-server \
                   "$agent_dir"/bin/*/*/bin/code-server \
                   "$agent_dir"/cli/servers/*/server/bin/code-server \
                   /vscode/vscode-server/bin/*/*/bin/code-server; do
    if [[ -x "$candidate" && ( -z "$server" || "$candidate" -nt "$server" ) ]]; then
      server="$candidate"
    fi
  done
  if [[ -z "$server" ]]; then
    sleep 5
  fi
done

cli=("$server" --extensions-dir "$agent_dir/extensions")
list_extensions() {
  # При распаковке исполняемый файл может появиться раньше остальных файлов.
  for attempt in {1..5}; do
    if installed=$("${cli[@]}" --list-extensions); then
      return 0
    fi
    if (( attempt < 5 )); then sleep 3; fi
  done
  return 1
}

if ! list_extensions; then
  echo "⚠️ Не удалось получить список расширений через $server." >&2
  exit 1
fi
if grep -Fxiq "$extension" <<< "$installed"; then
  echo "Расширение $extension уже установлено."
  exit 0
fi

echo "Устанавливаю $extension в контейнер..."
if "${cli[@]}" --install-extension "$extension" && list_extensions && grep -Fxiq "$extension" <<< "$installed"; then
  echo "Расширение $extension установлено."
else
  echo "⚠️ Не удалось подтвердить установку $extension. Проверьте доступ к Marketplace или установите расширение через VS Code в контейнере." >&2
  exit 1
fi
