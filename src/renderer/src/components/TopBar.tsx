import { Icon } from './Icon'

/** Barra superior fina (estilo Conductor): semáforos macOS + título + ações. */
export function TopBar({
  theme,
  onToggleTheme,
  onOpenSettings
}: {
  theme: 'dark' | 'light'
  onToggleTheme: () => void
  onOpenSettings: () => void
}): JSX.Element {
  return (
    <header className="flex h-9 shrink-0 items-center border-b border-slate-200/70 bg-slate-100/80 px-3 dark:border-white/5 dark:bg-[#1b1b1d]">
      {/* título */}
      <div className="flex flex-1 items-center gap-1.5 text-xs font-medium text-slate-500 dark:text-slate-400">
        <span className="text-emerald-500">◎</span>
        VersoFleet
      </div>

      {/* ações */}
      <div className="flex items-center gap-0.5">
        <button
          onClick={onOpenSettings}
          title="Configurações"
          className="rounded-md p-1.5 text-slate-500 hover:bg-slate-200 dark:text-slate-400 dark:hover:bg-white/10"
        >
          <Icon name="gear" size={15} />
        </button>
        <button
          onClick={onToggleTheme}
          title="Alternar tema"
          className="rounded-md p-1.5 text-slate-500 hover:bg-slate-200 dark:text-slate-400 dark:hover:bg-white/10"
        >
          <Icon name={theme === 'dark' ? 'sun' : 'moon'} size={15} />
        </button>
      </div>
    </header>
  )
}
