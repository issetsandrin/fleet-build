import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useVirtualizer } from '@tanstack/react-virtual'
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

// Fonte de código do diff: "Atlassian Mono" (a mono do Bitbucket, empacotada no app
// via @font-face) como primária — renderiza idêntica em qualquer SO; a stack do
// Bitbucket fica como fallback. Aplicada via `style` porque o reset do Tailwind
// define font-family em `code` e venceria a classe.
const CODE_FONT =
  '"Atlassian Mono",var(--ds-font-family-code,ui-monospace,"SFMono-Medium","SF Mono","Segoe UI Mono","Roboto Mono","Ubuntu Mono",Menlo,Consolas)'

// Alturas FIXAS por tipo de item: com altura fixa + sem quebra de linha, a lista
// virtualizada dispensa medição dinâmica (ResizeObserver por linha) — o que travava
// o scroll. As linhas longas rolam na horizontal (como GitHub/VS Code).
const LINE_H = 20 // h-5 — linha de código (uma linha, sem wrap)
const COLLAPSED_H = 24 // h-6 — botão "N linhas não modificadas"
const HUNK_H = 13 // divisor entre seções

const Row = memo(function Row({ ln, lang }: { ln: UniLine; lang: string | null }): JSX.Element {
  if (ln.type === 'hunk') {
    // divisor sutil entre seções (sem mostrar o "@@ ... @@")
    return (
      <div className="flex items-center" style={{ height: HUNK_H }}>
        <div className="w-full border-t border-dashed border-slate-200 dark:border-white/10" />
      </div>
    )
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
    <div className={`group flex h-5 text-xs leading-5 ${bg}`} style={{ fontFamily: CODE_FONT }}>
      <span className="w-11 shrink-0 select-none px-1 text-right text-slate-400 dark:text-slate-600">{ln.oldNo ?? ''}</span>
      <span className="w-11 shrink-0 select-none px-1 text-right text-slate-400 dark:text-slate-600">{ln.newNo ?? ''}</span>
      <span className={`w-2 shrink-0 ${barColor}`} />
      <span className={`w-4 shrink-0 select-none text-center ${signColor}`}>{sign}</span>
      <code
        className="hljs-line whitespace-pre pr-3"
        style={{ fontFamily: CODE_FONT }}
        dangerouslySetInnerHTML={{ __html: highlightLine(ln.text, lang) }}
      />
    </div>
  )
})

/** Botão de contexto recolhido ("N linhas não modificadas"). */
function CollapsedRow({ count, onExpand }: { count: number; onExpand: () => void }): JSX.Element {
  return (
    <button
      onClick={onExpand}
      className="flex w-full items-center gap-2 bg-slate-500/[0.06] px-3 text-left font-mono text-[11px] text-slate-400 hover:bg-slate-500/10 dark:text-slate-500"
      style={{ height: COLLAPSED_H }}
    >
      <Icon name="chevron-right" size={12} /> {count} linhas não modificadas
    </button>
  )
}

/* ─── modelo "achatado" p/ virtualização (preserva o recolhimento de contexto) ─── */

type UniRowItem =
  | { type: 'line'; ln: UniLine }
  | { type: 'collapsed'; lines: UniLine[]; blockId: string }

/** Achata as linhas em itens virtualizáveis; blocos de contexto longos viram um
 *  único item recolhido (até serem expandidos via `expanded`). */
function flattenUni(lines: UniLine[], expanded: Set<string>): UniRowItem[] {
  const out: UniRowItem[] = []
  blocksOf(lines).forEach((b, bi) => {
    const blockId = `b${bi}`
    if (b.kind === 'context' && b.lines.length > COLLAPSE_THRESHOLD && !expanded.has(blockId)) {
      out.push({ type: 'collapsed', lines: b.lines, blockId })
    } else {
      for (const ln of b.lines) out.push({ type: 'line', ln })
    }
  })
  return out
}

/** Altura exata de um item da lista unificada (casa com o render → sem medição). */
function uniItemHeight(it: UniRowItem): number {
  if (it.type === 'collapsed') return COLLAPSED_H
  return it.ln.type === 'hunk' ? HUNK_H : LINE_H
}

const ric: (cb: () => void) => number =
  (window as unknown as { requestIdleCallback?: (cb: () => void) => number }).requestIdleCallback ??
  ((cb) => window.setTimeout(cb, 0))
const cic: (h: number) => void =
  (window as unknown as { cancelIdleCallback?: (h: number) => void }).cancelIdleCallback ??
  ((h) => window.clearTimeout(h))

/**
 * Pré-aquece o cache de highlight em segundo plano (lotes em idle). Sem isso, o
 * PRIMEIRO scroll de um arquivo destaca cada linha ao montá-la (lag); aqui as
 * linhas já chegam destacadas no cache. Não bloqueia a abertura nem o scroll
 * (requestIdleCallback cede prioridade à rolagem) e é cancelável ao trocar de arquivo.
 */
function scheduleWarm(texts: string[], lang: string | null): () => void {
  let cancelled = false
  let i = 0
  let handle = ric(function tick() {
    if (cancelled) return
    const end = Math.min(i + 300, texts.length)
    for (; i < end; i++) highlightLine(texts[i], lang)
    if (i < texts.length) handle = ric(tick)
  })
  return () => {
    cancelled = true
    cic(handle)
  }
}

function UnifiedDiff({
  file,
  expanded,
  onExpand
}: {
  file: UniFile
  expanded: Set<string>
  onExpand: (id: string) => void
}): JSX.Element {
  const lang = useMemo(() => langFromPath(file.path), [file.path])
  const items = useMemo(() => flattenUni(file.lines, expanded), [file.lines, expanded])
  // pré-aquece o highlight de todas as linhas em segundo plano (scroll fluido já no 1º passe)
  useEffect(() => {
    const texts = file.lines.filter((l) => l.type !== 'hunk').map((l) => l.text)
    return scheduleWarm(texts, lang)
  }, [file.lines, lang])
  const scrollRef = useRef<HTMLDivElement>(null)
  // altura EXATA por item → sem measureElement (a medição dinâmica era o que travava
  // o scroll). Linhas longas não quebram e rolam na horizontal.
  const virt = useVirtualizer({
    count: items.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: (index) => uniItemHeight(items[index]),
    overscan: 16
  })
  return (
    <div ref={scrollRef} className="min-h-0 flex-1 overflow-auto">
      <div style={{ height: virt.getTotalSize(), minWidth: '100%', position: 'relative' }}>
        {virt.getVirtualItems().map((vi) => {
          const it = items[vi.index]
          return (
            <div
              key={vi.key}
              style={{
                position: 'absolute',
                top: 0,
                left: 0,
                width: 'max-content',
                minWidth: '100%',
                height: vi.size,
                transform: `translateY(${vi.start}px)`
              }}
            >
              {it.type === 'collapsed' ? (
                <CollapsedRow count={it.lines.length} onExpand={() => onExpand(it.blockId)} />
              ) : (
                <Row ln={it.ln} lang={lang} />
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
}

/* ───────────── Side-by-side (lado a lado, estilo Bitbucket) ───────────── */

const SidePane = memo(function SidePane({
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
    <div className={`flex min-w-0 flex-1 overflow-hidden ${bg}`}>
      <span className="w-11 shrink-0 select-none px-1 text-right text-slate-400 dark:text-slate-600">
        {no ?? ''}
      </span>
      <span className={`w-1.5 shrink-0 ${bar}`} />
      {text === null ? (
        <span className="flex-1" />
      ) : (
        // sem quebra: linhas longas recortam na coluna (altura fixa); título no hover
        <code
          title={text}
          className="hljs-line min-w-0 flex-1 overflow-hidden whitespace-pre px-2"
          style={{ fontFamily: CODE_FONT }}
          dangerouslySetInnerHTML={{ __html: highlightLine(text, lang) }}
        />
      )}
    </div>
  )
})

const SideRow = memo(function SideRow({ ln, lang }: { ln: SideLine; lang: string | null }): JSX.Element {
  if (ln.type === 'hunk') {
    return (
      <div className="flex items-center" style={{ height: HUNK_H }}>
        <div className="w-full border-t border-dashed border-slate-200 dark:border-white/10" />
      </div>
    )
  }
  const leftTone = ln.left === null ? 'empty' : ln.type === 'context' ? 'context' : 'del'
  const rightTone = ln.right === null ? 'empty' : ln.type === 'context' ? 'context' : 'add'
  return (
    <div className="flex h-5 text-xs leading-5" style={{ fontFamily: CODE_FONT }}>
      <SidePane no={ln.leftNo} text={ln.left} lang={lang} tone={leftTone} />
      <span className="w-px shrink-0 bg-slate-200 dark:bg-white/10" />
      <SidePane no={ln.rightNo} text={ln.right} lang={lang} tone={rightTone} />
    </div>
  )
})

type SideRowItem =
  | { type: 'line'; ln: SideLine }
  | { type: 'collapsed'; lines: SideLine[]; blockId: string }

/** Altura exata de um item da lista lado a lado (casa com o render → sem medição). */
function sideItemHeight(it: SideRowItem): number {
  if (it.type === 'collapsed') return COLLAPSED_H
  return it.ln.type === 'hunk' ? HUNK_H : LINE_H
}

function flattenSide(lines: SideLine[], expanded: Set<string>): SideRowItem[] {
  const blocks: { kind: 'changes' | 'context'; lines: SideLine[] }[] = []
  for (const ln of lines) {
    const kind = ln.type === 'context' ? 'context' : 'changes'
    const last = blocks[blocks.length - 1]
    if (last && last.kind === kind) last.lines.push(ln)
    else blocks.push({ kind, lines: [ln] })
  }
  const out: SideRowItem[] = []
  blocks.forEach((b, bi) => {
    const blockId = `b${bi}`
    if (b.kind === 'context' && b.lines.length > COLLAPSE_THRESHOLD && !expanded.has(blockId)) {
      out.push({ type: 'collapsed', lines: b.lines, blockId })
    } else {
      for (const ln of b.lines) out.push({ type: 'line', ln })
    }
  })
  return out
}

function SplitDiff({
  file,
  expanded,
  onExpand
}: {
  file: DiffFile
  expanded: Set<string>
  onExpand: (id: string) => void
}): JSX.Element {
  const lang = useMemo(() => langFromPath(file.path), [file.path])
  const items = useMemo(() => flattenSide(file.lines, expanded), [file.lines, expanded])
  // pré-aquece o highlight (ambos os lados) em segundo plano
  useEffect(() => {
    const texts: string[] = []
    for (const ln of file.lines) {
      if (ln.left != null) texts.push(ln.left)
      if (ln.right != null) texts.push(ln.right)
    }
    return scheduleWarm(texts, lang)
  }, [file.lines, lang])
  const scrollRef = useRef<HTMLDivElement>(null)
  // altura EXATA por item → sem measureElement (acaba com o travamento no scroll)
  const virt = useVirtualizer({
    count: items.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: (index) => sideItemHeight(items[index]),
    overscan: 16
  })
  return (
    <div ref={scrollRef} className="min-h-0 flex-1 overflow-auto">
      <div style={{ height: virt.getTotalSize(), width: '100%', position: 'relative' }}>
        {virt.getVirtualItems().map((vi) => {
          const it = items[vi.index]
          return (
            <div
              key={vi.key}
              style={{
                position: 'absolute',
                top: 0,
                left: 0,
                width: '100%',
                height: vi.size,
                transform: `translateY(${vi.start}px)`
              }}
            >
              {it.type === 'collapsed' ? (
                <CollapsedRow count={it.lines.length} onExpand={() => onExpand(it.blockId)} />
              ) : (
                <SideRow ln={it.ln} lang={lang} />
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
}

export function DiffModal({
  run,
  initialPath,
  commit,
  onClose
}: {
  run: AgentRun
  initialPath?: string
  commit?: { hash: string; subject: string }
  onClose: () => void
}): JSX.Element {
  // chave de "lidos" isolada por commit, para não misturar com o diff acumulado
  const readKey = commit ? `fleet:read:${run.id}:${commit.hash}` : `fleet:read:${run.id}`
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
      const raw = localStorage.getItem(readKey)
      setRead(new Set(raw ? (JSON.parse(raw) as string[]) : []))
    } catch {
      setRead(new Set())
    }
  }, [readKey])

  const toggleRead = (path: string): void => {
    setRead((prev) => {
      const next = new Set(prev)
      if (next.has(path)) next.delete(path)
      else next.add(path)
      try {
        localStorage.setItem(readKey, JSON.stringify([...next]))
      } catch {
        /* ignora cota/erros de storage */
      }
      return next
    })
  }

  useEffect(() => {
    setLoading(true)
    const diffP = commit
      ? window.fleet.getCommitDiff(run.id, commit.hash)
      : window.fleet.getDiff(run.id)
    const filesP = commit
      ? window.fleet.getCommitFiles(run.id, commit.hash)
      : typeof window.fleet.getChangedFiles === 'function'
        ? window.fleet.getChangedFiles(run.id)
        : Promise.resolve([])
    Promise.all([diffP, filesP]).then(([d, c]) => {
      setDiff(d)
      setChanged(c)
      setLoading(false)
    })
  }, [run.id, commit?.hash])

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

  // Recolhimento de contexto elevado p/ o modal (o item virtualizado é efêmero,
  // então o estado não pode morar nele). Reseta ao trocar de arquivo/visão.
  const [expanded, setExpanded] = useState<Set<string>>(new Set())
  useEffect(() => setExpanded(new Set()), [active, view, diff])
  const onExpand = useCallback(
    (id: string) => setExpanded((prev) => new Set(prev).add(id)),
    []
  )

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
    <div className="fixed inset-0 z-50 flex items-center justify-center p-6" onClick={onClose}>
      {/* sem dim de fundo: o modal de changes ocupa quase a tela toda e se destaca
          pela própria sombra/borda — o escurecimento atrás foi removido a pedido. */}
      <div
        className="animate-dialog-in relative flex h-[86vh] w-[90vw] flex-col overflow-hidden rounded-xl border border-slate-200 bg-white text-slate-700 shadow-2xl shadow-black/30 ring-1 ring-black/5 dark:border-white/10 dark:bg-[#1b1b1d] dark:text-slate-200 dark:shadow-black/50 dark:ring-white/10"
        onClick={(e) => e.stopPropagation()}
      >
        {/* header */}
        <div className="flex items-center justify-between gap-3 border-b border-slate-200 px-4 py-3 dark:border-white/5">
          <div className="min-w-0">
            <div className="truncate font-semibold text-slate-900 dark:text-slate-100">
              {commit ? commit.subject : run.title}
            </div>
            <div className="truncate font-mono text-xs text-slate-500 dark:text-slate-400">
              {commit
                ? `commit ${commit.hash.slice(0, 7)} · ${treeFiles.length} arquivo(s)`
                : `${run.branch} · ${treeFiles.length} arquivo(s)`}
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
          <aside className="w-72 shrink-0 overflow-y-auto border-r border-slate-200 bg-slate-50 py-2 lg:w-80 xl:w-96 dark:border-white/5 dark:bg-[#161617]">
            {loading ? (
              <p className="px-3 py-6 text-center text-xs text-slate-400">Carregando…</p>
            ) : (
              <FileTree files={treeFiles} onPick={goTo} activePath={active} readPaths={read} />
            )}
          </aside>

          <div className="flex min-h-0 min-w-0 flex-1 flex-col bg-slate-50 p-3 dark:bg-[#161617]">
            {loading ? (
              <p className="p-6 text-center text-sm text-slate-400">Carregando diff…</p>
            ) : files.length === 0 ? (
              <p className="p-6 text-center text-sm text-slate-400">Sem alterações.</p>
            ) : !activeFile ? (
              <p className="p-6 text-center text-sm text-slate-400">
                Selecione um arquivo na árvore.
              </p>
            ) : (
              <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-lg border border-slate-200 bg-white dark:border-white/5 dark:bg-transparent">
                <div className="flex shrink-0 items-center justify-between gap-2 border-b border-slate-200 bg-slate-100 px-3 py-1.5 dark:border-white/5 dark:bg-white/5">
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
                <div key={view} className="animate-tab-in flex min-h-0 flex-1 flex-col">
                  {view === 'split' && activeSideFile ? (
                    <SplitDiff file={activeSideFile} expanded={expanded} onExpand={onExpand} />
                  ) : (
                    <UnifiedDiff file={activeFile} expanded={expanded} onExpand={onExpand} />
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
