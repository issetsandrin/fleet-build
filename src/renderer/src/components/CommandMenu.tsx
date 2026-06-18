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
    <div className="mb-1 max-h-64 overflow-y-auto rounded-lg border border-slate-200 bg-white py-1 shadow-xl dark:border-slate-700 dark:bg-slate-800">
      {commands.map((c, i) => (
        <button
          key={c.name}
          onMouseDown={(e) => {
            e.preventDefault()
            onPick(c)
          }}
          className={`flex w-full items-baseline gap-2 px-3 py-1.5 text-left text-xs ${
            i === activeIndex
              ? 'bg-emerald-500/15 text-slate-900 dark:text-slate-100'
              : 'text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-700'
          }`}
        >
          <span className="font-mono font-medium text-emerald-600 dark:text-emerald-400">
            /{c.name}
          </span>
          {c.argumentHint && (
            <span className="font-mono text-slate-400 dark:text-slate-500">{c.argumentHint}</span>
          )}
          {c.description && (
            <span className="ml-auto truncate pl-2 text-slate-400 dark:text-slate-500">
              {c.description}
            </span>
          )}
        </button>
      ))}
    </div>
  )
}
