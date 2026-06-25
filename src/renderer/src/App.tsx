import { useEffect, useRef, useState } from 'react'
import type { AgentRun, AgentStatus, AuthStatus, CommitInfo } from '@shared/types'
import { AgentDetail } from './components/AgentDetail'
import { DiffModal } from './components/DiffModal'
import { NewRunDialog } from './components/NewRunDialog'
import { SettingsDialog } from './components/SettingsDialog'
import { Sidebar } from './components/Sidebar'
import { TopBar } from './components/TopBar'
import { useAgentDetail } from './hooks/useAgentDetail'
import { useAgents } from './hooks/useAgents'
import { useTheme } from './hooks/useTheme'

type Filter = 'active' | 'checkpoint' | 'done' | 'history'

export default function App(): JSX.Element {
  const agents = useAgents()
  const { theme, toggle } = useTheme()
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [filter, setFilter] = useState<Filter>('active')
  const [showNew, setShowNew] = useState(false)
  const [newRunParent, setNewRunParent] = useState<AgentRun | null>(null)
  const [newRunPrefill, setNewRunPrefill] = useState<{ repo?: string; context?: string } | undefined>(
    undefined
  )
  const [diffTarget, setDiffTarget] = useState<{
    run: AgentRun
    path?: string
    commit?: CommitInfo
  } | null>(null)
  const [showSettings, setShowSettings] = useState(false)
  const [firstRun, setFirstRun] = useState(false)
  const [auth, setAuth] = useState<AuthStatus | null>(null)
  const [toast, setToast] = useState<string | null>(null)
  // rascunho de mensagem por agent (não enviado) — isolado por tarefa
  const [drafts, setDrafts] = useState<Record<string, string>>({})
  // badge de "novidade" por card: marcado quando o status pula p/ revisão
  // (checkpoint) ou concluído enquanto o card não está aberto; some ao abri-lo.
  const [updates, setUpdates] = useState<Record<string, 'checkpoint' | 'completed'>>({})
  const prevStatusRef = useRef<Map<string, AgentStatus>>(new Map())

  useEffect(() => {
    const prev = prevStatusRef.current
    const fresh: Record<string, 'checkpoint' | 'completed'> = {}
    const live = new Set<string>()
    for (const a of agents) {
      live.add(a.id)
      const before = prev.get(a.id)
      prev.set(a.id, a.status)
      // ignora a 1ª observação, status inalterado e o card já aberto (o usuário vê ao vivo)
      if (!before || before === a.status || a.id === selectedId) continue
      if (a.status === 'checkpoint') fresh[a.id] = 'checkpoint'
      else if (a.status === 'completed') fresh[a.id] = 'completed'
    }
    // libera ids de runs que sumiram (evita vazar referências)
    for (const id of [...prev.keys()]) if (!live.has(id)) prev.delete(id)
    if (Object.keys(fresh).length) setUpdates((u) => ({ ...u, ...fresh }))
  }, [agents, selectedId])

  // abrir o card limpa seu badge de novidade
  useEffect(() => {
    if (!selectedId) return
    setUpdates((u) => {
      if (!u[selectedId]) return u
      const next = { ...u }
      delete next[selectedId]
      return next
    })
  }, [selectedId])

  useEffect(() => {
    window.fleet.authStatus().then(setAuth)
    // primeiro uso → abre Configurações para apontar a pasta de projetos
    window.fleet.isFirstRun().then((first) => {
      if (first) {
        setFirstRun(true)
        setShowSettings(true)
      }
    })
  }, [])

  // mantém uma seleção válida
  useEffect(() => {
    if (agents.length === 0) {
      if (selectedId !== null) setSelectedId(null)
      return
    }
    if (!selectedId || !agents.some((a) => a.id === selectedId)) {
      setSelectedId(agents[0].id)
    }
  }, [agents, selectedId])

  useEffect(() => {
    if (!toast) return
    const t = setTimeout(() => setToast(null), 5000)
    return () => clearTimeout(t)
  }, [toast])

  // resumo leve (lista) + detalhe completo do selecionado (canal dedicado)
  const detail = useAgentDetail(selectedId)
  const summary = agents.find((a) => a.id === selectedId) ?? null
  const selected = detail && detail.id === selectedId ? detail : summary
  const canLaunch = auth ? auth.ok : true

  return (
    <div className="flex h-screen flex-col overflow-hidden bg-white text-slate-900 dark:bg-[#1b1b1d] dark:text-slate-100">
      <TopBar theme={theme} onToggleTheme={toggle} onOpenSettings={() => setShowSettings(true)} />
      <div className="flex min-h-0 flex-1 overflow-hidden">
        <Sidebar
          agents={agents}
          selectedId={selectedId}
          updates={updates}
          onSelect={setSelectedId}
          onNew={() => {
            setNewRunParent(null)
            setNewRunPrefill(undefined)
            setShowNew(true)
          }}
          onDelete={(id) =>
            window.fleet.deleteAgent(id).catch((e) => setToast((e as Error).message || String(e)))
          }
          onAddSubAgent={(parent) => {
            setNewRunParent(parent)
            setNewRunPrefill(undefined)
            setShowNew(true)
          }}
          filter={filter}
          setFilter={setFilter}
          canLaunch={canLaunch}
        />

        <main className="flex min-w-0 flex-1 flex-col">
        {auth && !auth.ok && (
          <div className="border-b border-amber-500/30 bg-amber-500/10 px-5 py-2.5 text-sm text-amber-700 dark:text-amber-200">
            <strong>Autenticação necessária.</strong> {auth.hint}
          </div>
        )}

        {selected ? (
          <AgentDetail
            run={selected}
            onDiff={(run, path) => setDiffTarget({ run, path })}
            onOpenCommit={(run, commit) => setDiffTarget({ run, commit })}
            onError={setToast}
            draft={drafts[selected.id] ?? ''}
            onDraftChange={(value) => setDrafts((d) => ({ ...d, [selected.id]: value }))}
            onAddSubAgent={(parent, prefill) => {
              setNewRunParent(parent)
              setNewRunPrefill(prefill)
              setShowNew(true)
            }}
          />
        ) : (
          <div className="flex flex-1 flex-col items-center justify-center text-center text-slate-400 dark:text-slate-600">
            <div className="mb-3 text-5xl">◎</div>
            <p className="text-lg text-slate-500 dark:text-slate-400">Nenhuma tarefa ainda</p>
            <p className="mt-1 text-sm">
              Clique em <span className="font-medium text-emerald-600 dark:text-emerald-400">+ Nova tarefa</span>{' '}
              para iniciar uma demanda.
            </p>
            </div>
          )}
        </main>
      </div>

      {showNew && (
        <NewRunDialog
          parent={newRunParent}
          prefill={newRunPrefill}
          onClose={() => {
            setShowNew(false)
            setNewRunParent(null)
            setNewRunPrefill(undefined)
          }}
          onError={setToast}
        />
      )}
      {diffTarget && (
        <DiffModal
          run={diffTarget.run}
          initialPath={diffTarget.path}
          commit={diffTarget.commit}
          onClose={() => setDiffTarget(null)}
        />
      )}
      {showSettings && (
        <SettingsDialog
          firstRun={firstRun}
          onClose={() => {
            setShowSettings(false)
            setFirstRun(false)
          }}
          onError={setToast}
        />
      )}

      {toast && (
        <div className="fixed bottom-6 left-1/2 z-50 -translate-x-1/2 rounded-lg border border-red-500/40 bg-red-50 px-4 py-2 text-sm text-red-700 shadow-xl dark:bg-red-950/90 dark:text-red-200">
          {toast}
        </div>
      )}
    </div>
  )
}
