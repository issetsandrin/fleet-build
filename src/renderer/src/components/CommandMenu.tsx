import type { SlashCommand } from '@shared/types'

/** Dropdown de autocomplete de slash commands, exibido acima do input. */
export function CommandMenu({
  commands,
  activeIndex,
  onPick
}: {
  commands: SlashCommand[]
  activeIndex: number
  onPick: (cmd: SlashCommand) => void
}): JSX.Element | null {
  if (!commands.length) return null
  return (
    <div className="mb-1.5 max-h-72 overflow-y-auto rounded-xl border border-slate-200 bg-white p-1 shadow-2xl dark:border-white/10 dark:bg-[#1b1b1d]">
      <div className="flex items-center justify-between px-2 pb-1 pt-0.5">
        <span className="text-xs font-semibold uppercase tracking-wide text-slate-400 dark:text-slate-500">
          Comandos
        </span>
        <span className="text-xs tabular-nums text-slate-400 dark:text-slate-500">
          ↑↓ navega · ↵ seleciona
        </span>
      </div>
      {commands.map((c, i) => (
        <button
          key={c.name}
          onMouseDown={(e) => {
            e.preventDefault()
            onPick(c)
          }}
          className={`flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs transition ${
            i === activeIndex
              ? 'bg-zinc-500/10 ring-1 ring-inset ring-zinc-400/30 dark:bg-white/10 dark:ring-white/15'
              : 'hover:bg-slate-100 dark:hover:bg-white/5'
          }`}
        >
          <span className="shrink-0 font-mono font-medium text-zinc-700 dark:text-zinc-200">
            /{c.name}
          </span>
          {c.argumentHint && (
            <span className="shrink-0 font-mono text-slate-400 dark:text-slate-500">
              {c.argumentHint}
            </span>
          )}
          {c.description && (
            <span className="ml-auto truncate pl-3 text-slate-400 dark:text-slate-500">
              {c.description}
            </span>
          )}
        </button>
      ))}
    </div>
  )
}
