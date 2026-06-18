import type { TodoItem } from '@shared/types'
import { Icon, type IconName } from './Icon'

const META: Record<
  TodoItem['status'],
  { icon: IconName; color: string; badge: string; label: string; spin?: boolean }
> = {
  completed: {
    icon: 'check-circle',
    color: 'text-emerald-500 dark:text-emerald-400',
    badge: 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400',
    label: 'Concluída'
  },
  in_progress: {
    icon: 'loader',
    color: 'text-amber-500 dark:text-amber-400',
    badge: 'bg-amber-500/10 text-amber-600 dark:text-amber-400',
    label: 'Em andamento',
    spin: true
  },
  pending: {
    icon: 'circle',
    color: 'text-slate-400 dark:text-slate-600',
    badge: 'bg-slate-500/10 text-slate-500 dark:text-slate-400',
    label: 'A fazer'
  }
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

      {/* lista completa de etapas — cada tarefa como um card */}
      <ul className="space-y-1.5">
        {todos.map((t, i) => {
          const m = META[t.status]
          const isCurrent = t.status === 'in_progress'
          return (
            <li
              key={i}
              className={`flex items-center gap-2.5 rounded-md px-2.5 py-1.5 ${
                isCurrent ? 'bg-amber-500/[0.06]' : 'bg-slate-500/[0.03] dark:bg-white/[0.02]'
              }`}
            >
              <span className="w-4 shrink-0 text-center text-[11px] tabular-nums text-slate-300 dark:text-slate-600">
                {i + 1}
              </span>
              <span
                title={t.content}
                className={`min-w-0 flex-1 truncate text-[13px] ${
                  t.status === 'completed'
                    ? 'text-slate-400 dark:text-slate-500'
                    : isCurrent
                      ? 'font-medium text-slate-800 dark:text-slate-100'
                      : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                {t.content}
              </span>
              <span className={`shrink-0 text-xs font-medium ${m.color}`}>{m.label}</span>
              <span className={`shrink-0 ${m.color}`}>
                <Icon name={m.icon} size={15} className={m.spin ? 'animate-spin' : ''} />
              </span>
            </li>
          )
        })}
      </ul>
    </div>
  )
}
