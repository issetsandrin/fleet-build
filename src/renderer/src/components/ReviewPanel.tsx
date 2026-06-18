import { useEffect, useState } from 'react'
import type { AgentRun, ChangedFile } from '@shared/types'
import { FileTree } from './FileTree'
import { Icon } from './Icon'
import { TodoList } from './TodoList'

interface Props {
  run: AgentRun
  busy: boolean
  onOpenDiff: () => void
  onAction: (fn: () => Promise<unknown> | unknown) => void
}

/** Painel direito: PR/status no topo; Changes e Tarefas dividindo o espaço vertical. */
export function ReviewPanel({ run, busy, onOpenDiff, onAction }: Props): JSX.Element {
  const [files, setFiles] = useState<ChangedFile[]>([])
  const hasTasks = run.todos.length > 0 && run.status !== 'completed'
  const canPR = run.status === 'checkpoint' || run.status === 'paused'

  useEffect(() => {
    if (run.id && typeof window.fleet.getChangedFiles === 'function') {
      window.fleet
        .getChangedFiles(run.id)
        .then(setFiles)
        .catch(() => setFiles([]))
    }
  }, [run.id, run.git?.commitsAhead, run.git?.uncommitted, run.updatedAt])

  const totalAdds = files.reduce((s, f) => s + f.additions, 0)
  const totalDels = files.reduce((s, f) => s + f.deletions, 0)

  return (
    <div className="flex h-full min-h-0 flex-col">
      {/* topo: PR / status / ação */}
      <div className="flex items-center justify-between gap-2 border-b border-slate-200 px-3 py-2 dark:border-white/5">
        <div
          className={`flex min-w-0 items-center gap-1.5 rounded-md px-2 py-1 text-xs ${
            canPR || run.prUrl
              ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
              : 'text-slate-500 dark:text-slate-400'
          }`}
        >
          <Icon name="pr" size={13} className="shrink-0" />
          <span className="truncate">
            {run.prUrl ? 'Pull request aberto' : canPR ? 'Pronto para revisão' : 'Em progresso'}
          </span>
        </div>
        {run.prUrl ? (
          <button
            onClick={() => onAction(() => window.fleet.openExternal(run.prUrl!))}
            className="shrink-0 rounded-md bg-emerald-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-emerald-500"
          >
            Ver PR
          </button>
        ) : (
          canPR && (
            <button
              onClick={() => onAction(() => window.fleet.openPR(run.id))}
              disabled={busy}
              className="shrink-0 rounded-md bg-emerald-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-emerald-500 disabled:opacity-40"
            >
              Criar PR
            </button>
          )
        )}
      </div>

      {/* CHANGES — metade de cima */}
      <div className={`flex min-h-0 flex-col ${hasTasks ? 'flex-1' : 'flex-1'}`}>
        <div className="flex items-center justify-between px-3 py-2 text-sm font-medium text-slate-600 dark:text-slate-300">
          <span className="inline-flex items-center gap-1.5">
            <Icon name="diff" size={14} /> Changes
            {files.length > 0 && <span className="tabular-nums opacity-70">{files.length}</span>}
          </span>
          {files.length > 0 && (
            <span className="font-mono text-xs">
              <span className="text-emerald-500">+{totalAdds}</span>{' '}
              <span className="text-red-400">−{totalDels}</span>
            </span>
          )}
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto pb-2">
          {files.length === 0 ? (
            <p className="px-2 py-6 text-center text-xs text-slate-400 dark:text-slate-600">
              Nenhuma alteração ainda.
            </p>
          ) : (
            <FileTree files={files} onPick={() => onOpenDiff()} />
          )}
        </div>
      </div>

      {/* TAREFAS — metade de baixo (divide o espaço vertical) */}
      {hasTasks && (
        <div className="flex min-h-0 flex-1 flex-col border-t border-slate-200 dark:border-white/5">
          <div className="min-h-0 flex-1 overflow-y-auto p-3">
            <TodoList todos={run.todos} />
          </div>
        </div>
      )}
    </div>
  )
}
