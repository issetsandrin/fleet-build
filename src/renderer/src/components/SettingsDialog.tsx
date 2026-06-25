import { useEffect, useState } from 'react'
import type { AppConfig } from '@shared/types'

interface Props {
  onClose: () => void
  onError: (msg: string) => void
  firstRun?: boolean
}

/** Configurações da máquina (caminhos, editor, modelo) — genéricas por usuário. */
export function SettingsDialog({ onClose, onError, firstRun }: Props): JSX.Element {
  const [cfg, setCfg] = useState<AppConfig | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    window.fleet.getConfig().then(setCfg)
  }, [])

  const set = (patch: Partial<AppConfig>): void => setCfg((c) => (c ? { ...c, ...patch } : c))

  const save = async (): Promise<void> => {
    if (!cfg) return
    if (!cfg.projectsDir.trim()) {
      onError('Informe a pasta de projetos.')
      return
    }
    setBusy(true)
    try {
      await window.fleet.setConfig(cfg)
      onClose()
    } catch (e) {
      onError((e as Error).message || String(e))
      setBusy(false)
    }
  }

  const field =
    'w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-emerald-500 dark:border-white/10 dark:bg-[#161617] dark:text-slate-100'
  const label = 'mb-1 block text-xs text-slate-500 dark:text-slate-400'

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-6"
      onClick={firstRun ? undefined : onClose}
    >
      {/* dim sólido (sem backdrop-blur): o blur re-rasteriza a tela inteira a cada
          repintura do fundo — caro e engasga a UI quando há um agent rodando atrás. */}
      <div className="animate-fade-in absolute inset-0 bg-black/60 dark:bg-black/70" />
      <div
        className="animate-dialog-in relative w-full max-w-lg rounded-xl border border-slate-300 bg-white p-5 shadow-2xl shadow-black/30 ring-1 ring-black/5 dark:border-white/10 dark:bg-[#1f1f22] dark:shadow-black/50 dark:ring-white/10"
        onClick={(e) => e.stopPropagation()}
        // Isola o teclado dos atalhos globais (Shift+Tab / Ctrl+C) registrados no
        // window pelo AgentDetail, que segue montado por baixo do modal.
        onKeyDown={(e) => e.stopPropagation()}
      >
        {firstRun && (
          <div className="mb-3 rounded-md border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-700 dark:text-emerald-300">
            👋 Bem-vindo ao VersoFleet! Antes de começar, aponte a <strong>pasta dos seus
            repositórios</strong> abaixo.
          </div>
        )}
        <h2 className="mb-1 text-lg font-semibold text-slate-900 dark:text-slate-100">
          {firstRun ? 'Configuração inicial' : 'Configurações'}
        </h2>
        <p className="mb-4 text-xs text-slate-500 dark:text-slate-400">
          Específico desta máquina. Ajuste a pasta onde ficam seus repositórios.
        </p>

        {!cfg ? (
          <p className="text-sm text-slate-500">Carregando…</p>
        ) : (
          <>
            <label className={label}>Pasta de projetos</label>
            <div className="flex gap-2">
              <input
                value={cfg.projectsDir}
                onChange={(e) =>
                  set({ projectsDir: e.target.value, worktreesDir: `${e.target.value}/.worktrees` })
                }
                placeholder="/home/voce/projects"
                className={field}
              />
              <button
                onClick={async () => {
                  const dir = await window.fleet.pickFolder(cfg.projectsDir)
                  if (dir) set({ projectsDir: dir, worktreesDir: `${dir}/.worktrees` })
                }}
                className="shrink-0 rounded-md border border-slate-300 px-3 text-sm text-slate-600 hover:bg-slate-100 dark:border-white/10 dark:text-slate-300 dark:hover:bg-white/10"
              >
                Procurar…
              </button>
            </div>
            <p className="mt-1 text-[11px] text-slate-400 dark:text-slate-500">
              Onde estão os repositórios git (cada subpasta com .git vira um repo selecionável).
            </p>

            <label className={`${label} mt-4`}>Pasta de worktrees</label>
            <input
              value={cfg.worktreesDir}
              onChange={(e) => set({ worktreesDir: e.target.value })}
              className={field}
            />

            <div className="mt-4 grid grid-cols-2 gap-3">
              <div>
                <label className={label}>Modelo padrão</label>
                <select
                  value={cfg.defaultModel}
                  onChange={(e) => set({ defaultModel: e.target.value })}
                  className={field}
                >
                  <option value="sonnet">Sonnet</option>
                  <option value="opus">Opus</option>
                  <option value="haiku">Haiku</option>
                </select>
              </div>
              <div>
                <label className={label}>Máx. tarefas simultâneas</label>
                <input
                  type="number"
                  min={1}
                  max={10}
                  value={cfg.maxParallel}
                  onChange={(e) => set({ maxParallel: Number(e.target.value) || 1 })}
                  className={field}
                />
              </div>
            </div>

            <div className="mt-5 flex justify-end gap-2">
              {!firstRun && (
                <button
                  onClick={onClose}
                  className="rounded-md px-3 py-1.5 text-sm text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-white/10"
                >
                  Cancelar
                </button>
              )}
              <button
                onClick={save}
                disabled={busy}
                className="rounded-md bg-emerald-600 px-4 py-1.5 text-sm font-medium text-white hover:bg-emerald-500 disabled:opacity-50"
              >
                {busy ? 'Salvando…' : firstRun ? 'Começar' : 'Salvar'}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  )
}
