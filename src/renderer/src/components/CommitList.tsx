import type { CommitInfo } from '@shared/types'
import { Icon } from './Icon'

/**
 * Lista os commits que o agent produziu (mais recente no topo). Cada item é
 * clicável e abre o "contexto" daquele commit isolado (arquivos + diff) via
 * `onOpen` — tratado pelo DiffModal em modo commit.
 */
export function CommitList({
  commits,
  onOpen
}: {
  commits: CommitInfo[]
  onOpen: (commit: CommitInfo) => void
}): JSX.Element {
  if (commits.length === 0) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-2 px-2 text-center text-xs text-slate-400 dark:text-slate-600">
        <Icon name="commit" size={22} className="opacity-50" />
        Nenhum commit ainda.
      </div>
    )
  }
  return (
    <div className="px-1">
      {commits.map((c) => (
        <button
          key={c.hash}
          onClick={() => onOpen(c)}
          title={`Abrir o contexto de ${c.shortHash}`}
          className="flex w-full items-start gap-2 rounded-md px-2 py-1.5 text-left hover:bg-slate-200/50 dark:hover:bg-white/5"
        >
          <Icon name="commit" size={15} className="mt-0.5 shrink-0 text-slate-400" />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm text-slate-700 dark:text-slate-200">
              {c.subject}
            </span>
            <span className="mt-0.5 flex items-center gap-1.5 text-[11px] text-slate-400 dark:text-slate-500">
              <span className="font-mono">{c.shortHash}</span>
              <span className="text-slate-300 dark:text-slate-600">·</span>
              <span className="truncate">{c.author}</span>
              <span className="text-slate-300 dark:text-slate-600">·</span>
              <span className="shrink-0">{c.relative}</span>
            </span>
          </span>
          <span className="mt-0.5 shrink-0 font-mono text-xs">
            {c.additions > 0 && <span className="text-emerald-500">+{c.additions}</span>}{' '}
            {c.deletions > 0 && <span className="text-red-400">−{c.deletions}</span>}
          </span>
        </button>
      ))}
    </div>
  )
}
