import { useEffect, useState } from 'react'
import type { AgentRun, NewRunInput, PermissionMode, RepoInfo, RunType } from '@shared/types'
import { Collapse } from './Collapse'
import { Icon, type IconName } from './Icon'

interface Props {
  onClose: () => void
  onError: (msg: string) => void
  parent?: AgentRun | null
  prefill?: { repo?: string; context?: string }
}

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

  const field =
    'w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-emerald-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100'
  const label = 'mb-1.5 block text-xs font-medium text-slate-600 dark:text-slate-300'

  const modeLabel = MODES.find((m) => m.value === mode)?.label ?? mode
  const typeLabel = TYPES.find((t) => t.value === type)?.label ?? type
  const summary = `${modeLabel} · ${typeLabel} · ${MODEL_LABELS[model] ?? model} · ${base}`

  return (
    <div
      className="animate-fade-in fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-6"
      onClick={onClose}
    >
      <div
        className="animate-dialog-in flex max-h-[88vh] w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-slate-300 bg-white shadow-2xl dark:border-slate-700 dark:bg-slate-900"
        onClick={(e) => e.stopPropagation()}
        // Impede que o que se digita aqui chegue aos atalhos globais (Shift+Tab cicla
        // o modo do agent, Ctrl+C o interrompe) registrados no window pelo AgentDetail
        // que segue montado por baixo do modal.
        onKeyDown={(e) => e.stopPropagation()}
      >
        {/* header */}
        <div className="flex items-center gap-3 border-b border-slate-200 px-5 py-4 dark:border-slate-800">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
            <Icon name="plus" size={18} />
          </div>
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              {parent ? 'Nova sub-tarefa' : 'Nova tarefa'}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {parent ? (
                <>
                  Vinculada a{' '}
                  <span className="font-medium text-slate-700 dark:text-slate-300">{parent.title}</span>{' '}
                  — outro repositório, mesma demanda.
                </>
              ) : (
                'Descreva o que precisa ser feito. O agent cuida do resto.'
              )}
            </p>
          </div>
        </div>

        {/* corpo rolável */}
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
                  className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2 py-0.5 text-[11px] text-slate-500 hover:border-emerald-400 hover:text-emerald-600 dark:border-slate-700 dark:text-slate-400 dark:hover:text-emerald-400"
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
          <div className="mt-4 rounded-lg border border-slate-200 dark:border-slate-800">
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
              <div className="border-t border-slate-200 p-3 dark:border-slate-800">
                {/* modo de permissão */}
                <label className={label}>Modo do agent</label>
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
                            : 'border-slate-200 hover:border-slate-300 dark:border-slate-700 dark:hover:border-slate-600'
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
                            : 'border-slate-200 text-slate-700 hover:border-slate-300 dark:border-slate-700 dark:text-slate-200 dark:hover:border-slate-600'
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
                  Se a base não existir no repo, o agent usa a branch padrão (main/master)
                  automaticamente.
                </p>
              </div>
            </Collapse>
          </div>
        </div>

        {/* footer */}
        <div className="flex items-center justify-between border-t border-slate-200 px-5 py-3 dark:border-slate-800">
          <span className="text-[11px] text-slate-400 dark:text-slate-500">
            O agent trabalha num worktree isolado e para num checkpoint.
          </span>
          <div className="flex gap-2">
            <button
              onClick={onClose}
              className="rounded-md px-3 py-1.5 text-sm text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              Cancelar
            </button>
            <button
              onClick={submit}
              disabled={busy || !context.trim()}
              className="inline-flex items-center gap-1.5 rounded-md bg-emerald-600 px-4 py-1.5 text-sm font-medium text-white hover:bg-emerald-500 disabled:opacity-50"
            >
              <Icon name="play" size={13} />
              {busy ? 'Iniciando…' : 'Iniciar tarefa'}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
