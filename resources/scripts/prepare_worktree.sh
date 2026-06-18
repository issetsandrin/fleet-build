#!/usr/bin/env bash
set -euo pipefail

# Cria (ou reutiliza) um git worktree isolado para uma task, a partir de origin/<base>.
# Permite trabalhar em varias branches do MESMO repo ao mesmo tempo, sem colisao.
#
# Uso:
#   prepare_worktree.sh --repo verso-api --task DEV-1234 --slug corrige-frete \
#                       [--type hotfix|feature] [--base release|dev]
#
# Saida: imprime na ULTIMA linha  ->  WORKTREE_PATH=<caminho-absoluto>
# para o orquestrador capturar onde o agente deve trabalhar.

PROJECTS_DIR="${PROJECTS_DIR:-$HOME/projects}"
WORKTREES_DIR="${WORKTREES_DIR:-$PROJECTS_DIR/.worktrees}"

REPO="" TASK="" SLUG="" TYPE="hotfix" BASE="release" LINK_DEPS=1
# Pastas de dependencias pesadas (gitignored) que serao linkadas do repo principal.
DEP_DIRS=(node_modules vendor)

while [[ $# -gt 0 ]]; do
  case "$1" in
    --repo) REPO="$2"; shift 2;;
    --task) TASK="$2"; shift 2;;
    --slug) SLUG="$2"; shift 2;;
    --type) TYPE="$2"; shift 2;;
    --base) BASE="$2"; shift 2;;
    --no-link-deps) LINK_DEPS=0; shift;;
    *) echo "Argumento desconhecido: $1" >&2; exit 2;;
  esac
done

if [[ -z "$REPO" || -z "$TASK" ]]; then
  echo "Uso: --repo <repo> --task <DEV-XXX> [--slug s] [--type hotfix|feature] [--base release|dev]" >&2
  exit 2
fi

REPO_DIR="$PROJECTS_DIR/$REPO"
[[ -d "$REPO_DIR/.git" ]] || { echo "ERRO: $REPO_DIR nao e um repositorio git." >&2; exit 1; }

# Normaliza o slug: minusculo, kebab-case, sem caracteres estranhos.
SLUG="$(echo "$SLUG" | tr '[:upper:]' '[:lower:]' | tr ' _' '--' | sed 's/[^a-z0-9-]//g; s/--*/-/g; s/^-//; s/-$//')"
BRANCH="$TYPE/${TASK}${SLUG:+-$SLUG}"
WT_PATH="$WORKTREES_DIR/${REPO}__${TASK}"

mkdir -p "$WORKTREES_DIR"

# Idempotente: se ja existe worktree para a task, apenas reporta.
if [[ -d "$WT_PATH" ]]; then
  echo ">> Worktree ja existe: $WT_PATH (branch: $(git -C "$WT_PATH" rev-parse --abbrev-ref HEAD 2>/dev/null || echo '?'))"
  echo "WORKTREE_PATH=$WT_PATH"
  exit 0
fi

echo ">> Atualizando origin/$BASE em $REPO ..."
git -C "$REPO_DIR" fetch origin "$BASE" --tags --quiet

if git -C "$REPO_DIR" show-ref --verify --quiet "refs/heads/$BRANCH"; then
  echo ">> Branch $BRANCH ja existe localmente; criando worktree sobre ela."
  git -C "$REPO_DIR" worktree add "$WT_PATH" "$BRANCH"
elif git -C "$REPO_DIR" show-ref --verify --quiet "refs/remotes/origin/$BRANCH"; then
  echo ">> Branch origin/$BRANCH existe no remote; criando worktree de rastreamento."
  git -C "$REPO_DIR" worktree add "$WT_PATH" -b "$BRANCH" "origin/$BRANCH"
else
  echo ">> Criando branch $BRANCH a partir de origin/$BASE."
  git -C "$REPO_DIR" worktree add "$WT_PATH" -b "$BRANCH" "origin/$BASE"
fi

# Liga as pastas de dependencias pesadas do repo principal ao worktree, via symlink.
# Evita reinstalar 1-2 GB (node_modules / vendor) a cada worktree.
if [[ "$LINK_DEPS" -eq 1 ]]; then
  linked_any=0
  for dep in "${DEP_DIRS[@]}"; do
    if [[ -d "$REPO_DIR/$dep" && ! -e "$WT_PATH/$dep" ]]; then
      ln -s "$REPO_DIR/$dep" "$WT_PATH/$dep"
      echo ">> Dependencias linkadas: $dep -> repo principal (symlink, sem copia)."
      linked_any=1
    fi
  done
  if [[ "$linked_any" -eq 1 ]]; then
    echo "   Obs: se esta branch alterou package.json/yarn.lock/composer.json,"
    echo "   rode 'yarn install' (ou 'composer install') DENTRO do worktree antes de lint/test."
  fi
fi

echo ">> Pronto."
echo "    Repo:   $REPO"
echo "    Task:   $TASK"
echo "    Branch: $BRANCH"
echo "    Base:   origin/$BASE"
echo "WORKTREE_PATH=$WT_PATH"
