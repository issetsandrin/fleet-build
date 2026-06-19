import { useEffect, useState } from 'react'
import type { AgentRun, AuthStatus } from '@shared/types'
import { AgentDetail } from './components/AgentDetail'
import { DiffModal } from './components/DiffModal'
import { NewRunDialog } from './components/NewRunDialog'
import { SettingsDialog } from './components/SettingsDialog'
import { Sidebar } from './components/Sidebar'
import { TopBar } from './components/TopBar'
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
  const [diffTarget, setDiffTarget] = useState<{ run: AgentRun; path?: string } | null>(null)
  const [showSettings, setShowSettings] = useState(false)
  const [firstRun, setFirstRun] = useState(false)
  const [auth, setAuth] = useState<AuthStatus | null>(null)
  const [toast, setToast] = useState<string | null>(null)
  // rascunho de mensagem por agent (não enviado) — isolado por tarefa
  const [drafts, setDrafts] = useState<Record<string, string>>({})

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

  const selected = agents.find((a) => a.id === selectedId) ?? null
  const canLaunch = auth ? auth.ok : true

  return (
    <div className="flex h-screen flex-col overflow-hidden bg-white text-slate-900 dark:bg-[#1b1b1d] dark:text-slate-100">
      <TopBar theme={theme} onToggleTheme={toggle} onOpenSettings={() => setShowSettings(true)} />
      <div className="flex min-h-0 flex-1 overflow-hidden">
        <Sidebar
          agents={agents}
          selectedId={selectedId}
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
            <p className="text-lg text-slate-500 dark:text-slate-400">Nenhum agent ainda</p>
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
