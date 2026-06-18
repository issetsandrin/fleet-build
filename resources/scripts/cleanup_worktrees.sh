#!/usr/bin/env bash
set -euo pipefail

# Remove worktrees de orquestracao concluidos.
# Uso:
#   cleanup_worktrees.sh --task DEV-1234 [--force]
#   cleanup_worktrees.sh --all          [--force]
#
# --force remove mesmo havendo mudancas nao commitadas no worktree.
# A branch em si NAO e apagada (so o worktree); apague-a apos o merge da PR.

PROJECTS_DIR="${PROJECTS_DIR:-$HOME/projects}"
WORKTREES_DIR="${WORKTREES_DIR:-$PROJECTS_DIR/.worktrees}"

TASK="" ALL=0 FORCE=0
while [[ $# -gt 0 ]]; do
  case "$1" in
    --task)  TASK="$2"; shift 2;;
    --all)   ALL=1; shift;;
    --force) FORCE=1; shift;;
    *) echo "Argumento desconhecido: $1" >&2; exit 2;;
  esac
done

remove_wt() {
  local wt="$1"
  [[ -e "$wt/.git" ]] || { echo "  (ignorado, nao e worktree: $wt)"; return; }
  local common repo fflag=""
  common="$(git -C "$wt" rev-parse --path-format=absolute --git-common-dir 2>/dev/null || true)"
  repo="$(dirname "$common")"
  [[ "$FORCE" -eq 1 ]] && fflag="--force"
  echo ">> Removendo worktree: $wt (repo: $(basename "$repo"))"
  if git -C "$repo" worktree remove $fflag "$wt"; then
    echo "   removido."
    git -C "$repo" worktree prune 2>/dev/null || true
  else
    echo "   FALHOU. Ha mudancas nao commitadas? Use --force para forcar." >&2
  fi
}

if [[ -n "$TASK" ]]; then
  shopt -s nullglob
  hits=("$WORKTREES_DIR"/*__"$TASK")
  [[ ${#hits[@]} -eq 0 ]] && { echo "Nenhum worktree para a task $TASK."; exit 0; }
  for wt in "${hits[@]}"; do remove_wt "$wt"; done
elif [[ "$ALL" -eq 1 ]]; then
  shopt -s nullglob
  for wt in "$WORKTREES_DIR"/*/; do remove_wt "${wt%/}"; done
else
  echo "Uso: cleanup_worktrees.sh (--task DEV-XXX | --all) [--force]" >&2
  exit 2
fi

echo ">> Concluido."
