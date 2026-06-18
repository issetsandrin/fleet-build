import { useEffect, useState } from 'react'
import type { AgentRun, NewRunInput, PermissionMode, RepoInfo, RunType } from '@shared/types'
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

// Dicas para um bom primeiro prompt (clicáveis: inserem um esqueleto).
const TEMPLATES: { label: string; text: string }[] = [
  {
    label: 'Bug',
    text: 'Problema: \nComportamento esperado: \nOnde ocorre (tela/endpoint/arquivo): \nPassos para reproduzir: '
  },
  {
    label: 'Feature',
    text: 'Objetivo: \nRegras de negócio: \nCritérios de aceite: \nImpacto/área afetada: '
  },
  {
    label: 'Refatoração',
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
    if (!title.trim() || !repo) {
      onError('Informe um título e selecione o repositório.')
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

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-6"
      onClick={onClose}
    >
      <div
        className="flex max-h-[88vh] w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-slate-300 bg-white shadow-2xl dark:border-slate-700 dark:bg-slate-900"
        onClick={(e) => e.stopPropagation()}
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
                'Descreva a demanda e escolha como o agent deve trabalhar.'
              )}
            </p>
          </div>
        </div>

        {/* corpo rolável */}
        <div className="min-h-0 flex-1 overflow-y-auto p-5">
          <label className={label}>Título da tarefa</label>
          <input
            autoFocus
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="DEV-1234 — corrige cálculo de frete no carrinho"
            className={field}
          />
          <p className="mt-1 text-[11px] text-slate-400 dark:text-slate-500">
            Se incluir um código <span className="font-mono">DEV-XXX</span>, ele vira o nome da
            branch/worktree.
          </p>

          <div className="mt-4 flex items-center justify-between">
            <label className={`${label} mb-0`}>Descrição / primeiro prompt</label>
            <div className="flex gap-1">
              {TEMPLATES.map((t) => (
                <button
                  key={t.label}
                  type="button"
                  onClick={() => insertTemplate(t.text)}
                  className="rounded-md border border-slate-200 px-2 py-0.5 text-[11px] text-slate-500 hover:border-emerald-400 hover:text-emerald-600 dark:border-slate-700 dark:text-slate-400 dark:hover:text-emerald-400"
                >
                  + {t.label}
                </button>
              ))}
            </div>
          </div>
          <textarea
            value={context}
            onChange={(e) => setContext(e.target.value)}
            rows={6}
            placeholder={
              'Explique o que precisa ser feito, o comportamento esperado, arquivos/áreas envolvidas, regras de negócio e critérios de aceite.\n\nQuanto mais claro, melhor o resultado do agent. Use os modelos acima como ponto de partida.'
            }
            className={`${field} resize-y leading-relaxed`}
          />

          {/* modo de permissão */}
          <label className={`${label} mt-4`}>Modo do agent</label>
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

          {/* repo / modelo / base */}
          <div className="mt-4 grid grid-cols-2 gap-3">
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
            <div>
              <label className={label}>Modelo</label>
              <select value={model} onChange={(e) => setModel(e.target.value)} className={field}>
                <option value="sonnet">Sonnet (rápido)</option>
                <option value="opus">Opus (mais capaz)</option>
                <option value="haiku">Haiku (econômico)</option>
              </select>
            </div>
            <div className="col-span-2">
              <label className={label}>Branch base</label>
              <input value={base} onChange={(e) => setBase(e.target.value)} className={field} />
              <p className="mt-1 text-[11px] text-slate-400 dark:text-slate-500">
                Se não existir no repo, o agent usa a branch padrão (main/master) automaticamente.
              </p>
            </div>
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
              disabled={busy || !title.trim()}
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
