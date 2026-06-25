import { memo, useEffect, useState } from 'react'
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

function AgentListItemBase({
  run,
  selected,
  update,
  onClick,
  onContextMenu,
  isChild,
  flush,
  showBranch,
  parentTitle
}: {
  run: AgentRun
  selected: boolean
  update?: 'checkpoint' | 'completed'
  onClick: () => void
  onContextMenu?: (e: React.MouseEvent, run: AgentRun) => void
  isChild?: boolean
  // `flush`: o container externo já desenha a indentação/linha-guia (modo Branchs),
  // então o card não aplica o próprio border/margem de filho nem o marcador ↳.
  flush?: boolean
  // `showBranch`: exibe o nome da branch numa linha própria (modo Branchs).
  showBranch?: boolean
  // `parentTitle`: nome da demanda-pai — exibido como "↳ parte de: …" quando o card
  // aparece longe do pai (modo Workspaces), deixando o vínculo explícito.
  parentTitle?: string
}): JSX.Element {
  const commits = run.git?.commitsAhead ?? 0
  const total = run.todos.length
  const done = run.todos.filter((t) => t.status === 'completed').length
  const branch = run.branch || run.git?.branch

  // tempo de execução total: ao vivo se rodando, senão até a última atividade
  const isActive = run.status === 'running' || run.status === 'starting'
  // Cronômetro ao vivo isolado AQUI: antes o Sidebar inteiro re-renderizava 1x/s só
  // para mover este relógio. Agora cada card ativo se atualiza sozinho.
  const [, setClock] = useState(0)
  useEffect(() => {
    if (!isActive) return
    const t = setInterval(() => setClock((n) => n + 1), 1000)
    return () => clearInterval(t)
  }, [isActive])
  const lastTs = run.activity.length ? run.activity[run.activity.length - 1].ts : run.updatedAt
  const duration = fmtDuration((isActive ? Date.now() : Math.max(lastTs, run.startedAt)) - run.startedAt)

  const stop = (e: React.MouseEvent): void => e.stopPropagation()

  return (
    <div
      onClick={onClick}
      onContextMenu={(e) => {
        e.preventDefault()
        onContextMenu?.(e, run)
      }}
      className={`group animate-line-in relative cursor-pointer rounded-lg border border-slate-200/80 px-3 py-2.5 transition dark:border-white/[0.07] ${
        isChild && !flush ? 'ml-4 border-l-2 border-slate-300 pl-3.5 dark:border-white/15' : ''
      } ${
        selected
          ? 'border-emerald-500/25 bg-emerald-500/[0.06] hover:bg-emerald-500/10'
          : 'hover:bg-slate-200/60 dark:hover:bg-white/5'
      }`}
    >
      {isChild && !flush && (
        <span className="pointer-events-none absolute -left-0.5 top-3 text-[11px] text-slate-400 dark:text-slate-500">
          ↳
        </span>
      )}
      <div className="flex items-center gap-2">
        <StatusDot status={run.status} prUrl={run.prUrl} />
        <span className="min-w-0 flex-1 truncate text-sm font-medium text-slate-900 dark:text-slate-100">
          {run.title}
        </span>
        {update && (
          <span
            title={update === 'checkpoint' ? 'Pronto para revisão' : 'Tarefa concluída'}
            className={`flex shrink-0 items-center gap-1 rounded-full px-1.5 py-0.5 text-[10px] font-semibold ${
              update === 'checkpoint'
                ? 'bg-amber-500/15 text-amber-600 dark:text-amber-400'
                : 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
            }`}
          >
            <span
              className={`h-1.5 w-1.5 animate-pulse rounded-full ${
                update === 'checkpoint' ? 'bg-amber-500' : 'bg-emerald-500'
              }`}
            />
            {update === 'checkpoint' ? 'Revisar' : 'Concluído'}
          </span>
        )}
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
      {showBranch && branch && (
        <div
          className="mt-1 flex items-center gap-1 pl-4 text-[11px] text-slate-400 dark:text-slate-500"
          title={branch}
        >
          <Icon name="branch" size={10} className="shrink-0 opacity-70" />
          <span className="truncate font-mono">{branch}</span>
        </div>
      )}
      {parentTitle && (
        <div
          className="mt-1 flex items-center gap-1 pl-4 text-[11px] text-slate-400 dark:text-slate-500"
          title={parentTitle}
        >
          <span className="shrink-0">↳ parte de:</span>
          <span className="truncate font-medium text-slate-500 dark:text-slate-300">{parentTitle}</span>
        </div>
      )}
      {run.currentActivity && (
        <div className="mt-1 truncate pl-4 text-[11px] text-slate-400 dark:text-slate-500">
          {run.currentActivity}
        </div>
      )}

      {/* ação rápida no hover: arquivar (ativas) ou restaurar (no histórico) */}
      {!run.external && (
        <div className="absolute bottom-2 right-2">
          {run.archived ? (
            <button
              title="Restaurar do histórico"
              onClick={(e) => {
                stop(e)
                void window.fleet.restoreAgent(run.id)
              }}
              className="rounded p-1 text-slate-400 opacity-0 transition hover:bg-emerald-500/15 hover:text-emerald-500 group-hover:opacity-100"
            >
              <Icon name="history" size={13} />
            </button>
          ) : (
            <button
              title="Arquivar (mover p/ histórico)"
              onClick={(e) => {
                stop(e)
                void window.fleet.archiveAgent(run.id)
              }}
              className="rounded p-1 text-slate-400 opacity-0 transition hover:bg-slate-300/60 hover:text-slate-600 group-hover:opacity-100 dark:hover:bg-white/10 dark:hover:text-slate-200"
            >
              <Icon name="archive" size={13} />
            </button>
          )}
        </div>
      )}
    </div>
  )
}

/**
 * Memoizado: o Sidebar re-renderiza a cada broadcast (~8x/s durante o streaming),
 * mas só o card cujo `run` mudou precisa re-renderizar. O comparador ignora a
 * identidade dos callbacks (recriados inline no Sidebar) e SEMPRE re-renderiza
 * itens ativos, para o cronômetro ao vivo continuar correndo.
 */
export const AgentListItem = memo(AgentListItemBase, (a, b) => {
  if (b.run.status === 'running' || b.run.status === 'starting') return false
  return (
    a.run === b.run &&
    a.selected === b.selected &&
    a.isChild === b.isChild &&
    a.update === b.update
  )
})
