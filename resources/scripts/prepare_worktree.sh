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

REPO="" TASK="" SLUG="" TYPE="hotfix" BASE="release" SOURCE_BRANCH="" LINK_DEPS=1
# Pastas de dependencias pesadas (gitignored) que serao linkadas do repo principal.
DEP_DIRS=(node_modules vendor)

while [[ $# -gt 0 ]]; do
  case "$1" in
    --repo) REPO="$2"; shift 2;;
    --task) TASK="$2"; shift 2;;
    --slug) SLUG="$2"; shift 2;;
    --type) TYPE="$2"; shift 2;;
    --base) BASE="$2"; shift 2;;
    # Continua o trabalho de uma branch local existente em vez de criar uma nova.
    --source-branch) SOURCE_BRANCH="$2"; shift 2;;
    --no-link-deps) LINK_DEPS=0; shift;;
    *) echo "Argumento desconhecido: $1" >&2; exit 2;;
  esac
done

if [[ -z "$REPO" ]] || { [[ -z "$TASK" ]] && [[ -z "$SOURCE_BRANCH" ]]; }; then
  echo "Uso: --repo <repo> (--task <DEV-XXX> [--slug s] [--type t] [--base b] | --source-branch <branch>)" >&2
  exit 2
fi

REPO_DIR="$PROJECTS_DIR/$REPO"
[[ -d "$REPO_DIR/.git" ]] || { echo "ERRO: $REPO_DIR nao e um repositorio git." >&2; exit 1; }

mkdir -p "$WORKTREES_DIR"

# --- Modo "iniciar de uma branch": worktree sobre uma branch local existente ---
if [[ -n "$SOURCE_BRANCH" ]]; then
  BRANCH="$SOURCE_BRANCH"
  # Onde a branch ja esta checada? (porcelain: blocos "worktree <path>" / "branch <ref>")
  EXISTING_WT="$(git -C "$REPO_DIR" worktree list --porcelain | awk -v b="refs/heads/$BRANCH" '
    /^worktree /{wt=substr($0,10)}
    /^branch /{if ($2==b) print wt}
  ')"
  if [[ -n "$EXISTING_WT" ]]; then
    if [[ "$EXISTING_WT" == "$REPO_DIR" ]]; then
      echo "ERRO: a branch '$BRANCH' esta em uso no repositorio principal ($REPO_DIR)." >&2
      echo "      Faca checkout de outra branch la, ou escolha outra branch." >&2
      exit 1
    fi
    echo ">> Reutilizando worktree existente da branch $BRANCH: $EXISTING_WT"
    echo "WORKTREE_PATH=$EXISTING_WT"
    exit 0
  fi
  # Sanitiza o nome da branch (sem barras) para compor o diretorio do worktree.
  SAFE="$(echo "$BRANCH" | tr '/' '-' | sed 's/[^a-zA-Z0-9._-]//g')"
  WT_PATH="$WORKTREES_DIR/${REPO}__${SAFE}"
  if [[ -d "$WT_PATH" ]]; then
    echo ">> Worktree ja existe: $WT_PATH"
    echo "WORKTREE_PATH=$WT_PATH"
    exit 0
  fi
  echo ">> Atualizando origin em $REPO ..."
  git -C "$REPO_DIR" fetch origin --tags --quiet || true
  echo ">> Criando worktree sobre a branch existente $BRANCH."
  git -C "$REPO_DIR" worktree add "$WT_PATH" "$BRANCH"
else
# --- Modo "nova tarefa": cria branch nova a partir de origin/<base> ---
# Normaliza o slug: minusculo, kebab-case, sem caracteres estranhos.
SLUG="$(echo "$SLUG" | tr '[:upper:]' '[:lower:]' | tr ' _' '--' | sed 's/[^a-z0-9-]//g; s/--*/-/g; s/^-//; s/-$//')"
BRANCH="$TYPE/${TASK}${SLUG:+-$SLUG}"
WT_PATH="$WORKTREES_DIR/${REPO}__${TASK}"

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
fi  # fim do modo (nova tarefa / iniciar de uma branch)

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
if [[ -n "$SOURCE_BRANCH" ]]; then
  echo "    Branch: $BRANCH (continuando trabalho existente)"
else
  echo "    Task:   $TASK"
  echo "    Branch: $BRANCH"
  echo "    Base:   origin/$BASE"
fi
echo "WORKTREE_PATH=$WT_PATH"
