import type { TodoItem } from '@shared/types'
import { Icon, type IconName } from './Icon'

const META: Record<
  TodoItem['status'],
  { icon: IconName; color: string; label: string; spin?: boolean }
> = {
  completed: { icon: 'check-circle', color: 'text-emerald-500 dark:text-emerald-400', label: 'Concluída' },
  in_progress: { icon: 'loader', color: 'text-amber-500 dark:text-amber-400', label: 'Em andamento', spin: true },
  pending: { icon: 'circle', color: 'text-slate-400 dark:text-slate-600', label: 'A fazer' }
}

export function TodoList({
  todos,
  hideSummary = false
}: {
  todos: TodoItem[]
  hideSummary?: boolean
}): JSX.Element | null {
  if (!todos.length) return null
  const done = todos.filter((t) => t.status === 'completed').length
  const total = todos.length
  const pct = Math.round((done / total) * 100)
  const current = todos.find((t) => t.status === 'in_progress')

  return (
    <div>
      {/* resumo do progresso (omitido quando o cabeçalho da seção já o mostra) */}
      {!hideSummary && (
        <>
          <div className="mb-1.5 flex items-baseline justify-between">
            <span className="text-sm font-semibold text-slate-700 dark:text-slate-200">Plano</span>
            <span className="text-xs tabular-nums text-slate-500 dark:text-slate-400">
              {done} de {total} concluída{total === 1 ? '' : 's'}
            </span>
          </div>
          <div className="mb-1 flex items-center gap-2">
            <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-200 dark:bg-white/10">
              <div className="h-full rounded-full bg-emerald-500 transition-all" style={{ width: `${pct}%` }} />
            </div>
            <span className="text-[11px] tabular-nums text-slate-400 dark:text-slate-500">{pct}%</span>
          </div>
        </>
      )}

      {/* destaque do que está sendo feito agora */}
      {current && (
        <div className="my-3 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2">
          <div className="mb-0.5 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-amber-600 dark:text-amber-400">
            <Icon name="loader" size={12} className="animate-spin" /> Fazendo agora
          </div>
          <div className="text-sm font-medium text-slate-800 dark:text-slate-100">
            {current.activeForm || current.content}
          </div>
        </div>
      )}

      {/* lista completa de etapas */}
      <ul className="space-y-1">
        {todos.map((t, i) => {
          const m = META[t.status]
          const isCurrent = t.status === 'in_progress'
          return (
            <li
              key={i}
              className={`flex items-start gap-2.5 rounded-md px-2 py-1.5 ${
                isCurrent ? 'bg-amber-500/5' : ''
              }`}
            >
              <span className={`mt-0.5 shrink-0 ${m.color}`}>
                <Icon name={m.icon} size={16} className={m.spin ? 'animate-spin' : ''} />
              </span>
              <div className="min-w-0 flex-1">
                <div
                  className={`text-sm leading-snug ${
                    t.status === 'completed'
                      ? 'text-slate-400 dark:text-slate-500'
                      : isCurrent
                        ? 'font-medium text-slate-900 dark:text-slate-100'
                        : 'text-slate-700 dark:text-slate-300'
                  }`}
                >
                  {t.content}
                </div>
                <div className={`text-[11px] ${m.color}`}>{m.label}</div>
              </div>
              <span className="mt-0.5 shrink-0 text-[11px] tabular-nums text-slate-300 dark:text-slate-600">
                {i + 1}
              </span>
            </li>
          )
        })}
      </ul>
    </div>
  )
}
