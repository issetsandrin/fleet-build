import { useEffect, useMemo, useState } from 'react'
import type { AgentRun, ChangedFile } from '@shared/types'
import { highlightLine, langFromPath } from '../lib/highlight'
import {
  parseDiff,
  parseDiffUnified,
  type DiffFile,
  type SideLine,
  type UniFile,
  type UniLine
} from '../lib/parseDiff'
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
    return <div className="border-t border-dashed border-slate-200 dark:border-white/10" />
  }
  const bg =
    ln.type === 'add'
      ? 'bg-emerald-500/[0.10] hover:bg-emerald-500/20 dark:bg-emerald-500/12 dark:hover:bg-emerald-500/25'
      : ln.type === 'del'
        ? 'bg-red-500/[0.10] hover:bg-red-500/20 dark:bg-red-500/12 dark:hover:bg-red-500/25'
        : 'hover:bg-slate-500/5 dark:hover:bg-white/5'
  const sign = ln.type === 'add' ? '+' : ln.type === 'del' ? '-' : ' '
  const signColor =
    ln.type === 'add'
      ? 'text-emerald-600 dark:text-emerald-400'
      : ln.type === 'del'
        ? 'text-red-500 dark:text-red-400'
        : 'text-transparent'
  const barColor = ln.type === 'add' ? 'bg-emerald-500/60' : ln.type === 'del' ? 'bg-red-500/60' : 'bg-transparent'
  return (
    <div className={`group flex font-mono text-xs leading-relaxed ${bg}`}>
      <span className="w-11 shrink-0 select-none px-1 text-right text-slate-400 dark:text-slate-600">{ln.oldNo ?? ''}</span>
      <span className="w-11 shrink-0 select-none px-1 text-right text-slate-400 dark:text-slate-600">{ln.newNo ?? ''}</span>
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

/* ───────────── Side-by-side (lado a lado, estilo Bitbucket) ───────────── */

function SidePane({
  no,
  text,
  lang,
  tone
}: {
  no: number | null
  text: string | null
  lang: string | null
  tone: 'add' | 'del' | 'context' | 'empty'
}): JSX.Element {
  const bg =
    tone === 'add'
      ? 'bg-emerald-500/[0.10] dark:bg-emerald-500/12'
      : tone === 'del'
        ? 'bg-red-500/[0.10] dark:bg-red-500/12'
        : tone === 'empty'
          ? 'bg-slate-500/[0.04] dark:bg-white/[0.02]'
          : ''
  const bar =
    tone === 'add' ? 'bg-emerald-500/60' : tone === 'del' ? 'bg-red-500/60' : 'bg-transparent'
  return (
    <div className={`flex min-w-0 flex-1 ${bg}`}>
      <span className="w-11 shrink-0 select-none px-1 text-right text-slate-400 dark:text-slate-600">
        {no ?? ''}
      </span>
      <span className={`w-1.5 shrink-0 ${bar}`} />
      {text === null ? (
        <span className="flex-1" />
      ) : (
        <code
          className="hljs-line min-w-0 flex-1 whitespace-pre-wrap break-all px-2"
          dangerouslySetInnerHTML={{ __html: highlightLine(text, lang) }}
        />
      )}
    </div>
  )
}

function SideRow({ ln, lang }: { ln: SideLine; lang: string | null }): JSX.Element {
  if (ln.type === 'hunk') {
    return <div className="border-t border-dashed border-slate-200 dark:border-white/10" />
  }
  const leftTone = ln.left === null ? 'empty' : ln.type === 'context' ? 'context' : 'del'
  const rightTone = ln.right === null ? 'empty' : ln.type === 'context' ? 'context' : 'add'
  return (
    <div className="flex font-mono text-xs leading-relaxed">
      <SidePane no={ln.leftNo} text={ln.left} lang={lang} tone={leftTone} />
      <span className="w-px shrink-0 bg-slate-200 dark:bg-white/10" />
      <SidePane no={ln.rightNo} text={ln.right} lang={lang} tone={rightTone} />
    </div>
  )
}

function SideContextBlock({ lines, lang }: { lines: SideLine[]; lang: string | null }): JSX.Element {
  const [open, setOpen] = useState(lines.length <= COLLAPSE_THRESHOLD)
  if (open) return <>{lines.map((ln, i) => <SideRow key={i} ln={ln} lang={lang} />)}</>
  return (
    <button
      onClick={() => setOpen(true)}
      className="flex w-full items-center gap-2 bg-slate-500/[0.06] px-3 py-1 text-left font-mono text-[11px] text-slate-400 hover:bg-slate-500/10 dark:text-slate-500"
    >
      <Icon name="chevron-right" size={12} /> {lines.length} linhas não modificadas
    </button>
  )
}

function SideFileDiff({ file }: { file: DiffFile }): JSX.Element {
  const lang = langFromPath(file.path)
  // agrupa contexto longo para poder recolher, como no modo unificado
  const blocks: { kind: 'changes' | 'context'; lines: SideLine[] }[] = []
  for (const ln of file.lines) {
    const kind = ln.type === 'context' ? 'context' : 'changes'
    const last = blocks[blocks.length - 1]
    if (last && last.kind === kind) last.lines.push(ln)
    else blocks.push({ kind, lines: [ln] })
  }
  return (
    <>
      {blocks.map((b, i) =>
        b.kind === 'context' ? (
          <SideContextBlock key={i} lines={b.lines} lang={lang} />
        ) : (
          b.lines.map((ln, j) => <SideRow key={`${i}-${j}`} ln={ln} lang={lang} />)
        )
      )}
    </>
  )
}

export function DiffModal({
  run,
  initialPath,
  onClose
}: {
  run: AgentRun
  initialPath?: string
  onClose: () => void
}): JSX.Element {
  const [diff, setDiff] = useState<string>('')
  const [changed, setChanged] = useState<ChangedFile[]>([])
  const [active, setActive] = useState<string>(initialPath ?? '')
  const [loading, setLoading] = useState(true)
  // modo de visualização do diff: unificado ou lado a lado (persistido global)
  const [view, setView] = useState<'unified' | 'split'>(() => {
    try {
      return localStorage.getItem('fleet:diffview') === 'split' ? 'split' : 'unified'
    } catch {
      return 'unified'
    }
  })
  const setViewPersist = (v: 'unified' | 'split'): void => {
    setView(v)
    try {
      localStorage.setItem('fleet:diffview', v)
    } catch {
      /* ignora */
    }
  }
  // arquivos marcados como "lidos" — persistidos por run (localStorage)
  const [read, setRead] = useState<Set<string>>(new Set())

  useEffect(() => {
    try {
      const raw = localStorage.getItem(`fleet:read:${run.id}`)
      setRead(new Set(raw ? (JSON.parse(raw) as string[]) : []))
    } catch {
      setRead(new Set())
    }
  }, [run.id])

  const toggleRead = (path: string): void => {
    setRead((prev) => {
      const next = new Set(prev)
      if (next.has(path)) next.delete(path)
      else next.add(path)
      try {
        localStorage.setItem(`fleet:read:${run.id}`, JSON.stringify([...next]))
      } catch {
        /* ignora cota/erros de storage */
      }
      return next
    })
  }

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
  const sideFiles = useMemo(() => (view === 'split' ? parseDiff(diff) : []), [diff, view])

  // garante um arquivo selecionado (o clicado, ou o primeiro)
  useEffect(() => {
    if (!files.length) return
    if (!active || !files.some((f) => f.path === active)) {
      setActive(initialPath && files.some((f) => f.path === initialPath) ? initialPath : files[0].path)
    }
  }, [files, active, initialPath])

  const activeFile = files.find((f) => f.path === active)
  const activeSideFile = sideFiles.find((f) => f.path === active)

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
  }

  const readCount = treeFiles.filter((f) => read.has(f.path)).length
  const allRead = treeFiles.length > 0 && readCount === treeFiles.length

  return (
    <div className="animate-fade-in fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-6 dark:bg-black/50" onClick={onClose}>
      <div
        className="animate-dialog-in flex h-[94vh] w-[98vw] flex-col overflow-hidden rounded-xl border border-slate-200 bg-white text-slate-700 shadow-2xl dark:border-white/10 dark:bg-[#1b1b1d] dark:text-slate-200"
        onClick={(e) => e.stopPropagation()}
      >
        {/* header */}
        <div className="flex items-center justify-between gap-3 border-b border-slate-200 px-4 py-3 dark:border-white/5">
          <div className="min-w-0">
            <div className="truncate font-semibold text-slate-900 dark:text-slate-100">{run.title}</div>
            <div className="truncate font-mono text-xs text-slate-500 dark:text-slate-400">
              {run.branch} · {treeFiles.length} arquivo(s)
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            {/* alternância de visualização: unificado | lado a lado */}
            <div className="flex rounded-md bg-slate-100 p-0.5 dark:bg-white/5">
              <button
                onClick={() => setViewPersist('unified')}
                title="Unificado"
                className={`rounded px-2 py-1 text-xs font-medium transition ${
                  view === 'unified'
                    ? 'bg-white text-slate-900 shadow-sm dark:bg-white/10 dark:text-slate-100'
                    : 'text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-200'
                }`}
              >
                Unificado
              </button>
              <button
                onClick={() => setViewPersist('split')}
                title="Lado a lado"
                className={`rounded px-2 py-1 text-xs font-medium transition ${
                  view === 'split'
                    ? 'bg-white text-slate-900 shadow-sm dark:bg-white/10 dark:text-slate-100'
                    : 'text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-200'
                }`}
              >
                Lado a lado
              </button>
            </div>
            {treeFiles.length > 0 && (
              <span
                className={`flex items-center gap-1.5 rounded-md px-2 py-1 text-xs font-medium ${
                  allRead
                    ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                    : 'bg-slate-100 text-slate-500 dark:bg-white/5 dark:text-slate-400'
                }`}
              >
                <Icon name="check" size={13} />
                {readCount} de {treeFiles.length} lidos
              </span>
            )}
            <button
              onClick={onClose}
              className="rounded-md p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-white/10 dark:hover:text-slate-200"
            >
              <Icon name="x" size={16} />
            </button>
          </div>
        </div>

        {/* corpo: navegação | diff unificado */}
        <div className="flex min-h-0 flex-1">
          <aside className="w-96 shrink-0 overflow-y-auto border-r border-slate-200 bg-slate-50 py-2 lg:w-[30rem] xl:w-[34rem] dark:border-white/5 dark:bg-[#161617]">
            {loading ? (
              <p className="px-3 py-6 text-center text-xs text-slate-400">Carregando…</p>
            ) : (
              <FileTree files={treeFiles} onPick={goTo} activePath={active} readPaths={read} />
            )}
          </aside>

          <div className="min-w-0 flex-1 overflow-auto bg-slate-50 p-3 dark:bg-[#161617]">
            {loading ? (
              <p className="p-6 text-center text-sm text-slate-400">Carregando diff…</p>
            ) : files.length === 0 ? (
              <p className="p-6 text-center text-sm text-slate-400">Sem alterações.</p>
            ) : !activeFile ? (
              <p className="p-6 text-center text-sm text-slate-400">
                Selecione um arquivo na árvore.
              </p>
            ) : (
              <div className="overflow-hidden rounded-lg border border-slate-200 bg-white dark:border-white/5 dark:bg-transparent">
                <div className="flex items-center justify-between gap-2 border-b border-slate-200 bg-slate-100 px-3 py-1.5 dark:border-white/5 dark:bg-white/5">
                  <div className="flex min-w-0 items-center gap-2 font-mono text-xs text-slate-700 dark:text-slate-200">
                    <Icon name="diff" size={12} className="shrink-0 text-slate-400" />
                    <span className="truncate">{activeFile.path}</span>
                  </div>
                  {(() => {
                    const isRead = read.has(activeFile.path)
                    return (
                      <button
                        onClick={() => toggleRead(activeFile.path)}
                        className={`flex shrink-0 items-center gap-1.5 rounded-md px-2 py-1 text-xs font-medium transition ${
                          isRead
                            ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                            : 'text-slate-500 hover:bg-slate-200 hover:text-slate-700 dark:text-slate-400 dark:hover:bg-white/10 dark:hover:text-slate-200'
                        }`}
                      >
                        <Icon name="check" size={13} />
                        {isRead ? 'Lido' : 'Marcar como lido'}
                      </button>
                    )
                  })()}
                </div>
                <div key={view} className="animate-tab-in">
                  {view === 'split' && activeSideFile ? (
                    <SideFileDiff file={activeSideFile} />
                  ) : (
                    <FileDiff file={activeFile} />
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
