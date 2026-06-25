import { useEffect, useRef, useState } from 'react'
import type { AgentRun, CommitInfo, PermissionMode } from '@shared/types'
import { CommandMenu } from './CommandMenu'
import { Icon, type IconName } from './Icon'
import { QuestionCard } from './QuestionCard'
import { Report } from './Report'
import { ReviewPanel } from './ReviewPanel'
import { StatusBadge } from './StatusBadge'
import { Terminal } from './Terminal'

interface Props {
  run: AgentRun
  onDiff: (run: AgentRun, initialPath?: string) => void
  onOpenCommit: (run: AgentRun, commit: CommitInfo) => void
  onError: (msg: string) => void
  onAddSubAgent: (run: AgentRun, prefill?: { repo?: string; context?: string }) => void
  draft: string
  onDraftChange: (value: string) => void
}

// Ordem do ciclo Shift+Tab e rótulos de cada modo.
const MODE_ORDER: PermissionMode[] = ['bypassPermissions', 'plan', 'acceptEdits']
const MODE_META: Record<PermissionMode, { label: string; cls: string }> = {
  bypassPermissions: {
    label: 'Auto',
    cls: 'bg-emerald-500/20 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300'
  },
  plan: {
    label: 'Plan',
    cls: 'bg-emerald-500/10 text-emerald-600 dark:bg-emerald-500/10 dark:text-emerald-400'
  },
  acceptEdits: {
    label: 'Edit',
    cls: 'bg-emerald-500/15 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300'
  }
}

function Btn({
  children,
  onClick,
  tone = 'default',
  disabled,
  icon
}: {
  children: React.ReactNode
  onClick: () => void
  tone?: 'default' | 'primary' | 'danger' | 'warn'
  disabled?: boolean
  icon?: IconName
}): JSX.Element {
  const tones = {
    default:
      'bg-slate-200 text-slate-700 hover:bg-slate-300 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700',
    primary: 'bg-emerald-600 text-white hover:bg-emerald-500',
    danger: 'bg-red-600/90 text-white hover:bg-red-500',
    warn: 'bg-amber-500 text-white hover:bg-amber-400'
  }
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition disabled:opacity-40 ${tones[tone]}`}
    >
      {icon && <Icon name={icon} />}
      {children}
    </button>
  )
}

export function AgentDetail({
  run,
  onDiff,
  onOpenCommit,
  onError,
  onAddSubAgent,
  draft,
  onDraftChange
}: Props): JSX.Element {
  // rascunho por-tarefa: vem do App (não vaza entre agents)
  const msg = draft
  const setMsg = onDraftChange
  // janela de "desfazer envio": 1º Ctrl+C (≤3s) devolve o texto enviado ao campo;
  // 2º Ctrl+C (logo após) cancela por completo. Ref sobrevive a re-renders.
  const undoRef = useRef<{ text: string; sentTs: number; restoredTs: number } | null>(null)
  const taRef = useRef<HTMLTextAreaElement>(null)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [busy, setBusy] = useState(false)
  const [view, setView] = useState<'terminal' | 'report'>('terminal')
  const [cmdIndex, setCmdIndex] = useState(0)
  const [allCommands, setAllCommands] = useState<typeof run.commands>([])
  const [copiedBranch, setCopiedBranch] = useState(false)

  // carrega o cache global de comandos (fallback quando o run ainda não tem)
  useEffect(() => {
    window.fleet.listCommands().then(setAllCommands)
  }, [run.id])

  // auto-grow do campo de mensagem (cresce com o conteúdo, até um teto rolável)
  useEffect(() => {
    const ta = taRef.current
    if (!ta) return
    ta.style.height = 'auto'
    ta.style.height = Math.min(ta.scrollHeight, 192) + 'px'
  }, [msg])

  const guard = async (fn: () => Promise<unknown> | unknown): Promise<void> => {
    setBusy(true)
    try {
      await fn()
    } catch (e) {
      onError((e as Error).message || String(e))
    } finally {
      setBusy(false)
    }
  }

  const sendMsg = (): void => {
    if (!msg.trim()) return
    const text = msg.trim()
    setMsg('')
    undoRef.current = { text, sentTs: Date.now(), restoredTs: 0 }
    guard(() => window.fleet.send(run.id, text))
  }

  // Autocomplete de slash commands: ativo quando o input começa com "/" e ainda
  // não há espaço (digitando o nome do comando).
  const cmdQuery = /^\/(\S*)$/.exec(msg)
  const cmdSource = run.commands?.length ? run.commands : allCommands || []
  const cmdMatches = cmdQuery
    ? cmdSource
        .filter((c) => c.name.toLowerCase().startsWith(cmdQuery[1].toLowerCase()))
        .slice(0, 8)
    : []
  const showCmds = cmdMatches.length > 0
  const pickCommand = (name: string): void => {
    setMsg(`/${name} `)
    setCmdIndex(0)
  }

  const canAct = !run.external && !run.archived
  const mode = run.permissionMode || 'bypassPermissions'
  const cycleMode = (): void => {
    const next = MODE_ORDER[(MODE_ORDER.indexOf(mode) + 1) % MODE_ORDER.length]
    void window.fleet.setMode(run.id, next)
  }

  // reseta a confirmação de exclusão e a janela de desfazer ao trocar de agent
  useEffect(() => {
    setConfirmDelete(false)
    undoRef.current = null
  }, [run.id])

  // Shift+Tab cicla o modo (igual ao Claude no terminal).
  useEffect(() => {
    if (!canAct) return
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Tab' && e.shiftKey) {
        e.preventDefault()
        cycleMode()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [run.id, mode, canAct])

  const g = run.git
  const branch = run.branch || g?.branch
  const isActive = run.status === 'running' || run.status === 'starting'

  const copyBranch = (): void => {
    if (!branch) return
    navigator.clipboard
      .writeText(branch)
      .then(() => {
        setCopiedBranch(true)
        setTimeout(() => setCopiedBranch(false), 1500)
      })
      .catch(() => onError('Não foi possível copiar a branch'))
  }

  const openBranchOnBitbucket = (): void => {
    window.fleet
      .getBranchUrl(run.id)
      .then((url) => {
        if (url) void window.fleet.openExternal(url)
        else onError('Não foi possível resolver a URL do Bitbucket para esta branch')
      })
      .catch(() => onError('Não foi possível abrir a branch no Bitbucket'))
  }

  // Ctrl+C: 1º (≤3s do envio) devolve a mensagem enviada ao campo e interrompe;
  // 2º (logo após) cancela por completo (descarta o texto). Sem envio recente,
  // interrompe o agent como antes — preservando o copiar quando há seleção.
  useEffect(() => {
    if (!canAct) return
    const onKey = (e: KeyboardEvent): void => {
      if (!(e.ctrlKey && (e.key === 'c' || e.key === 'C'))) return
      const sel = window.getSelection()?.toString()
      if (sel) return // há texto selecionado → preserva o copiar nativo
      const u = undoRef.current
      const now = Date.now()
      if (u && u.restoredTs && now - u.restoredTs <= 4000) {
        // 2º Ctrl+C: cancela por completo
        e.preventDefault()
        setMsg('')
        undoRef.current = null
        guard(() => window.fleet.stop(run.id))
        return
      }
      if (u && !u.restoredTs && now - u.sentTs <= 3000) {
        // 1º Ctrl+C: devolve o texto enviado ao campo
        e.preventDefault()
        setMsg(u.text)
        undoRef.current = { ...u, restoredTs: now }
        guard(() => window.fleet.stop(run.id))
        return
      }
      // padrão: interrompe o agent quando rodando e fora de campo de texto
      const el = document.activeElement
      const inField = !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA')
      if (!inField && (run.status === 'running' || run.status === 'starting')) {
        e.preventDefault()
        guard(() => window.fleet.stop(run.id))
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [run.id, run.status, canAct])

  // mostra o relatório quando o agent finaliza um turno; terminal enquanto trabalha
  useEffect(() => {
    setView(run.report && !isActive ? 'report' : 'terminal')
  }, [run.id, isActive, run.report])

  return (
    <section
      key={run.id}
      className="animate-panel-in flex h-full min-h-0 flex-1 flex-col overflow-hidden bg-white dark:bg-[#1b1b1d]"
    >
      {/* cabeçalho — identidade da tarefa + métricas + ações */}
      <header className="shrink-0 border-b border-slate-200 px-4 py-3 dark:border-white/5">
        {/* linha 1: status · título · métricas */}
        <div className="flex items-center gap-2.5">
          <StatusBadge status={run.status} prUrl={run.prUrl} />
          <h2 className="min-w-0 flex-1 truncate text-[15px] font-semibold text-slate-900 dark:text-slate-100">
            {run.title}
          </h2>
          <div className="flex shrink-0 items-center gap-1.5 text-[13px]">
            <span
              title="commits à frente da base"
              className="inline-flex items-center gap-1.5 rounded-md bg-slate-100 px-2 py-1 font-medium text-slate-600 dark:bg-white/5 dark:text-slate-300"
            >
              <Icon name="commit" size={13} className="opacity-70" />
              <span className="tabular-nums">{g?.commitsAhead ?? 0}</span>
            </span>
            {g && (g.insertions > 0 || g.deletions > 0) && (
              <span className="inline-flex items-center gap-1.5 rounded-md bg-slate-100 px-2 py-1 font-mono dark:bg-white/5">
                <span className="text-emerald-600 dark:text-emerald-400">+{g.insertions}</span>
                <span className="text-red-500 dark:text-red-400">−{g.deletions}</span>
              </span>
            )}
            {typeof run.costUsd === 'number' && (
              <span className="rounded-md bg-slate-100 px-2 py-1 tabular-nums text-slate-500 dark:bg-white/5 dark:text-slate-400">
                ${run.costUsd.toFixed(3)}
              </span>
            )}
            {run.prUrl && (
              <button
                onClick={() => void window.fleet.openExternal(run.prUrl!)}
                title="Abrir Pull Request"
                className="inline-flex items-center gap-1.5 rounded-md bg-emerald-500/15 px-2 py-1 font-medium text-emerald-700 transition hover:bg-emerald-500/25 dark:text-emerald-300"
              >
                <Icon name="pr" size={13} /> PR
              </button>
            )}
          </div>
        </div>

        {/* linha 2: badges (esquerda) + ações (direita) na mesma linha */}
        <div className="mt-2 flex items-center gap-3 text-[13px]">
          <div className="flex min-w-0 flex-1 items-center gap-1.5 overflow-hidden">
            <span className="inline-flex shrink-0 items-center rounded-md bg-slate-100 px-2 py-1 font-mono font-medium text-slate-600 dark:bg-white/5 dark:text-slate-300">
              {run.repo}
            </span>
            {branch && (
              <span className="inline-flex min-w-0 items-center rounded-md bg-slate-100 dark:bg-white/5">
                <span
                  title={branch}
                  className="inline-flex min-w-0 items-center gap-1.5 px-2 py-1 font-medium text-slate-600 dark:text-slate-300"
                >
                  <Icon name="branch" size={13} className="shrink-0 opacity-70" />
                  <span className="truncate font-mono">{branch}</span>
                </span>
                <button
                  onClick={copyBranch}
                  title={copiedBranch ? 'Copiado!' : 'Copiar nome da branch'}
                  className={`inline-flex shrink-0 items-center justify-center px-1.5 py-1 transition ${
                    copiedBranch
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-slate-400 hover:text-slate-700 dark:hover:text-slate-200'
                  }`}
                >
                  <Icon name={copiedBranch ? 'check' : 'copy'} size={14} />
                </button>
                <button
                  onClick={openBranchOnBitbucket}
                  title="Abrir branch no Bitbucket"
                  className="inline-flex shrink-0 items-center justify-center rounded-r-md px-1.5 py-1 text-slate-400 transition hover:text-slate-700 dark:hover:text-slate-200"
                >
                  <Icon name="external-link" size={14} />
                </button>
              </span>
            )}
            <span
              title="destino do PR"
              className="inline-flex shrink-0 items-center gap-1.5 rounded-md bg-slate-100 px-2 py-1 font-medium text-slate-500 dark:bg-white/5 dark:text-slate-400"
            >
              <Icon name="arrow-right" size={13} className="opacity-70" />
              <span className="font-mono">{run.base}</span>
            </span>
            <span
              title={run.type === 'hotfix' ? 'correção (parte de release)' : 'melhoria (parte de dev)'}
              className={`inline-flex shrink-0 items-center rounded-md px-2 py-1 font-medium ${
                run.type === 'hotfix'
                  ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                  : 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
              }`}
            >
              {run.type === 'hotfix' ? 'correção' : 'melhoria'}
            </span>
          </div>

          <div className="flex shrink-0 flex-wrap items-center justify-end gap-1.5">
            {run.archived ? (
              <>
                <Btn
                  icon="history"
                  tone="primary"
                  disabled={busy}
                  onClick={() => guard(() => window.fleet.restoreAgent(run.id))}
                >
                  Restaurar
                </Btn>
                {confirmDelete ? (
                  <Btn
                    icon="trash"
                    tone="danger"
                    disabled={busy}
                    onClick={() => guard(() => window.fleet.deleteAgent(run.id))}
                  >
                    Confirmar exclusão?
                  </Btn>
                ) : (
                  <Btn icon="trash" onClick={() => setConfirmDelete(true)}>
                    Excluir definitivamente
                  </Btn>
                )}
              </>
            ) : (
              <>
                {canAct && isActive && (
                  <Btn
                    icon="stop"
                    tone="danger"
                    disabled={busy}
                    onClick={() => guard(() => window.fleet.stop(run.id))}
                  >
                    Parar
                  </Btn>
                )}
                {canAct && run.status !== 'completed' && (
                  <Btn icon="check" onClick={() => guard(() => window.fleet.complete(run.id))}>
                    Concluir
                  </Btn>
                )}
                {canAct && !run.parentId && (
                  <Btn icon="plus" onClick={() => onAddSubAgent(run)}>
                    Sub-tarefa
                  </Btn>
                )}
                {canAct && (
                  <Btn icon="archive" onClick={() => guard(() => window.fleet.archiveAgent(run.id))}>
                    Arquivar
                  </Btn>
                )}
              </>
            )}
          </div>
        </div>

        {run.archived && (
          <div className="mt-2 flex items-center gap-2 rounded-md border border-slate-300/60 bg-slate-100/70 px-3 py-1.5 text-xs text-slate-500 dark:border-white/10 dark:bg-white/5 dark:text-slate-400">
            <Icon name="history" size={13} className="shrink-0" />
            Tarefa no histórico (somente leitura) — restaure para continuar.
          </div>
        )}

        {/* sugestão de sub-agent (o agent identificou outro repo) */}
        {run.suggestedSubAgent && !run.parentId && (
          <div className="mt-2 rounded-md border border-violet-500/40 bg-violet-500/10 px-3 py-2 text-xs">
            <div className="mb-1.5 flex items-center gap-1.5 font-medium text-violet-700 dark:text-violet-300">
              <Icon name="plus" size={13} /> Sugestão: criar sub-tarefa
              {run.suggestedSubAgent.repo && (
                <span className="rounded bg-violet-500/20 px-1.5 py-0.5 font-mono">
                  {run.suggestedSubAgent.repo}
                </span>
              )}
            </div>
            <p className="mb-2 text-slate-600 dark:text-slate-300">{run.suggestedSubAgent.description}</p>
            <div className="flex gap-1.5">
              <button
                onClick={() => {
                  const s = run.suggestedSubAgent!
                  if (s.repo) {
                    guard(() =>
                      window.fleet
                        .launch({
                          title: run.title,
                          context: s.description,
                          repo: s.repo,
                          type: run.type,
                          base: run.base,
                          model: run.model,
                          permissionMode: run.permissionMode,
                          parentId: run.id
                        })
                        .then(() => window.fleet.dismissSuggestion(run.id))
                    )
                  } else {
                    onAddSubAgent(run, { context: s.description })
                    void window.fleet.dismissSuggestion(run.id)
                  }
                }}
                className="rounded-md bg-violet-600 px-2.5 py-1 font-medium text-white hover:bg-violet-500"
              >
                Criar sub-tarefa
              </button>
              <button
                onClick={() => guard(() => window.fleet.dismissSuggestion(run.id))}
                className="rounded-md bg-slate-200 px-2.5 py-1 font-medium text-slate-700 hover:bg-slate-300 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
              >
                Dispensar
              </button>
            </div>
          </div>
        )}
      </header>

      {/* corpo: Prompt (terminal + input) | Review (oculto em telas estreitas) */}
      <div className="flex min-h-0 flex-1 gap-3 p-3 lg:gap-4 lg:p-4">
        {/* PROMPT — ocupa o espaço restante e tem prioridade */}
        <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-2">
          {run.report && (
            <div className="flex items-center gap-1">
              <button
                onClick={() => setView('terminal')}
                className={`inline-flex items-center gap-1.5 rounded-md px-3.5 py-1.5 text-sm font-medium transition ${
                  view === 'terminal'
                    ? 'bg-slate-200 text-slate-900 dark:bg-slate-800 dark:text-slate-100'
                    : 'text-slate-500 hover:bg-slate-200/60 dark:text-slate-400 dark:hover:bg-slate-800/50'
                }`}
              >
                <Icon name="chat" size={14} /> Conversa
              </button>
              <button
                onClick={() => setView('report')}
                className={`inline-flex items-center gap-1.5 rounded-md px-3.5 py-1.5 text-sm font-medium transition ${
                  view === 'report'
                    ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                    : 'text-slate-500 hover:bg-slate-200/60 dark:text-slate-400 dark:hover:bg-slate-800/50'
                }`}
              >
                <Icon name="review" size={14} /> Relatório
              </button>
            </div>
          )}
          <div key={view} className="animate-tab-in flex min-h-0 flex-1 flex-col">
            {view === 'report' && run.report ? (
              <Report markdown={run.report} />
            ) : (
              <Terminal
                runId={run.id}
                activity={run.activity}
                status={run.status}
                streaming={run.streaming}
                currentActivity={run.currentActivity}
              />
            )}
          </div>
          {run.error && (
            <div className="mt-2 max-h-40 shrink-0 overflow-y-auto whitespace-pre-wrap break-words rounded-md bg-red-500/10 px-3 py-1.5 font-mono text-xs leading-relaxed text-red-600 dark:text-red-300">
              {run.error}
            </div>
          )}
          {canAct && run.pendingQuestion && (
            <QuestionCard
              pending={run.pendingQuestion}
              onAnswer={(text) => guard(() => window.fleet.send(run.id, text))}
            />
          )}
          {canAct && (
            <div className="shrink-0">
              {showCmds && (
                <CommandMenu
                  commands={cmdMatches}
                  activeIndex={cmdIndex % cmdMatches.length}
                  onPick={(c) => pickCommand(c.name)}
                />
              )}
              <div className="rounded-2xl border border-slate-300 bg-slate-50 px-3 py-2.5 transition focus-within:border-emerald-500/60 focus-within:ring-2 focus-within:ring-emerald-500/15 dark:border-white/10 dark:bg-[#161617] dark:focus-within:border-emerald-500/50">
                <textarea
                  ref={taRef}
                  value={msg}
                  rows={1}
                  onChange={(e) => {
                    setMsg(e.target.value)
                    setCmdIndex(0)
                  }}
                  placeholder={
                    isActive
                      ? 'Escreva (ou / para comandos) enquanto a tarefa trabalha…'
                      : 'Mensagem para a tarefa (ou / para comandos)…'
                  }
                  className="block max-h-48 w-full resize-none overflow-y-auto bg-transparent text-sm leading-relaxed text-zinc-900 caret-emerald-500 outline-none placeholder:text-zinc-400 dark:text-zinc-100 dark:placeholder:text-zinc-500"
                  onKeyDown={(e) => {
                    if (showCmds) {
                      const n = cmdMatches.length
                      if (e.key === 'ArrowDown') {
                        e.preventDefault()
                        setCmdIndex((i) => (i + 1) % n)
                        return
                      }
                      if (e.key === 'ArrowUp') {
                        e.preventDefault()
                        setCmdIndex((i) => (i - 1 + n) % n)
                        return
                      }
                      if (e.key === 'Tab' || (e.key === 'Enter' && msg.trim() === `/${cmdQuery?.[1] ?? ''}`)) {
                        e.preventDefault()
                        pickCommand(cmdMatches[cmdIndex % n].name)
                        return
                      }
                      if (e.key === 'Escape') {
                        e.preventDefault()
                        setMsg('')
                        return
                      }
                    }
                    // Enter envia; Shift+Enter quebra linha (estilo Conductor).
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault()
                      sendMsg()
                    }
                  }}
                />
                <div className="mt-2 flex items-center gap-2">
                  <button
                    onClick={cycleMode}
                    title="Shift+Tab para alternar o modo"
                    className={`inline-flex shrink-0 items-center gap-1 rounded-md px-2 py-1 text-xs font-semibold ${MODE_META[mode].cls}`}
                  >
                    <Icon name="play" size={11} /> {MODE_META[mode].label}
                  </button>
                  <span className="hidden min-w-0 truncate text-[11px] text-slate-400 sm:block dark:text-slate-500">
                    shift+tab alterna · / comandos · enter envia · shift+enter quebra linha
                    {isActive ? ' · ctrl+c interrompe' : ''}
                  </span>
                  <button
                    onClick={sendMsg}
                    disabled={!msg.trim()}
                    className="ml-auto inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-1.5 text-xs font-medium text-white transition hover:bg-emerald-500 disabled:opacity-40"
                  >
                    <Icon name="send" />
                    <span className="hidden sm:inline">Enviar</span>
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* REVIEW — changes + tarefas (oculto em telas estreitas p/ priorizar o prompt) */}
        {run.worktreePath && (
          <aside
            className={`hidden min-h-0 shrink-0 overflow-hidden rounded-lg border border-slate-200 bg-slate-50 lg:block lg:w-80 xl:w-96 2xl:w-[28rem] dark:border-white/5 dark:bg-[#161617] ${
              canAct ? 'mb-5' : ''
            }`}
          >
            <ReviewPanel
              run={run}
              busy={busy}
              onOpenDiff={(path) => onDiff(run, path)}
              onOpenCommit={(commit) => onOpenCommit(run, commit)}
              onAction={guard}
            />
          </aside>
        )}
      </div>
    </section>
  )
}
