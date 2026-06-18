import { useEffect, useState } from 'react'
import type { AgentRun } from '@shared/types'
import { Icon } from './Icon'
import { StatusDot } from './StatusBadge'

/** Formata uma duração em ms de forma compacta: 45s · 12m · 1h05. */
function fmtDuration(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000))
  if (s < 60) return `${s}s`
  const m = Math.floor(s / 60)
  if (m < 60) return `${m}m`
  const h = Math.floor(m / 60)
  return `${h}h${String(m % 60).padStart(2, '0')}`
}

export function AgentListItem({
  run,
  selected,
  onClick,
  onDelete,
  onContextMenu,
  isChild
}: {
  run: AgentRun
  selected: boolean
  onClick: () => void
  onDelete: (id: string) => void
  onContextMenu?: (e: React.MouseEvent, run: AgentRun) => void
  isChild?: boolean
}): JSX.Element {
  const commits = run.git?.commitsAhead ?? 0
  const total = run.todos.length
  const done = run.todos.filter((t) => t.status === 'completed').length
  const [confirm, setConfirm] = useState(false)

  // tempo de execução total: ao vivo se rodando, senão até a última atividade
  const isActive = run.status === 'running' || run.status === 'starting'
  const lastTs = run.activity.length ? run.activity[run.activity.length - 1].ts : run.updatedAt
  const duration = fmtDuration((isActive ? Date.now() : Math.max(lastTs, run.startedAt)) - run.startedAt)

  // some a confirmação se o item deixar de estar selecionado/rerenderizar muito
  useEffect(() => {
    if (!confirm) return
    const t = setTimeout(() => setConfirm(false), 4000)
    return () => clearTimeout(t)
  }, [confirm])

  const stop = (e: React.MouseEvent): void => e.stopPropagation()

  return (
    <div
      onClick={onClick}
      onContextMenu={(e) => {
        e.preventDefault()
        onContextMenu?.(e, run)
      }}
      className={`group relative cursor-pointer rounded-lg px-3 py-2.5 transition ${
        isChild ? 'ml-4 border-l-2 border-slate-200 pl-3 dark:border-white/10' : ''
      } ${
        selected
          ? 'bg-emerald-500/10 ring-1 ring-inset ring-emerald-500/30 hover:bg-emerald-500/15'
          : 'hover:bg-slate-200/60 dark:hover:bg-white/5'
      }`}
    >
      {isChild && (
        <span className="pointer-events-none absolute -left-0.5 top-3 text-[11px] text-slate-400 dark:text-slate-500">
          ↳
        </span>
      )}
      <div className="flex items-center gap-2">
        <StatusDot status={run.status} prUrl={run.prUrl} />
        <span className="min-w-0 flex-1 truncate text-sm font-medium text-slate-900 dark:text-slate-100">
          {run.title}
        </span>
        {commits > 0 && (
          <span className="shrink-0 rounded bg-slate-200 px-1.5 text-[11px] font-medium tabular-nums text-slate-600 dark:bg-slate-800 dark:text-slate-300">
            {commits} ⎇
          </span>
        )}
      </div>
      <div className="mt-1 flex items-center gap-1.5 pl-4 text-[11px] text-slate-500 dark:text-slate-400">
        <span className="rounded bg-slate-200/70 px-1 font-mono dark:bg-slate-800/70">
          {run.repo}
        </span>
        {total > 0 && (
          <span className="tabular-nums">
            {done}/{total} etapas
          </span>
        )}
        <span className="tabular-nums" title="tempo de execução total">
          ⏱ {duration}
        </span>
      </div>
      {run.currentActivity && (
        <div className="mt-1 truncate pl-4 text-[11px] text-slate-400 dark:text-slate-500">
          {run.currentActivity}
        </div>
      )}

      {/* excluir (aparece no hover; pede confirmação) */}
      <div className="absolute bottom-2 right-2">
        {confirm ? (
          <div className="flex items-center gap-1" onClick={stop}>
            <button
              title="Confirmar exclusão"
              onClick={(e) => {
                stop(e)
                onDelete(run.id)
              }}
              className="rounded bg-red-600 p-1 text-white hover:bg-red-500"
            >
              <Icon name="check" size={12} />
            </button>
            <button
              title="Cancelar"
              onClick={(e) => {
                stop(e)
                setConfirm(false)
              }}
              className="rounded bg-slate-300 p-1 text-slate-700 hover:bg-slate-400 dark:bg-slate-700 dark:text-slate-200"
            >
              <Icon name="x" size={12} />
            </button>
          </div>
        ) : (
          <button
            title="Excluir agent"
            onClick={(e) => {
              stop(e)
              setConfirm(true)
            }}
            className="rounded p-1 text-slate-400 opacity-0 transition hover:bg-red-500/15 hover:text-red-500 group-hover:opacity-100"
          >
            <Icon name="trash" size={13} />
          </button>
        )}
      </div>
    </div>
  )
}
