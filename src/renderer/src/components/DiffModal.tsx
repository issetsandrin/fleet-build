import { useEffect, useMemo, useRef, useState } from 'react'
import type { AgentRun, ChangedFile } from '@shared/types'
import { highlightLine, langFromPath } from '../lib/highlight'
import { parseDiffUnified, type UniFile, type UniLine } from '../lib/parseDiff'
import { FileTree } from './FileTree'
import { Icon } from './Icon'

/** Agrupa runs longos de contexto para poderem ser recolhidos ("N unmodified lines"). */
interface Block {
  kind: 'changes' | 'context'
  lines: UniLine[]
}
function blocksOf(lines: UniLine[]): Block[] {
  const blocks: Block[] = []
  for (const ln of lines) {
    const kind: Block['kind'] = ln.type === 'context' ? 'context' : 'changes'
    const last = blocks[blocks.length - 1]
    if (last && last.kind === kind) last.lines.push(ln)
    else blocks.push({ kind, lines: [ln] })
  }
  return blocks
}

const COLLAPSE_THRESHOLD = 8 // contexto maior que isso começa recolhido

function Row({ ln, lang }: { ln: UniLine; lang: string | null }): JSX.Element {
  if (ln.type === 'hunk') {
    // divisor sutil entre seções (sem mostrar o "@@ ... @@")
    return <div className="border-t border-dashed border-white/10" />
  }
  const bg =
    ln.type === 'add'
      ? 'bg-emerald-500/12 hover:bg-emerald-500/25'
      : ln.type === 'del'
        ? 'bg-red-500/12 hover:bg-red-500/25'
        : 'hover:bg-white/5'
  const sign = ln.type === 'add' ? '+' : ln.type === 'del' ? '-' : ' '
  const signColor = ln.type === 'add' ? 'text-emerald-400' : ln.type === 'del' ? 'text-red-400' : 'text-transparent'
  const barColor = ln.type === 'add' ? 'bg-emerald-500/60' : ln.type === 'del' ? 'bg-red-500/60' : 'bg-transparent'
  return (
    <div className={`group flex font-mono text-xs leading-relaxed ${bg}`}>
      <span className="w-11 shrink-0 select-none px-1 text-right text-slate-600">{ln.oldNo ?? ''}</span>
      <span className="w-11 shrink-0 select-none px-1 text-right text-slate-600">{ln.newNo ?? ''}</span>
      <span className={`w-2 shrink-0 ${barColor}`} />
      <span className={`w-4 shrink-0 select-none text-center ${signColor}`}>{sign}</span>
      <code
        className="hljs-line whitespace-pre-wrap break-all pr-3"
        dangerouslySetInnerHTML={{ __html: highlightLine(ln.text, lang) }}
      />
    </div>
  )
}

/** Bloco de contexto recolhível ("N unmodified lines"). */
function ContextBlock({ lines, lang }: { lines: UniLine[]; lang: string | null }): JSX.Element {
  const [open, setOpen] = useState(lines.length <= COLLAPSE_THRESHOLD)
  if (open) return <>{lines.map((ln, i) => <Row key={i} ln={ln} lang={lang} />)}</>
  return (
    <button
      onClick={() => setOpen(true)}
      className="flex w-full items-center gap-2 bg-slate-500/[0.06] px-3 py-1 text-left font-mono text-[11px] text-slate-400 hover:bg-slate-500/10 dark:text-slate-500"
    >
      <Icon name="chevron-right" size={12} /> {lines.length} linhas não modificadas
    </button>
  )
}

function FileDiff({ file }: { file: UniFile }): JSX.Element {
  const lang = langFromPath(file.path)
  const blocks = blocksOf(file.lines)
  return (
    <>
      {blocks.map((b, i) =>
        b.kind === 'context' ? (
          <ContextBlock key={i} lines={b.lines} lang={lang} />
        ) : (
          b.lines.map((ln, j) => <Row key={`${i}-${j}`} ln={ln} lang={lang} />)
        )
      )}
    </>
  )
}

export function DiffModal({ run, onClose }: { run: AgentRun; onClose: () => void }): JSX.Element {
  const [diff, setDiff] = useState<string>('')
  const [changed, setChanged] = useState<ChangedFile[]>([])
  const [active, setActive] = useState<string>('')
  const [loading, setLoading] = useState(true)
  const fileRefs = useRef<Record<string, HTMLDivElement | null>>({})

  useEffect(() => {
    setLoading(true)
    Promise.all([
      window.fleet.getDiff(run.id),
      typeof window.fleet.getChangedFiles === 'function'
        ? window.fleet.getChangedFiles(run.id)
        : Promise.resolve([])
    ]).then(([d, c]) => {
      setDiff(d)
      setChanged(c)
      setLoading(false)
    })
  }, [run.id])

  const files = useMemo(() => parseDiffUnified(diff), [diff])

  const treeFiles: ChangedFile[] = useMemo(() => {
    if (changed.length) return changed
    return files.map((f) => {
      let add = 0
      let del = 0
      for (const l of f.lines) {
        if (l.type === 'add') add++
        if (l.type === 'del') del++
      }
      return { path: f.path, additions: add, deletions: del, status: 'modified' as const }
    })
  }, [changed, files])

  const goTo = (path: string): void => {
    setActive(path)
    fileRefs.current[path]?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-6" onClick={onClose}>
      <div
        className="flex h-[94vh] w-[98vw] flex-col overflow-hidden rounded-xl border border-white/10 bg-[#1b1b1d] text-slate-200 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* header */}
        <div className="flex items-center justify-between border-b border-white/5 px-4 py-3">
          <div className="min-w-0">
            <div className="truncate font-semibold text-slate-100">{run.title}</div>
            <div className="truncate font-mono text-xs text-slate-400">
              {run.branch} · {treeFiles.length} arquivo(s)
            </div>
          </div>
          <button
            onClick={onClose}
            className="rounded-md p-1.5 text-slate-400 hover:bg-white/10 hover:text-slate-200"
          >
            <Icon name="x" size={16} />
          </button>
        </div>

        {/* corpo: navegação | diff unificado */}
        <div className="flex min-h-0 flex-1">
          <aside className="w-80 shrink-0 overflow-y-auto border-r border-white/5 bg-[#161617] py-2 lg:w-96 xl:w-[26rem]">
            {loading ? (
              <p className="px-3 py-6 text-center text-xs text-slate-400">Carregando…</p>
            ) : (
              <FileTree files={treeFiles} onPick={goTo} activePath={active} />
            )}
          </aside>

          <div className="min-w-0 flex-1 overflow-auto bg-[#161617] p-3">
            {loading ? (
              <p className="p-6 text-center text-sm text-slate-400">Carregando diff…</p>
            ) : files.length === 0 ? (
              <p className="p-6 text-center text-sm text-slate-400">Sem alterações.</p>
            ) : (
              files.map((f) => (
                <div
                  key={f.path}
                  ref={(el) => (fileRefs.current[f.path] = el)}
                  className="mb-4 overflow-hidden rounded-lg border border-white/5"
                >
                  <div className="flex items-center gap-2 border-b border-white/5 bg-white/5 px-3 py-1.5 font-mono text-xs text-slate-200">
                    <Icon name="diff" size={12} className="text-slate-400" />
                    {f.path}
                  </div>
                  <FileDiff file={f} />
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
