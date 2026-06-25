import type { AgentStatus } from '@shared/types'
import { Icon, type IconName } from './Icon'

interface Meta {
  label: string
  text: string
  dot: string
  icon: IconName
  spin?: boolean
}

/** Metadados visuais do status, considerando se já há PR aberto. */
export function statusMeta(status: AgentStatus, prUrl?: string): Meta {
  if (prUrl) {
    return {
      label: 'PR aberto',
      text: 'text-emerald-600 dark:text-emerald-400',
      dot: 'bg-emerald-500',
      icon: 'pr'
    }
  }
  switch (status) {
    case 'starting':
      return { label: 'iniciando', text: 'text-sky-600 dark:text-sky-300', dot: 'bg-sky-500', icon: 'loader', spin: true }
    case 'running':
      return { label: 'rodando', text: 'text-blue-600 dark:text-blue-300', dot: 'bg-blue-500', icon: 'loader', spin: true }
    case 'checkpoint':
      return { label: 'aguardando revisão', text: 'text-amber-600 dark:text-amber-300', dot: 'bg-amber-500', icon: 'review' }
    case 'paused':
      return { label: 'pausado', text: 'text-slate-600 dark:text-slate-300', dot: 'bg-slate-500', icon: 'stop' }
    case 'completed':
      return { label: 'concluído', text: 'text-emerald-600 dark:text-emerald-400', dot: 'bg-emerald-500', icon: 'check-circle' }
    case 'error':
      return { label: 'erro', text: 'text-red-600 dark:text-red-300', dot: 'bg-red-500', icon: 'x' }
    case 'external':
      return { label: 'externo', text: 'text-violet-600 dark:text-violet-300', dot: 'bg-violet-500', icon: 'circle' }
  }
}

export function StatusBadge({
  status,
  prUrl
}: {
  status: AgentStatus
  prUrl?: string
}): JSX.Element {
  const s = statusMeta(status, prUrl)
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full bg-slate-500/10 px-2.5 py-0.5 text-xs font-medium ${s.text}`}
    >
      <Icon name={s.icon} size={12} className={s.spin ? 'animate-spin' : ''} />
      {s.label}
    </span>
  )
}

/** Ícone de status para a lista lateral. */
export function StatusDot({ status, prUrl }: { status: AgentStatus; prUrl?: string }): JSX.Element {
  const s = statusMeta(status, prUrl)
  return <Icon name={s.icon} size={13} className={`shrink-0 ${s.text} ${s.spin ? 'animate-spin' : ''}`} />
}
