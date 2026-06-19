import { useEffect, useState } from 'react'
import type { AgentRun } from '@shared/types'
import { AgentListItem } from './AgentListItem'
import { Collapse } from './Collapse'
import { Icon, type IconName } from './Icon'

type Filter = 'active' | 'checkpoint' | 'done' | 'history'

interface Props {
  agents: AgentRun[]
  selectedId: string | null
  onSelect: (id: string) => void
  onNew: () => void
  onDelete: (id: string) => void
  onAddSubAgent: (run: AgentRun) => void
  filter: Filter
  setFilter: (f: Filter) => void
  canLaunch: boolean
}

export function Sidebar({
  agents,
  selectedId,
  onSelect,
  onNew,
  onDelete,
  onAddSubAgent,
  filter,
  setFilter,
  canLaunch
}: Props): JSX.Element {
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({})
  const [menu, setMenu] = useState<{ x: number; y: number; run: AgentRun } | null>(null)

  useEffect(() => {
    if (!menu) return
    const close = (): void => setMenu(null)
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') setMenu(null)
    }
    window.addEventListener('click', close)
    window.addEventListener('scroll', close, true)
    window.addEventListener('resize', close)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('click', close)
      window.removeEventListener('scroll', close, true)
      window.removeEventListener('resize', close)
      window.removeEventListener('keydown', onKey)
    }
  }, [menu])
  // ticker p/ atualizar o tempo de execução ao vivo (1s) quando há agent rodando
  const [, setTick] = useState(0)
  const hasActive = agents.some((a) => a.status === 'running' || a.status === 'starting')
  useEffect(() => {
    if (!hasActive) return
    const t = setInterval(() => setTick((n) => n + 1), 1000)
    return () => clearInterval(t)
  }, [hasActive])
  const counts = {
    // arquivadas não entram nas contagens das listas ativas
    active: agents.filter((a) => !a.archived && (a.status === 'running' || a.status === 'starting'))
      .length,
    checkpoint: agents.filter(
      (a) => !a.archived && (a.status === 'checkpoint' || a.status === 'paused' || a.status === 'error')
    ).length,
    done: agents.filter((a) => !a.archived && a.status === 'completed').length,
    history: agents.filter((a) => a.archived && !a.external).length
  }

  const matchesFilter = (a: AgentRun): boolean => {
    if (a.external) return false
    if (filter === 'history') return !!a.archived
    if (a.archived) return false // arquivadas só aparecem no Histórico
    if (filter === 'active') return a.status === 'running' || a.status === 'starting'
    if (filter === 'checkpoint')
      return a.status === 'checkpoint' || a.status === 'paused' || a.status === 'error'
    if (filter === 'done') return a.status === 'completed'
    return false
  }

  // Agrupa sub-agents abaixo do principal: lista os "pais" que passam no filtro,
  // e logo abaixo de cada um seus sub-agents (independente do status deles).
  const ids = new Set(agents.map((a) => a.id))
  const isTop = (a: AgentRun): boolean => !a.parentId || !ids.has(a.parentId)
  const childrenOf = (pid: string): AgentRun[] =>
    agents.filter((a) => a.parentId === pid && (filter === 'history' ? a.archived : !a.archived))

  const rows: { run: AgentRun; isChild: boolean }[] = []
  for (const top of agents.filter((a) => isTop(a) && matchesFilter(a))) {
    rows.push({ run: top, isChild: false })
    for (const child of childrenOf(top.id)) rows.push({ run: child, isChild: true })
  }

  // Agrupa as linhas por repositório (workspace), preservando a ordem.
  const groups: { repo: string; rows: typeof rows }[] = []
  for (const row of rows) {
    const repo = row.run.repo || '—'
    let g = groups.find((x) => x.repo === repo)
    if (!g) {
      g = { repo, rows: [] }
      groups.push(g)
    }
    g.rows.push(row)
  }

  // Histórico fica separado (rodapé), não no segmented control de status.
  const filters: { key: Filter; label: string; icon: IconName; count: number }[] = [
    { key: 'active', label: 'Rodando', icon: 'play', count: counts.active },
    { key: 'checkpoint', label: 'Revisar', icon: 'review', count: counts.checkpoint },
    { key: 'done', label: 'Concluídos', icon: 'check', count: counts.done }
  ]

  return (
    <aside className="flex w-56 shrink-0 flex-col border-r border-slate-200 bg-slate-50 sm:w-64 lg:w-72 xl:w-80 2xl:w-96 dark:border-white/5 dark:bg-[#161617]">
      {/* cabeçalho: Workspaces + Nova tarefa */}
      <div className="flex items-center justify-between px-3 pb-1.5 pt-3">
        <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-400 dark:text-slate-500">
          Workspaces
        </span>
        <button
          onClick={onNew}
          disabled={!canLaunch}
          title="Nova tarefa"
          className="flex h-6 w-6 items-center justify-center rounded-md text-slate-500 transition hover:bg-slate-200/70 hover:text-slate-700 disabled:opacity-40 dark:text-slate-400 dark:hover:bg-white/10 dark:hover:text-slate-200"
        >
          <Icon name="plus" size={16} />
        </button>
      </div>

      {/* filtros — segmented control (label recolhe em telas estreitas) */}
      <div className="mx-3 mb-2 mt-1 flex gap-0.5 rounded-lg bg-slate-200/70 p-0.5 dark:bg-white/5">
        {filters.map((f) => (
          <button
            key={f.key}
            onClick={() => setFilter(f.key)}
            title={f.label}
            className={`flex flex-1 items-center justify-center gap-1.5 rounded-md px-1.5 py-1.5 text-xs font-medium transition ${
              filter === f.key
                ? 'bg-white text-slate-900 shadow-sm dark:bg-white/10 dark:text-slate-100'
                : 'text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-200'
            }`}
          >
            <Icon name={f.icon} size={14} className="shrink-0" />
            <span className="hidden truncate xl:inline">{f.label}</span>
            {f.count > 0 && <span className="tabular-nums opacity-70">{f.count}</span>}
          </button>
        ))}
      </div>

      {/* lista agrupada por repositório */}
      <div className="flex-1 overflow-y-auto px-2 pb-3">
        {groups.length === 0 ? (
          <div className="flex flex-col items-center gap-2 px-3 py-10 text-center text-xs text-slate-400 dark:text-slate-600">
            <Icon name={filter === 'history' ? 'history' : 'circle'} size={22} className="opacity-50" />
            {filter === 'history' ? 'Nenhuma tarefa no histórico.' : 'Nenhum agent aqui.'}
          </div>
        ) : (
          groups.map((g) => {
            const isOpen = !collapsed[g.repo]
            return (
              <div key={g.repo} className="mb-1.5">
                <button
                  onClick={() => setCollapsed((c) => ({ ...c, [g.repo]: isOpen }))}
                  className="flex w-full items-center gap-1.5 rounded-md px-2 py-1.5 text-left text-xs font-medium text-slate-500 hover:bg-slate-200/50 dark:text-slate-400 dark:hover:bg-white/5"
                >
                  <Icon
                    name="chevron-right"
                    size={12}
                    className={`transition-transform duration-300 ${isOpen ? 'rotate-90' : ''}`}
                  />
                  <span className="font-mono text-slate-700 dark:text-slate-200">{g.repo}</span>
                  <span className="ml-auto rounded-full bg-slate-200/80 px-1.5 text-[10px] tabular-nums text-slate-500 dark:bg-white/10 dark:text-slate-400">
                    {g.rows.filter((r) => !r.isChild).length}
                  </span>
                </button>
                <Collapse open={isOpen}>
                  <div className="mt-0.5 space-y-0.5">
                    {g.rows.map(({ run, isChild }) => (
                      <AgentListItem
                        key={run.id}
                        run={run}
                        isChild={isChild}
                        selected={run.id === selectedId}
                        onClick={() => onSelect(run.id)}
                        onContextMenu={(e, r) =>
                          setMenu({
                            x: Math.min(e.clientX, window.innerWidth - 220),
                            y: e.clientY,
                            run: r
                          })
                        }
                      />
                    ))}
                  </div>
                </Collapse>
              </div>
            )
          })
        )}
      </div>

      {/* rodapé: acesso ao Histórico (separado dos filtros de status) */}
      <div className="shrink-0 border-t border-slate-200 px-2 py-2 dark:border-white/5">
        <button
          onClick={() => setFilter(filter === 'history' ? 'active' : 'history')}
          title="Tarefas arquivadas"
          className={`flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-xs font-medium transition ${
            filter === 'history'
              ? 'bg-emerald-500/10 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300'
              : 'text-slate-500 hover:bg-slate-200/60 hover:text-slate-700 dark:text-slate-400 dark:hover:bg-white/5 dark:hover:text-slate-200'
          }`}
        >
          <Icon name="history" size={15} className="shrink-0" />
          <span>Histórico</span>
          {counts.history > 0 && (
            <span className="ml-auto rounded-full bg-slate-200/80 px-1.5 text-[10px] tabular-nums text-slate-500 dark:bg-white/10 dark:text-slate-400">
              {counts.history}
            </span>
          )}
        </button>
      </div>

      {menu && (
        <div
          className="fixed z-50 min-w-[210px] overflow-hidden rounded-lg border border-slate-200 bg-white py-1 shadow-2xl dark:border-slate-700 dark:bg-slate-800"
          style={{ left: menu.x, top: menu.y }}
          onClick={(e) => e.stopPropagation()}
        >
          {menu.run.archived ? (
            <>
              <MenuItem
                icon="history"
                label="Restaurar"
                onClick={() => {
                  void window.fleet.restoreAgent(menu.run.id)
                  onSelect(menu.run.id)
                  setMenu(null)
                }}
              />
              <MenuItem
                icon="trash"
                danger
                label="Excluir definitivamente"
                onClick={() => {
                  onDelete(menu.run.id)
                  setMenu(null)
                }}
              />
            </>
          ) : (
            <>
              {(menu.run.status === 'running' || menu.run.status === 'starting') && (
                <MenuItem
                  icon="stop"
                  label="Encerrar agent"
                  onClick={() => {
                    void window.fleet.stop(menu.run.id)
                    setMenu(null)
                  }}
                />
              )}
              {menu.run.status !== 'completed' && !menu.run.external && (
                <MenuItem
                  icon="check"
                  label="Concluir tarefa"
                  onClick={() => {
                    void window.fleet.complete(menu.run.id)
                    setMenu(null)
                  }}
                />
              )}
              {menu.run.status === 'completed' && (
                <MenuItem
                  icon="play"
                  label="Resumir"
                  onClick={() => {
                    void window.fleet.resumeAgent(menu.run.id)
                    onSelect(menu.run.id)
                    setMenu(null)
                  }}
                />
              )}
              {!menu.run.parentId && !menu.run.external && (
                <MenuItem
                  icon="plus"
                  label="Criar sub-agent vinculado"
                  onClick={() => {
                    onAddSubAgent(menu.run)
                    setMenu(null)
                  }}
                />
              )}
              {!menu.run.external && (
                <MenuItem
                  icon="archive"
                  label="Arquivar (mover p/ histórico)"
                  onClick={() => {
                    void window.fleet.archiveAgent(menu.run.id)
                    setMenu(null)
                  }}
                />
              )}
            </>
          )}
        </div>
      )}
    </aside>
  )
}

function MenuItem({
  icon,
  label,
  onClick,
  danger
}: {
  icon: IconName
  label: string
  onClick: () => void
  danger?: boolean
}): JSX.Element {
  return (
    <button
      onClick={onClick}
      className={`flex w-full items-center gap-2 px-3 py-2 text-left text-xs ${
        danger
          ? 'text-red-600 hover:bg-red-500/10 dark:text-red-400'
          : 'text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-700'
      }`}
    >
      <Icon name={icon} size={14} />
      {label}
    </button>
  )
}
