import { useEffect, useState } from 'react'
import type {
  AgentRun,
  BranchInfo,
  NewRunInput,
  PermissionMode,
  RepoInfo,
  RunType
} from '@shared/types'
import { Collapse } from './Collapse'
import { Icon, type IconName } from './Icon'

interface Props {
  onClose: () => void
  onError: (msg: string) => void
  parent?: AgentRun | null
  prefill?: { repo?: string; context?: string }
}

// Etapas do modal: a escolha inicial (dois cards), o fluxo de tarefa nova e o
// fluxo de continuar a partir de uma branch existente.
type Step = 'choose' | 'new' | 'branch' | 'review'

const MODES: { value: PermissionMode; label: string; icon: IconName; hint: string }[] = [
  { value: 'bypassPermissions', label: 'Auto', icon: 'play', hint: 'Autônomo: implementa e commita sem pedir confirmação.' },
  { value: 'plan', label: 'Plan', icon: 'review', hint: 'Só planeja — não altera arquivos. Bom para revisar antes.' },
  { value: 'acceptEdits', label: 'Accept edits', icon: 'check', hint: 'Auto-aceita edições de arquivo, pergunta no resto.' }
]

const TYPES: { value: RunType; label: string; base: string; hint: string }[] = [
  { value: 'hotfix', label: 'Correção (hotfix)', base: 'release', hint: 'Parte de release' },
  { value: 'feature', label: 'Melhoria (feature)', base: 'dev', hint: 'Parte de dev' }
]

const MODEL_LABELS: Record<string, string> = {
  sonnet: 'Sonnet (rápido)',
  opus: 'Opus (mais capaz)',
  haiku: 'Haiku (econômico)'
}

// Modelos de descrição (clicáveis: inserem um esqueleto que guia o relato).
const TEMPLATES: { label: string; icon: IconName; text: string }[] = [
  {
    label: 'Bug',
    icon: 'review',
    text: 'Problema: \nComportamento esperado: \nOnde ocorre (tela/endpoint/arquivo): \nPassos para reproduzir: '
  },
  {
    label: 'Melhoria',
    icon: 'plus',
    text: 'Objetivo: \nRegras de negócio: \nCritérios de aceite: \nImpacto/área afetada: '
  },
  {
    label: 'Refatoração',
    icon: 'check',
    text: 'O que refatorar: \nMotivo: \nComportamento deve permanecer idêntico? \nRiscos conhecidos: '
  }
]

export function NewRunDialog({ onClose, onError, parent, prefill }: Props): JSX.Element {
  // Sub-agent (parent) sempre é uma tarefa nova em outro repo — pula a escolha.
  const [step, setStep] = useState<Step>(parent ? 'new' : 'choose')
  const [repos, setRepos] = useState<RepoInfo[]>([])
  const [title, setTitle] = useState(parent ? parent.title : '')
  const [context, setContext] = useState(prefill?.context ?? '')
  const [repo, setRepo] = useState(prefill?.repo ?? '')
  const [type, setType] = useState<RunType>('hotfix')
  const [base, setBase] = useState('release')
  const [model, setModel] = useState('sonnet')
  const [mode, setMode] = useState<PermissionMode>('bypassPermissions')
  const [advanced, setAdvanced] = useState(false)
  const [busy, setBusy] = useState(false)
  // Fluxo "iniciar de uma branch"
  const [branches, setBranches] = useState<BranchInfo[]>([])
  const [loadingBranches, setLoadingBranches] = useState(false)
  const [selectedBranch, setSelectedBranch] = useState('')
  const [branchQuery, setBranchQuery] = useState('')

  useEffect(() => {
    window.fleet.listRepos().then((r) => {
      setRepos(r)
      if (r.length && !prefill?.repo) setRepo(r[0].name)
    })
    window.fleet.getConfig().then((c) => setModel(c.defaultModel))
  }, [])

  useEffect(() => {
    setBase(type === 'hotfix' ? 'release' : 'dev')
  }, [type])

  // Busca as branches locais: por padrão as 10 mais recentes; ao digitar, re-consulta
  // o backend com o termo (debounce de 250ms). Mantém a seleção só se ainda aparecer.
  useEffect(() => {
    if ((step !== 'branch' && step !== 'review') || !repo) return
    let cancelled = false
    setLoadingBranches(true)
    const term = branchQuery.trim()
    const t = setTimeout(
      () => {
        window.fleet
          .listBranches(repo, term)
          .then((list) => {
            if (cancelled) return
            setBranches(list)
            setSelectedBranch((cur) => (list.some((b) => b.name === cur) ? cur : ''))
          })
          .catch(() => {
            if (!cancelled) setBranches([])
          })
          .finally(() => {
            if (!cancelled) setLoadingBranches(false)
          })
      },
      term ? 250 : 0
    )
    return () => {
      cancelled = true
      clearTimeout(t)
    }
  }, [step, repo, branchQuery])

  const insertTemplate = (text: string): void => {
    setContext((c) => (c.trim() ? c + '\n\n' + text : text))
  }

  const submit = async (): Promise<void> => {
    if (!context.trim() || !repo) {
      onError('Descreva a solicitação e selecione o repositório.')
      return
    }
    setBusy(true)
    const input: NewRunInput = {
      title: title.trim(),
      context,
      repo,
      type,
      base,
      model,
      permissionMode: mode,
      ...(parent ? { parentId: parent.id } : {})
    }
    try {
      await window.fleet.launch(input)
      onClose()
    } catch (e) {
      onError((e as Error).message || String(e))
      setBusy(false)
    }
  }

  const submitBranch = async (): Promise<void> => {
    if (!selectedBranch || !repo) {
      onError('Selecione a branch a partir da qual continuar.')
      return
    }
    setBusy(true)
    // tipo/base são recalculados no main a partir do prefixo da branch.
    const input: NewRunInput = {
      title: '',
      context,
      repo,
      type,
      base,
      model,
      permissionMode: mode,
      sourceBranch: selectedBranch,
      ...(parent ? { parentId: parent.id } : {})
    }
    try {
      await window.fleet.launch(input)
      onClose()
    } catch (e) {
      onError((e as Error).message || String(e))
      setBusy(false)
    }
  }

  const submitReview = async (): Promise<void> => {
    if (!selectedBranch || !repo) {
      onError('Selecione a branch a revisar.')
      return
    }
    setBusy(true)
    // revisão: worktree sobre a branch, modo plan, prompt chama /revisar-pr
    const input: NewRunInput = {
      title: '',
      context,
      repo,
      type,
      base,
      model,
      permissionMode: mode,
      sourceBranch: selectedBranch,
      review: true
    }
    try {
      await window.fleet.launch(input)
      onClose()
    } catch (e) {
      onError((e as Error).message || String(e))
      setBusy(false)
    }
  }

  const field =
    'w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-emerald-500 dark:border-white/10 dark:bg-[#161617] dark:text-slate-100'
  const label = 'mb-1.5 block text-xs font-medium text-slate-600 dark:text-slate-300'

  const modeLabel = MODES.find((m) => m.value === mode)?.label ?? mode
  const typeLabel = TYPES.find((t) => t.value === type)?.label ?? type
  const summary = `${modeLabel} · ${typeLabel} · ${MODEL_LABELS[model] ?? model} · ${base}`
  const branchSummary = `${modeLabel} · ${MODEL_LABELS[model] ?? model}`
  const searching = branchQuery.trim().length > 0

  const header = {
    choose: { icon: 'plus' as IconName, title: 'O que você quer fazer?', desc: 'Comece uma demanda nova ou continue o trabalho de uma branch existente.' },
    new: {
      icon: 'plus' as IconName,
      title: parent ? 'Nova sub-tarefa' : 'Nova tarefa',
      desc: parent ? '' : 'Descreva o que precisa ser feito — cuidamos do resto.'
    },
    branch: { icon: 'branch' as IconName, title: 'Iniciar de uma branch', desc: 'Continue o trabalho a partir de uma branch local — opcionalmente com um contexto extra.' },
    review: { icon: 'review' as IconName, title: 'Revisar uma branch', desc: 'Só escolha a branch — a tarefa roda em modo plan e revisa o código com a skill revisar-pr.' }
  }[step]

  // Modos compartilhados (avançadas): grade de cartões de modo de permissão.
  const modeGrid = (
    <div className="grid grid-cols-3 gap-2">
      {MODES.map((m) => {
        const active = mode === m.value
        return (
          <button
            key={m.value}
            type="button"
            onClick={() => setMode(m.value)}
            className={`flex flex-col items-start gap-1 rounded-lg border p-2.5 text-left transition ${
              active
                ? 'border-emerald-500 bg-emerald-500/10'
                : 'border-slate-200 hover:border-slate-300 dark:border-white/10 dark:hover:border-slate-600'
            }`}
          >
            <span
              className={`inline-flex items-center gap-1.5 text-sm font-medium ${
                active ? 'text-emerald-700 dark:text-emerald-300' : 'text-slate-700 dark:text-slate-200'
              }`}
            >
              <Icon name={m.icon} size={13} /> {m.label}
            </span>
            <span className="text-[11px] leading-snug text-slate-500 dark:text-slate-400">
              {m.hint}
            </span>
          </button>
        )
      })}
    </div>
  )

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-6" onClick={onClose}>
      {/* dim sólido (sem backdrop-blur): o blur re-rasteriza a tela inteira a cada
          repintura do fundo — com um agent rodando atrás (Terminal ~6x/s) isso
          engasga até a digitação. O dim dá a mesma separação visual, de graça. */}
      <div className="animate-fade-in absolute inset-0 bg-black/60 dark:bg-black/70" />
      <div
        className="animate-dialog-in relative flex max-h-[88vh] w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-slate-300 bg-white shadow-2xl shadow-black/30 ring-1 ring-black/5 dark:border-white/10 dark:bg-[#1f1f22] dark:shadow-black/50 dark:ring-white/10"
        onClick={(e) => e.stopPropagation()}
        // Impede que o que se digita aqui chegue aos atalhos globais (Shift+Tab cicla
        // o modo do agent, Ctrl+C o interrompe) registrados no window pelo AgentDetail
        // que segue montado por baixo do modal.
        onKeyDown={(e) => e.stopPropagation()}
      >
        {/* header */}
        <div className="flex items-center gap-3 border-b border-slate-200 px-5 py-4 dark:border-white/5">
          {/* voltar para a escolha (quando não é sub-agent) */}
          {step !== 'choose' && !parent && (
            <button
              onClick={() => setStep('choose')}
              title="Voltar"
              className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-400 transition hover:bg-slate-100 hover:text-slate-600 dark:hover:bg-white/10 dark:hover:text-slate-200"
            >
              <Icon name="chevron-left" size={18} />
            </button>
          )}
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
            <Icon name={header.icon} size={18} />
          </div>
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              {header.title}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {parent && step === 'new' ? (
                <>
                  Vinculada a{' '}
                  <span className="font-medium text-slate-700 dark:text-slate-300">{parent.title}</span>{' '}
                  — outro repositório, mesma demanda.
                </>
              ) : (
                header.desc
              )}
            </p>
          </div>
        </div>

        {/* ---------------- ESCOLHA ---------------- */}
        {step === 'choose' && (
          <div className="grid grid-cols-2 gap-3 p-5">
            <button
              type="button"
              onClick={() => setStep('new')}
              className="group flex flex-col items-start gap-2 rounded-xl border border-slate-200 p-4 text-left transition hover:border-emerald-500 hover:bg-emerald-500/5 dark:border-white/10 dark:hover:border-emerald-500"
            >
              <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
                <Icon name="plus" size={20} />
              </span>
              <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">Nova tarefa</span>
              <span className="text-xs leading-snug text-slate-500 dark:text-slate-400">
                Descreva a solicitação. Uma branch nova é criada a partir da base.
              </span>
            </button>
            <button
              type="button"
              onClick={() => setStep('branch')}
              className="group flex flex-col items-start gap-2 rounded-xl border border-slate-200 p-4 text-left transition hover:border-emerald-500 hover:bg-emerald-500/5 dark:border-white/10 dark:hover:border-emerald-500"
            >
              <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
                <Icon name="branch" size={20} />
              </span>
              <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Iniciar de uma branch
              </span>
              <span className="text-xs leading-snug text-slate-500 dark:text-slate-400">
                Continue o trabalho de uma branch local existente, com contexto extra opcional.
              </span>
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('plan') // revisão já vem em modo plan
                setStep('review')
              }}
              className="group col-span-2 flex items-start gap-3 rounded-xl border border-slate-200 p-4 text-left transition hover:border-emerald-500 hover:bg-emerald-500/5 dark:border-white/10 dark:hover:border-emerald-500"
            >
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
                <Icon name="review" size={20} />
              </span>
              <span className="min-w-0">
                <span className="block text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Revisão
                </span>
                <span className="block text-xs leading-snug text-slate-500 dark:text-slate-400">
                  Só escolha a branch — roda em modo plan e revisa o código com a skill revisar-pr.
                </span>
              </span>
            </button>
          </div>
        )}

        {/* ---------------- NOVA TAREFA ---------------- */}
        {step === 'new' && (
          <div className="min-h-0 flex-1 overflow-y-auto p-5">
            {/* descrição — campo principal */}
            <div className="mb-1.5 flex items-center justify-between">
              <label className={`${label} mb-0`}>Descreva a solicitação</label>
              <div className="flex gap-1">
                {TEMPLATES.map((t) => (
                  <button
                    key={t.label}
                    type="button"
                    onClick={() => insertTemplate(t.text)}
                    title={`Inserir modelo de ${t.label}`}
                    className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2 py-0.5 text-[11px] text-slate-500 hover:border-emerald-400 hover:text-emerald-600 dark:border-white/10 dark:text-slate-400 dark:hover:text-emerald-400"
                  >
                    <Icon name={t.icon} size={11} /> {t.label}
                  </button>
                ))}
              </div>
            </div>
            <textarea
              autoFocus
              value={context}
              onChange={(e) => setContext(e.target.value)}
              onKeyDown={(e) => {
                // Tab indenta dentro do campo em vez de mover o foco para os botões do
                // rodapé — evitar isso é o que impede o modal de fechar por engano
                // (um Espaço/Enter seguinte acionaria "Cancelar").
                if (e.key !== 'Tab') return
                e.preventDefault()
                if (e.shiftKey) return // Shift+Tab: apenas não navega (sem desindentar)
                const ta = e.currentTarget
                const { selectionStart: start, selectionEnd: end } = ta
                setContext((c) => c.slice(0, start) + '  ' + c.slice(end))
                requestAnimationFrame(() => {
                  ta.selectionStart = ta.selectionEnd = start + 2
                })
              }}
              rows={9}
              placeholder={
                'Ex.: O cálculo de frete no carrinho está somando o valor duas vezes quando há mais de um item. Deveria somar uma vez só. Acontece no checkout (CartController). O esperado é o frete único da transportadora.\n\nDescreva em linguagem natural ou use um dos modelos acima.'
              }
              className={`${field} resize-y leading-relaxed`}
            />
            <p className="mt-1 text-[11px] text-slate-400 dark:text-slate-500">
              Quanto mais claro, melhor o resultado. Se citar um código{' '}
              <span className="font-mono">DEV-XXX</span>, ele vira o nome da branch/worktree.
            </p>

            {/* título (opcional) + repositório */}
            <div className="mt-4 grid grid-cols-2 gap-3">
              <div>
                <label className={label}>
                  Título <span className="font-normal text-slate-400">(opcional)</span>
                </label>
                <input
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Gerado pelo texto"
                  className={field}
                />
              </div>
              <div>
                <label className={label}>Repositório</label>
                <select value={repo} onChange={(e) => setRepo(e.target.value)} className={field}>
                  {repos.map((r) => (
                    <option key={r.name} value={r.name}>
                      {r.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* opções avançadas — recolhidas por padrão */}
            <div className="mt-4 rounded-lg border border-slate-200 dark:border-white/5">
              <button
                type="button"
                onClick={() => setAdvanced((a) => !a)}
                className="flex w-full items-center gap-2 px-3 py-2.5 text-left"
              >
                <Icon
                  name="chevron-right"
                  size={13}
                  className={`shrink-0 text-slate-400 transition ${advanced ? 'rotate-90' : ''}`}
                />
                <span className="text-xs font-medium text-slate-600 dark:text-slate-300">
                  Opções avançadas
                </span>
                {!advanced && (
                  <span className="ml-auto truncate text-[11px] text-slate-400 dark:text-slate-500">
                    {summary}
                  </span>
                )}
              </button>

              <Collapse open={advanced}>
                <div className="border-t border-slate-200 p-3 dark:border-white/5">
                  {/* modo de permissão */}
                  <label className={label}>Modo da tarefa</label>
                  {modeGrid}

                  {/* tipo */}
                  <label className={`${label} mt-4`}>Tipo</label>
                  <div className="grid grid-cols-2 gap-2">
                    {TYPES.map((t) => {
                      const active = type === t.value
                      return (
                        <button
                          key={t.value}
                          type="button"
                          onClick={() => setType(t.value)}
                          className={`flex items-center justify-between rounded-lg border px-3 py-2 text-sm transition ${
                            active
                              ? 'border-emerald-500 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                              : 'border-slate-200 text-slate-700 hover:border-slate-300 dark:border-white/10 dark:text-slate-200 dark:hover:border-slate-600'
                          }`}
                        >
                          <span className="font-medium">{t.label}</span>
                          <span className="text-[11px] text-slate-400 dark:text-slate-500">{t.hint}</span>
                        </button>
                      )
                    })}
                  </div>

                  {/* modelo / base */}
                  <div className="mt-4 grid grid-cols-2 gap-3">
                    <div>
                      <label className={label}>Modelo</label>
                      <select value={model} onChange={(e) => setModel(e.target.value)} className={field}>
                        <option value="sonnet">Sonnet (rápido)</option>
                        <option value="opus">Opus (mais capaz)</option>
                        <option value="haiku">Haiku (econômico)</option>
                      </select>
                    </div>
                    <div>
                      <label className={label}>Branch base</label>
                      <input value={base} onChange={(e) => setBase(e.target.value)} className={field} />
                    </div>
                  </div>
                  <p className="mt-1 text-[11px] text-slate-400 dark:text-slate-500">
                    Se a base não existir no repo, usa-se a branch padrão (main/master)
                    automaticamente.
                  </p>
                </div>
              </Collapse>
            </div>
          </div>
        )}

        {/* ---------------- INICIAR DE UMA BRANCH / REVISÃO ---------------- */}
        {(step === 'branch' || step === 'review') && (
          <div className="min-h-0 flex-1 overflow-y-auto p-5">
            <label className={label}>Repositório</label>
            <select
              value={repo}
              onChange={(e) => {
                setRepo(e.target.value)
                setBranchQuery('')
                setSelectedBranch('')
              }}
              className={field}
            >
              {repos.map((r) => (
                <option key={r.name} value={r.name}>
                  {r.name}
                </option>
              ))}
            </select>

            <div className="mb-1.5 flex items-center justify-between">
              <label className={`${label} mb-0`}>
                {step === 'review' ? 'Branch para revisar' : 'Branch para continuar'}
              </label>
              {!loadingBranches && (branches.length > 0 || searching) && (
                <span className="text-[11px] tabular-nums text-slate-400 dark:text-slate-500">
                  {searching
                    ? `${branches.length}${branches.length >= 10 ? '+' : ''} resultado${branches.length === 1 ? '' : 's'}`
                    : branches.length >= 10
                      ? '10 mais recentes'
                      : `${branches.length} branch${branches.length === 1 ? '' : 'es'}`}
                </span>
              )}
            </div>
            {(branches.length > 0 || searching) && (
              <div className="relative mb-2">
                <Icon
                  name="search"
                  size={14}
                  className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400"
                />
                <input
                  value={branchQuery}
                  onChange={(e) => setBranchQuery(e.target.value)}
                  placeholder="Buscar por nome ou commit…"
                  className={`${field} pl-8`}
                />
              </div>
            )}
            <div className="rounded-lg border border-slate-200 dark:border-white/5">
              {loadingBranches ? (
                <div className="flex items-center justify-center gap-2 px-3 py-8 text-xs text-slate-400 dark:text-slate-500">
                  <Icon name="loader" size={14} className="animate-spin" /> Carregando branches…
                </div>
              ) : branches.length === 0 ? (
                searching ? (
                  <div className="px-3 py-8 text-center text-xs text-slate-400 dark:text-slate-500">
                    Nenhuma branch corresponde a “{branchQuery.trim()}”.
                  </div>
                ) : (
                  <div className="flex flex-col items-center gap-1.5 px-3 py-8 text-center text-xs text-slate-400 dark:text-slate-500">
                    <Icon name="branch" size={20} className="opacity-50" />
                    Nenhuma branch de trabalho local neste repositório.
                    <span className="text-[11px]">
                      Use “Nova tarefa” para criar uma a partir da base.
                    </span>
                  </div>
                )
              ) : (
                <div className="max-h-64 overflow-y-auto p-1">
                  {branches.map((b) => {
                    const active = selectedBranch === b.name
                    return (
                      <button
                        key={b.name}
                        type="button"
                        onClick={() => setSelectedBranch(b.name)}
                        className={`flex w-full items-start gap-2.5 rounded-md px-2.5 py-2 text-left transition ${
                          active
                            ? 'bg-emerald-500/10 ring-1 ring-inset ring-emerald-500'
                            : 'hover:bg-slate-100 dark:hover:bg-white/5'
                        }`}
                      >
                        <Icon
                          name="branch"
                          size={15}
                          className={`mt-0.5 shrink-0 ${active ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-400'}`}
                        />
                        <span className="min-w-0 flex-1">
                          <span className="flex items-center gap-2">
                            <span
                              className={`truncate font-mono text-[13px] ${
                                active ? 'text-emerald-700 dark:text-emerald-300' : 'text-slate-800 dark:text-slate-100'
                              }`}
                            >
                              {b.name}
                            </span>
                            {b.hasWorktree && (
                              <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-medium text-amber-700 dark:text-amber-300">
                                <Icon name="branch" size={9} /> worktree ativo
                              </span>
                            )}
                          </span>
                          {b.subject && (
                            <span className="mt-0.5 block truncate text-[11px] text-slate-500 dark:text-slate-400">
                              {b.subject}
                            </span>
                          )}
                        </span>
                        <span className="mt-0.5 shrink-0 text-[11px] text-slate-400 dark:text-slate-500">
                          {b.relative}
                        </span>
                      </button>
                    )
                  })}
                </div>
              )}
            </div>

            <label className={`${label} mt-4`}>
              Contexto adicional <span className="font-normal text-slate-400">(opcional)</span>
            </label>
            <textarea
              value={context}
              onChange={(e) => setContext(e.target.value)}
              onKeyDown={(e) => {
                if (e.key !== 'Tab') return
                e.preventDefault()
                if (e.shiftKey) return
                const ta = e.currentTarget
                const { selectionStart: start, selectionEnd: end } = ta
                setContext((c) => c.slice(0, start) + '  ' + c.slice(end))
                requestAnimationFrame(() => {
                  ta.selectionStart = ta.selectionEnd = start + 2
                })
              }}
              rows={4}
              placeholder={
                step === 'review'
                  ? 'Ex.: foque na lógica de cálculo de frete e na segurança das queries. (opcional)'
                  : 'Ex.: Falta tratar o caso de carrinho vazio e adicionar o teste do cupom. Continue de onde parou na branch.'
              }
              className={`${field} resize-y leading-relaxed`}
            />
            <p className="mt-1 text-[11px] text-slate-400 dark:text-slate-500">
              {step === 'review'
                ? 'A tarefa roda em modo plan e revisa o código da branch com a skill revisar-pr (não altera nada).'
                : 'A tarefa começa entendendo o que já foi feito na branch e segue a partir daí. Tipo e base vêm do nome da branch.'}
            </p>

            {/* opções avançadas (modelo + modo) */}
            <div className="mt-4 rounded-lg border border-slate-200 dark:border-white/5">
              <button
                type="button"
                onClick={() => setAdvanced((a) => !a)}
                className="flex w-full items-center gap-2 px-3 py-2.5 text-left"
              >
                <Icon
                  name="chevron-right"
                  size={13}
                  className={`shrink-0 text-slate-400 transition ${advanced ? 'rotate-90' : ''}`}
                />
                <span className="text-xs font-medium text-slate-600 dark:text-slate-300">
                  Opções avançadas
                </span>
                {!advanced && (
                  <span className="ml-auto truncate text-[11px] text-slate-400 dark:text-slate-500">
                    {branchSummary}
                  </span>
                )}
              </button>
              <Collapse open={advanced}>
                <div className="border-t border-slate-200 p-3 dark:border-white/5">
                  <label className={label}>Modo da tarefa</label>
                  {modeGrid}
                  <div className="mt-4">
                    <label className={label}>Modelo</label>
                    <select value={model} onChange={(e) => setModel(e.target.value)} className={field}>
                      <option value="sonnet">Sonnet (rápido)</option>
                      <option value="opus">Opus (mais capaz)</option>
                      <option value="haiku">Haiku (econômico)</option>
                    </select>
                  </div>
                </div>
              </Collapse>
            </div>
          </div>
        )}

        {/* footer */}
        {step !== 'choose' && (
          <div className="flex items-center justify-between border-t border-slate-200 px-5 py-3 dark:border-white/5">
            <span className="text-[11px] text-slate-400 dark:text-slate-500">
              A tarefa trabalha num worktree isolado e para num checkpoint.
            </span>
            <div className="flex gap-2">
              <button
                onClick={onClose}
                className="rounded-md px-3 py-1.5 text-sm text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-white/10"
              >
                Cancelar
              </button>
              {step === 'new' ? (
                <button
                  onClick={submit}
                  disabled={busy || !context.trim()}
                  className="inline-flex items-center gap-1.5 rounded-md bg-emerald-600 px-4 py-1.5 text-sm font-medium text-white hover:bg-emerald-500 disabled:opacity-50"
                >
                  <Icon name="play" size={13} />
                  {busy ? 'Iniciando…' : 'Iniciar tarefa'}
                </button>
              ) : step === 'review' ? (
                <button
                  onClick={submitReview}
                  disabled={busy || !selectedBranch}
                  className="inline-flex items-center gap-1.5 rounded-md bg-emerald-600 px-4 py-1.5 text-sm font-medium text-white hover:bg-emerald-500 disabled:opacity-50"
                >
                  <Icon name="review" size={13} />
                  {busy ? 'Iniciando…' : 'Revisar branch'}
                </button>
              ) : (
                <button
                  onClick={submitBranch}
                  disabled={busy || !selectedBranch}
                  className="inline-flex items-center gap-1.5 rounded-md bg-emerald-600 px-4 py-1.5 text-sm font-medium text-white hover:bg-emerald-500 disabled:opacity-50"
                >
                  <Icon name="play" size={13} />
                  {busy ? 'Iniciando…' : 'Continuar branch'}
                </button>
              )}
            </div>
          </div>
        )}

        {/* footer da escolha — só o cancelar */}
        {step === 'choose' && (
          <div className="flex items-center justify-end border-t border-slate-200 px-5 py-3 dark:border-white/5">
            <button
              onClick={onClose}
              className="rounded-md px-3 py-1.5 text-sm text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-white/10"
            >
              Cancelar
            </button>
          </div>
        )}
      </div>
    </div>
  )
}
