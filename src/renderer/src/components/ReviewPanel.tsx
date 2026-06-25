import { useEffect, useState } from 'react'
import type { AgentRun, ChangedFile, CommitInfo } from '@shared/types'
import { CommitList } from './CommitList'
import { FileTree } from './FileTree'
import { Icon, type IconName } from './Icon'
import { TodoList } from './TodoList'

type Tab = 'changes' | 'commits' | 'tasks'

interface Props {
  run: AgentRun
  busy: boolean
  onOpenDiff: (path?: string) => void
  onOpenCommit: (commit: CommitInfo) => void
  onAction: (fn: () => Promise<unknown> | unknown) => void
}

/** Painel direito: PR/status no topo; Changes · Commits · Tarefas em abas. */
export function ReviewPanel({ run, busy, onOpenDiff, onOpenCommit, onAction }: Props): JSX.Element {
  const [files, setFiles] = useState<ChangedFile[]>([])
  const [commits, setCommits] = useState<CommitInfo[]>([])
  const canPR = run.status === 'checkpoint' || run.status === 'paused'

  // aba ativa (preferência global persistida)
  const [tab, setTab] = useState<Tab>(() => {
    try {
      const saved = localStorage.getItem('fleet:reviewTab')
      return saved === 'commits' || saved === 'tasks' ? saved : 'changes'
    } catch {
      return 'changes'
    }
  })
  const pickTab = (t: Tab): void => {
    setTab(t)
    try {
      localStorage.setItem('fleet:reviewTab', t)
    } catch {
      /* ignora */
    }
  }

  const doneTasks = run.todos.filter((t) => t.status === 'completed').length
  const totalTasks = run.todos.length
  const pctTasks = totalTasks ? Math.round((doneTasks / totalTasks) * 100) : 0

  // Re-busca SÓ quando as métricas de git realmente mudam (detectadas pelo tick),
  // não a cada patch/broadcast. Antes `run.updatedAt` nas deps disparava
  // getChangedFiles + getCommits ~16x/s durante o streaming (rajada de `git`).
  useEffect(() => {
    if (run.id && typeof window.fleet.getChangedFiles === 'function') {
      window.fleet
        .getChangedFiles(run.id)
        .then(setFiles)
        .catch(() => setFiles([]))
    }
  }, [run.id, run.git?.commitsAhead, run.git?.uncommitted])

  useEffect(() => {
    if (run.id && typeof window.fleet.getCommits === 'function') {
      window.fleet
        .getCommits(run.id)
        .then(setCommits)
        .catch(() => setCommits([]))
    }
  }, [run.id, run.git?.commitsAhead, run.git?.lastCommit?.hash])

  const totalAdds = files.reduce((s, f) => s + f.additions, 0)
  const totalDels = files.reduce((s, f) => s + f.deletions, 0)

  const tabs: { key: Tab; label: string; icon: IconName; count: number }[] = [
    { key: 'changes', label: 'Changes', icon: 'diff', count: files.length },
    { key: 'commits', label: 'Commits', icon: 'commit', count: commits.length },
    { key: 'tasks', label: 'Tasks', icon: 'review', count: totalTasks }
  ]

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

      {/* barra de abas */}
      <div className="flex shrink-0 items-center gap-1 border-b border-slate-200 px-2 pt-2 dark:border-white/5">
        {tabs.map((t) => {
          const active = tab === t.key
          return (
            <button
              key={t.key}
              onClick={() => pickTab(t.key)}
              className={`-mb-px flex items-center gap-1.5 border-b-2 px-2.5 py-1.5 text-sm font-medium transition ${
                active
                  ? 'border-emerald-500 text-slate-900 dark:text-slate-100'
                  : 'border-transparent text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-200'
              }`}
            >
              <Icon name={t.icon} size={14} className="shrink-0" />
              <span>{t.label}</span>
              {t.count > 0 && (
                <span
                  className={`rounded-full px-1.5 text-[11px] tabular-nums ${
                    active
                      ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                      : 'bg-slate-200/70 text-slate-500 dark:bg-white/10 dark:text-slate-400'
                  }`}
                >
                  {t.count}
                </span>
              )}
            </button>
          )
        })}
      </div>

      {/* conteúdo da aba ativa */}
      <div key={tab} className="animate-tab-in min-h-0 flex-1 overflow-y-auto py-2">
        {tab === 'changes' &&
          (files.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center gap-2 px-2 text-center text-xs text-slate-400 dark:text-slate-600">
              <Icon name="diff" size={22} className="opacity-50" />
              Nenhuma alteração ainda.
            </div>
          ) : (
            <>
              <div className="flex items-center justify-end px-3 pb-1 font-mono text-xs">
                <span className="text-emerald-500">+{totalAdds}</span>
                <span className="ml-1 text-red-400">−{totalDels}</span>
              </div>
              <FileTree files={files} onPick={(path) => onOpenDiff(path)} />
            </>
          ))}

        {tab === 'commits' && <CommitList commits={commits} onOpen={onOpenCommit} />}

        {tab === 'tasks' &&
          (totalTasks === 0 ? (
            <div className="flex h-full flex-col items-center justify-center gap-2 px-2 text-center text-xs text-slate-400 dark:text-slate-600">
              <Icon name="review" size={22} className="opacity-50" />
              Nenhuma tarefa.
            </div>
          ) : (
            <div className="px-3">
              <div className="mb-2 flex items-center justify-end text-xs tabular-nums text-slate-500 dark:text-slate-400">
                {doneTasks} de {totalTasks}
                <span className="mx-1 text-slate-300 dark:text-slate-600">·</span>
                {pctTasks}%
              </div>
              <TodoList todos={run.todos} hideSummary />
            </div>
          ))}
      </div>
    </div>
  )
}
