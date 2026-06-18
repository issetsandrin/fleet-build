import { useEffect, useState } from 'react'
import type { AgentRun, ChangedFile } from '@shared/types'
import { FileTree } from './FileTree'
import { Icon } from './Icon'
import { TodoList } from './TodoList'

interface Props {
  run: AgentRun
  busy: boolean
  onOpenDiff: (path?: string) => void
  onAction: (fn: () => Promise<unknown> | unknown) => void
}

/** Painel direito: PR/status no topo; Changes e Tarefas dividindo o espaço vertical. */
export function ReviewPanel({ run, busy, onOpenDiff, onAction }: Props): JSX.Element {
  const [files, setFiles] = useState<ChangedFile[]>([])
  const hasTasks = run.todos.length > 0 && run.status !== 'completed'
  const canPR = run.status === 'checkpoint' || run.status === 'paused'
  // seção de Tarefas recolhível (preferência global persistida)
  const [tasksOpen, setTasksOpen] = useState<boolean>(() => {
    try {
      return localStorage.getItem('fleet:tasksCollapsed') !== '1'
    } catch {
      return true
    }
  })
  const toggleTasks = (): void => {
    setTasksOpen((prev) => {
      const next = !prev
      try {
        localStorage.setItem('fleet:tasksCollapsed', next ? '0' : '1')
      } catch {
        /* ignora */
      }
      return next
    })
  }
  const doneTasks = run.todos.filter((t) => t.status === 'completed').length
  const totalTasks = run.todos.length
  const pctTasks = totalTasks ? Math.round((doneTasks / totalTasks) * 100) : 0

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
            <FileTree files={files} onPick={(path) => onOpenDiff(path)} />
          )}
        </div>
      </div>

      {/* TAREFAS — metade de baixo; recolhível (divide o espaço vertical quando aberto) */}
      {hasTasks && (
        <div
          className={`flex min-h-0 flex-col border-t border-slate-200 dark:border-white/5 ${
            tasksOpen ? 'flex-1' : 'shrink-0'
          }`}
        >
          <button
            onClick={toggleTasks}
            title={tasksOpen ? 'Minimizar tarefas' : 'Expandir tarefas'}
            className="flex w-full flex-col gap-1.5 px-3 py-2 text-left hover:bg-slate-100/60 dark:hover:bg-white/5"
          >
            <div className="flex items-center gap-2 text-sm font-medium text-slate-600 dark:text-slate-300">
              <Icon
                name="chevron-right"
                size={14}
                className={`shrink-0 transition ${tasksOpen ? 'rotate-90' : ''}`}
              />
              <Icon name="review" size={14} className="shrink-0" />
              <span>Plano</span>
              <span className="ml-auto text-xs tabular-nums text-slate-500 dark:text-slate-400">
                {doneTasks} de {totalTasks}
              </span>
            </div>
            <div className="flex items-center gap-2 pl-[26px]">
              <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-200 dark:bg-white/10">
                <div
                  className="h-full rounded-full bg-emerald-500 transition-all"
                  style={{ width: `${pctTasks}%` }}
                />
              </div>
              <span className="text-[11px] tabular-nums text-slate-400 dark:text-slate-500">
                {pctTasks}%
              </span>
            </div>
          </button>
          {tasksOpen && (
            <div className="min-h-0 flex-1 overflow-y-auto px-3 pb-3">
              <TodoList todos={run.todos} hideSummary />
            </div>
          )}
        </div>
      )}
    </div>
  )
}
