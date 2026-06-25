import { useEffect, useMemo, useState } from 'react'
import type { AgentRun } from '@shared/types'
import { AgentListItem } from './AgentListItem'
import { Collapse } from './Collapse'
import { Icon, type IconName } from './Icon'

type Filter = 'active' | 'checkpoint' | 'done' | 'history'

interface Props {
  agents: AgentRun[]
  selectedId: string | null
  updates: Record<string, 'checkpoint' | 'completed'>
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
  updates,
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
  // modo de visualização da lista: por repositório (workspaces) ou por demanda (pai → filhos)
  const [viewMode, setViewMode] = useState<'workspaces' | 'linked'>(() => {
    try {
      return localStorage.getItem('fleet:listview') === 'linked' ? 'linked' : 'workspaces'
    } catch {
      return 'workspaces'
    }
  })
  const setViewModePersist = (v: 'workspaces' | 'linked'): void => {
    setViewMode(v)
    try {
      localStorage.setItem('fleet:listview', v)
    } catch {
      /* ignora */
    }
  }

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
  // o cronômetro ao vivo agora vive em cada AgentListItem ativo (não re-renderiza o Sidebar)
  // Contagens + agrupamento memoizados: só recalculam quando a lista ou o filtro muda
  // (antes recompunham a cada broadcast ~6x/s, com find O(n²) por repo).
  const { counts, groups, lineages } = useMemo(() => {
    const counts = {
      // arquivadas não entram nas contagens das listas ativas
      active: agents.filter(
        (a) => !a.archived && (a.status === 'running' || a.status === 'starting')
      ).length,
      checkpoint: agents.filter(
        (a) =>
          !a.archived && (a.status === 'checkpoint' || a.status === 'paused' || a.status === 'error')
      ).length,
      done: agents.filter((a) => !a.archived && a.status === 'completed').length,
      history: agents.filter((a) => a.archived && !a.external).length
    }

    // escopo (external/arquivado) e status são separados: o modo Branchs filtra por
    // status na LINHAGEM (qualquer membro), não item a item.
    const inScope = (a: AgentRun): boolean =>
      !a.external && (filter === 'history' ? !!a.archived : !a.archived)
    const matchesStatus = (a: AgentRun): boolean => {
      if (filter === 'active') return a.status === 'running' || a.status === 'starting'
      if (filter === 'checkpoint')
        return a.status === 'checkpoint' || a.status === 'paused' || a.status === 'error'
      if (filter === 'done') return a.status === 'completed'
      return true // history: sem filtro de status (só o escopo arquivado)
    }
    const matchesFilter = (a: AgentRun): boolean => inScope(a) && matchesStatus(a)

    // Agrupa sub-agents abaixo do principal: lista os "pais" que passam no filtro,
    // e logo abaixo de cada um seus sub-agents (independente do status deles).
    const ids = new Set(agents.map((a) => a.id))
    const isTop = (a: AgentRun): boolean => !a.parentId || !ids.has(a.parentId)
    const childrenOf = (pid: string): AgentRun[] =>
      agents.filter((a) => a.parentId === pid && inScope(a))

    const rows: { run: AgentRun; isChild: boolean }[] = []
    for (const top of agents.filter((a) => isTop(a) && matchesFilter(a))) {
      rows.push({ run: top, isChild: false })
      for (const child of childrenOf(top.id)) rows.push({ run: child, isChild: true })
    }

    // Modo "Branchs": cada demanda é uma linhagem (pai + seus filhos). A linhagem
    // aparece se QUALQUER membro casar com o filtro de status; renderiza todos os
    // membros em escopo (a demanda inteira), não só os que casam.
    const lineages: { top: AgentRun; rows: { run: AgentRun; isChild: boolean }[] }[] = []
    for (const top of agents.filter(isTop)) {
      const members = [top, ...childrenOf(top.id)].filter(inScope)
      if (!members.length || !members.some(matchesStatus)) continue
      lineages.push({
        top,
        rows: members.map((run) => ({ run, isChild: !isTop(run) }))
      })
    }

    // Agrupa as linhas por repositório (workspace), preservando a ordem. Map evita
    // o find O(n²) por repo.
    const byRepo = new Map<string, { repo: string; rows: typeof rows }>()
    const groups: { repo: string; rows: typeof rows }[] = []
    for (const row of rows) {
      const repo = row.run.repo || '—'
      let g = byRepo.get(repo)
      if (!g) {
        g = { repo, rows: [] }
        byRepo.set(repo, g)
        groups.push(g)
      }
      g.rows.push(row)
    }

    return { counts, groups, lineages }
  }, [agents, filter])

  // Histórico fica separado (rodapé), não no segmented control de status.
  const filters: { key: Filter; label: string; icon: IconName; count: number }[] = [
    { key: 'active', label: 'Rodando', icon: 'play', count: counts.active },
    { key: 'checkpoint', label: 'Revisar', icon: 'review', count: counts.checkpoint },
    { key: 'done', label: 'Concluídos', icon: 'check', count: counts.done }
  ]

  // título da demanda-pai por id (para o rótulo "parte de" no modo Workspaces)
  const titleById = useMemo(() => new Map(agents.map((a) => [a.id, a.title])), [agents])

  const renderItem = (
    { run, isChild }: { run: AgentRun; isChild: boolean },
    opts?: { flush?: boolean; showBranch?: boolean; parentTitle?: string }
  ): JSX.Element => (
    <AgentListItem
      key={run.id}
      run={run}
      isChild={isChild}
      flush={opts?.flush}
      showBranch={opts?.showBranch}
      parentTitle={opts?.parentTitle}
      selected={run.id === selectedId}
      update={updates[run.id]}
      onClick={() => onSelect(run.id)}
      onContextMenu={(e, r) =>
        setMenu({ x: Math.min(e.clientX, window.innerWidth - 220), y: e.clientY, run: r })
      }
    />
  )

  return (
    <aside className="flex w-56 shrink-0 flex-col border-r border-slate-200 bg-slate-50 sm:w-64 lg:w-72 xl:w-80 2xl:w-96 dark:border-white/5 dark:bg-[#161617]">
      {/* cabeçalho: título do modo + toggle de visualização + Nova tarefa */}
      <div className="flex items-center justify-between gap-1 px-3 pb-1.5 pt-3">
        <span className="ml-1.5 flex min-w-0 items-center gap-2 text-[13px] font-semibold capitalize tracking-wide text-slate-400 dark:text-slate-500">
          <Icon name={viewMode === 'workspaces' ? 'folder' : 'branch'} size={15} className="shrink-0" />
          <span className="truncate">{viewMode === 'workspaces' ? 'Workspaces' : 'Branchs'}</span>
        </span>
        <div className="flex shrink-0 items-center gap-1">
          {/* alterna entre agrupar por repositório (workspaces) e por demanda (atreladas) */}
          <div className="flex rounded-lg bg-slate-200/70 p-0.5 dark:bg-white/5">
            <button
              onClick={() => setViewModePersist('workspaces')}
              title="Workspaces — agrupar por repositório"
              className={`flex h-7 w-7 items-center justify-center rounded-md transition ${
                viewMode === 'workspaces'
                  ? 'bg-white text-slate-900 shadow-sm dark:bg-white/10 dark:text-slate-100'
                  : 'text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-200'
              }`}
            >
              <Icon name="folder" size={15} />
            </button>
            <button
              onClick={() => setViewModePersist('linked')}
              title="Branchs — agrupar por demanda (pai → filhos)"
              className={`flex h-7 w-7 items-center justify-center rounded-md transition ${
                viewMode === 'linked'
                  ? 'bg-white text-slate-900 shadow-sm dark:bg-white/10 dark:text-slate-100'
                  : 'text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-200'
              }`}
            >
              <Icon name="branch" size={15} />
            </button>
          </div>
          <button
            onClick={onNew}
            disabled={!canLaunch}
            title="Nova tarefa"
            className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 transition hover:bg-slate-200/70 hover:text-slate-700 disabled:opacity-40 dark:text-slate-400 dark:hover:bg-white/10 dark:hover:text-slate-200"
          >
            <Icon name="plus" size={20} />
          </button>
        </div>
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

      {/* lista: por repositório (workspaces) ou por demanda (branchs) */}
      <div className="flex-1 overflow-y-auto px-2 pb-3">
        {(viewMode === 'workspaces' ? groups.length === 0 : lineages.length === 0) ? (
          <div className="flex flex-col items-center gap-2 px-3 py-10 text-center text-xs text-slate-400 dark:text-slate-600">
            <Icon name={filter === 'history' ? 'history' : 'circle'} size={22} className="opacity-50" />
            {filter === 'history' ? 'Nenhuma tarefa no histórico.' : 'Nenhuma tarefa aqui.'}
          </div>
        ) : viewMode === 'workspaces' ? (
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
                    className={`shrink-0 transition-transform duration-300 ${isOpen ? 'rotate-90' : ''}`}
                  />
                  <Icon name="folder" size={14} className="shrink-0 text-slate-400 dark:text-slate-500" />
                  <span className="font-mono text-slate-700 dark:text-slate-200">{g.repo}</span>
                  <span className="ml-auto rounded-full bg-slate-200/80 px-1.5 text-[10px] tabular-nums text-slate-500 dark:bg-white/10 dark:text-slate-400">
                    {g.rows.filter((r) => !r.isChild).length}
                  </span>
                </button>
                <Collapse open={isOpen}>
                  <div className="mt-1 space-y-1.5">
                    {g.rows.map((r) =>
                      renderItem(r, {
                        parentTitle: r.isChild ? titleById.get(r.run.parentId ?? '') : undefined
                      })
                    )}
                  </div>
                </Collapse>
              </div>
            )
          })
        ) : (
          // Branchs: árvore por demanda — o card do PAI é a raiz (com chevron de
          // recolher) e os filhos pendem dele por conectores ├─ / └─.
          lineages.map(({ top, rows }) => {
            const key = `branch:${top.id}`
            const isOpen = !collapsed[key]
            const parentRow = rows.find((r) => !r.isChild)
            const childRows = rows.filter((r) => r.isChild)
            const hasChildren = childRows.length > 0
            return (
              <div key={top.id} className="mb-2">
                {/* raiz da demanda: chevron + card do pai */}
                <div className="flex items-start gap-0.5">
                  <button
                    onClick={() => hasChildren && setCollapsed((c) => ({ ...c, [key]: isOpen }))}
                    title={hasChildren ? (isOpen ? 'Recolher sub-tarefas' : 'Expandir sub-tarefas') : undefined}
                    className={`mt-2 flex h-5 w-5 shrink-0 items-center justify-center rounded text-slate-400 transition ${
                      hasChildren
                        ? 'hover:bg-slate-200/60 hover:text-slate-600 dark:hover:bg-white/10 dark:hover:text-slate-200'
                        : 'opacity-0'
                    }`}
                  >
                    <Icon
                      name="chevron-right"
                      size={13}
                      className={`transition-transform duration-300 ${isOpen ? 'rotate-90' : ''}`}
                    />
                  </button>
                  <div className="min-w-0 flex-1">
                    {parentRow
                      ? renderItem(parentRow, { showBranch: true })
                      : (
                        <div className="px-2 py-1.5 text-xs font-medium text-slate-500 dark:text-slate-400">
                          {top.title}
                        </div>
                      )}
                  </div>
                </div>

                {/* filhos: pendem do pai por conectores ├─ / └─, claramente indentados */}
                {hasChildren && (
                  <Collapse open={isOpen}>
                    <div className="mt-1 pl-7">
                      {childRows.map((r, i) => {
                        const isLast = i === childRows.length - 1
                        return (
                          <div key={r.run.id} className={`relative flex ${isLast ? '' : 'pb-1.5'}`}>
                            {/* coluna do conector */}
                            <div className="relative w-6 shrink-0">
                              {/* vertical: cheia (├) ou só até o cotovelo no último (└) */}
                              <span
                                className="absolute left-0 top-0 w-px bg-slate-300 dark:bg-white/20"
                                style={{ height: isLast ? 20 : '100%' }}
                              />
                              {/* cotovelo horizontal ligando ao card */}
                              <span className="absolute left-0 h-px w-6 bg-slate-300 dark:bg-white/20" style={{ top: 20 }} />
                            </div>
                            <div className="min-w-0 flex-1">
                              {renderItem(r, { flush: true, showBranch: true })}
                            </div>
                          </div>
                        )
                      })}
                    </div>
                  </Collapse>
                )}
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
                  label="Parar tarefa"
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
                  label="Criar sub-tarefa vinculada"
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
