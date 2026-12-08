#!/bin/sh
# LiveFlow Bridge — duplo clique (macOS) ou ./iniciar-mac-linux.command (Linux)
cd "$(dirname "$0")" || exit 1
command -v node >/dev/null 2>&1 || { echo "Node.js não encontrado. Instale em https://nodejs.org"; exit 1; }
[ -d node_modules ] || npm install --omit=dev
exec node server.js
