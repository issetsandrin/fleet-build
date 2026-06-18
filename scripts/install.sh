#!/usr/bin/env bash
set -euo pipefail

# Instala dependências e gera o AppImage do Verso Fleet.
# Uso:  bash scripts/install.sh

cd "$(dirname "$0")/.."

echo ">> Verificando pré-requisitos…"
command -v node >/dev/null || { echo "ERRO: Node.js não encontrado (precisa de 18+)."; exit 1; }
command -v git >/dev/null || { echo "ERRO: git não encontrado."; exit 1; }

NODE_MAJOR="$(node -p 'process.versions.node.split(".")[0]')"
if [[ "$NODE_MAJOR" -lt 18 ]]; then
  echo "ERRO: Node 18+ é necessário (atual: $(node -v))."; exit 1
fi

if [[ ! -f "$HOME/.claude/.credentials.json" && -z "${ANTHROPIC_API_KEY:-}" && -z "${CLAUDE_CODE_OAUTH_TOKEN:-}" ]]; then
  echo ">> Aviso: nenhuma credencial Claude encontrada."
  echo "   Rode 'claude login' (ou 'claude setup-token') antes de usar o app."
fi

echo ">> Instalando dependências…"
npm ci 2>/dev/null || npm install

echo ">> Gerando AppImage (+ .deb)…"
npm run dist

echo ""
echo ">> Pronto! Binários em ./release/"
ls -1 release/*.AppImage 2>/dev/null || true
echo ""
echo "   Para rodar:  chmod +x release/*.AppImage && ./release/*.AppImage"
