import { memo, useEffect, useLayoutEffect, useRef, useState } from 'react'
import ReactMarkdown, { type Components } from 'react-markdown'
import remarkGfm from 'remark-gfm'
import type { ActivityEntry, AgentStatus } from '@shared/types'
import { Icon, type IconName } from './Icon'

function time(ts: number): string {
  return new Date(ts).toLocaleTimeString('pt-BR', { hour12: false })
}

/**
 * Preserva as quebras de linha simples do texto escrito pelo usuário ao renderizar
 * como markdown (o markdown padrão colapsa um \n solto). Adiciona hard breaks fora
 * de blocos de código cercados (```), mantendo parágrafos (linhas em branco) intactos.
 */
function withHardBreaks(src: string): string {
  let inFence = false
  return src
    .split('\n')
    .map((line) => {
      if (/^\s*```/.test(line)) {
        inFence = !inFence
        return line
      }
      if (inFence || line.trim() === '') return line
      return line.replace(/\s+$/, '') + '  '
    })
    .join('\n')
}

// Markdown de conversa — legível como documento (sans), claro/escuro, compacto.
const CHAT_MD: Components = {
  p: ({ node, ...p }) => <p className="my-2 leading-relaxed first:mt-0 last:mb-0" {...p} />,
  strong: ({ node, ...p }) => (
    <strong className="font-semibold text-slate-900 dark:text-slate-100" {...p} />
  ),
  em: ({ node, ...p }) => <em className="italic" {...p} />,
  ul: ({ node, ...p }) => <ul className="my-2 ml-5 list-disc space-y-1 marker:text-slate-400" {...p} />,
  ol: ({ node, ...p }) => (
    <ol className="my-2 ml-5 list-decimal space-y-1 marker:text-slate-400" {...p} />
  ),
  li: ({ node, ...p }) => <li className="pl-0.5" {...p} />,
  h1: ({ node, ...p }) => (
    <h1 className="mb-1.5 mt-3 text-base font-bold text-slate-900 first:mt-0 dark:text-slate-100" {...p} />
  ),
  h2: ({ node, ...p }) => (
    <h2 className="mb-1.5 mt-3 text-[15px] font-semibold text-slate-900 first:mt-0 dark:text-slate-100" {...p} />
  ),
  h3: ({ node, ...p }) => (
    <h3 className="mb-1 mt-2.5 text-sm font-semibold text-slate-900 first:mt-0 dark:text-slate-100" {...p} />
  ),
  a: ({ node, ...p }) => (
    <a
      className="font-medium text-emerald-600 underline decoration-emerald-500/40 hover:text-emerald-500 dark:text-emerald-400"
      target="_blank"
      rel="noreferrer"
      {...p}
    />
  ),
  blockquote: ({ node, ...p }) => (
    <blockquote
      className="my-2 border-l-2 border-emerald-500/40 pl-3 italic text-slate-500 dark:text-slate-400"
      {...p}
    />
  ),
  hr: () => <hr className="my-3 border-slate-200 dark:border-white/10" />,
  code: ({ node, className, children, ...rest }) => {
    const inline = !String(className || '').includes('language-')
    return inline ? (
      <code
        className="rounded bg-slate-100 px-1 py-0.5 font-mono text-[12px] text-rose-600 dark:bg-white/10 dark:text-rose-300"
        {...rest}
      >
        {children}
      </code>
    ) : (
      <code className={`font-mono text-[12px] ${className ?? ''}`} {...rest}>
        {children}
      </code>
    )
  },
  pre: ({ node, ...p }) => (
    <pre
      className="my-2.5 overflow-x-auto rounded-lg border border-slate-200 bg-slate-50 p-3 text-slate-800 dark:border-white/10 dark:bg-black/30 dark:text-slate-200"
      {...p}
    />
  ),
  table: ({ node, ...p }) => (
    <div className="my-2.5 overflow-x-auto">
      <table className="w-full border-collapse text-left" {...p} />
    </div>
  ),
  th: ({ node, ...p }) => (
    <th
      className="border border-slate-200 bg-slate-100 px-2 py-1 text-xs font-semibold dark:border-white/10 dark:bg-white/5"
      {...p}
    />
  ),
  td: ({ node, ...p }) => (
    <td className="border border-slate-200 px-2 py-1 text-xs dark:border-white/10" {...p} />
  )
}

// Tradução do rótulo de ferramenta "Name(arg)" -> ícone + verbo amigável + alvo.
const TOOL_VERB: Record<string, { icon: IconName; verb: string }> = {
  Read: { icon: 'file', verb: 'Leu' },
  Edit: { icon: 'pencil', verb: 'Editou' },
  Write: { icon: 'pencil', verb: 'Escreveu' },
  NotebookEdit: { icon: 'pencil', verb: 'Editou' },
  Bash: { icon: 'terminal', verb: 'Executou' },
  Grep: { icon: 'search', verb: 'Buscou' },
  Glob: { icon: 'search', verb: 'Buscou' },
  Task: { icon: 'play', verb: 'Subtarefa' }
}

function parseTool(label: string): { icon: IconName; verb: string; arg: string } {
  const m = /^([A-Za-z]+)\((.*)\)$/s.exec(label)
  const name = m ? m[1] : label
  const arg = m ? m[2] : ''
  const meta = TOOL_VERB[name] || { icon: 'circle' as IconName, verb: name }
  return { icon: meta.icon, verb: meta.verb, arg }
}

/** Coluna de gutter (ícone) + conteúdo — dá a cara de chat alinhado. */
function Row({
  icon,
  tone = 'slate',
  children,
  small,
  indent
}: {
  icon?: IconName | null
  tone?: 'emerald' | 'sky' | 'slate' | 'rose'
  children: React.ReactNode
  small?: boolean
  // desloca a linha um nível à direita — usado nas ações (tool/output/result) para
  // ficarem visualmente "abaixo" das mensagens do assistant.
  indent?: boolean
}): JSX.Element {
  const toneCls = {
    emerald: 'text-emerald-500 dark:text-emerald-400',
    sky: 'text-sky-500 dark:text-sky-400',
    slate: 'text-slate-400 dark:text-slate-500',
    rose: 'text-rose-500 dark:text-rose-400'
  }[tone]
  return (
    <div className={`flex gap-3 ${indent ? 'pl-5' : ''}`}>
      <div className={`flex w-5 shrink-0 justify-center ${small ? 'pt-1' : 'pt-0.5'} ${toneCls}`}>
        {icon ? <Icon name={icon} size={small ? 13 : 15} /> : null}
      </div>
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  )
}

/** Saída de ferramenta — recolhida por padrão; expande para ver o detalhe. */
function OutputRow({ text }: { text: string }): JSX.Element {
  const [open, setOpen] = useState(false)
  const lines = text.split('\n')
  const first = (lines.find((l) => l.trim()) ?? lines[0] ?? '').trim()
  const extra = lines.filter((l) => l.trim()).length - 1
  const collapsible = extra > 0 || first.length > 140

  return (
    // pl-5 acompanha a indentação da linha de tool; ml-8 mantém a saída sob o conteúdo dela
    <div className="ml-8 mt-0.5 pl-5">
      {collapsible ? (
        <>
          <button
            onClick={() => setOpen((o) => !o)}
            className="flex max-w-full items-center gap-1.5 text-[12px] text-slate-400 transition hover:text-slate-600 dark:text-slate-500 dark:hover:text-slate-300"
          >
            <Icon
              name="chevron-right"
              size={11}
              className={`shrink-0 transition ${open ? 'rotate-90' : ''}`}
            />
            {open ? (
              <span>ocultar saída</span>
            ) : (
              <span className="truncate font-mono">
                {first || 'ver saída'}
                {extra > 0 && (
                  <span className="ml-1.5 not-italic text-slate-400 dark:text-slate-600">
                    +{extra} linha{extra === 1 ? '' : 's'}
                  </span>
                )}
              </span>
            )}
          </button>
          {open && (
            <pre className="mt-1 max-h-72 overflow-auto whitespace-pre-wrap break-words rounded-md border border-slate-200 bg-slate-50 p-2.5 font-mono text-[12px] leading-relaxed text-slate-600 dark:border-white/10 dark:bg-black/30 dark:text-slate-400">
              {text}
            </pre>
          )}
        </>
      ) : (
        <div className="truncate font-mono text-[12px] text-slate-400 dark:text-slate-500">{first}</div>
      )}
    </div>
  )
}

/** Raciocínio do agent — recolhido por padrão (ruído interno). */
function ThinkingRow({ text }: { text: string }): JSX.Element {
  const [open, setOpen] = useState(false)
  return (
    <Row icon="sparkle" tone="slate" small>
      <button
        onClick={() => setOpen((o) => !o)}
        className="flex items-center gap-1.5 text-[12px] italic text-slate-400 transition hover:text-slate-600 dark:text-slate-500 dark:hover:text-slate-300"
      >
        <span>{open ? 'Raciocínio' : 'Raciocínio…'}</span>
        <Icon name="chevron-right" size={11} className={`transition ${open ? 'rotate-90' : ''}`} />
      </button>
      {open && (
        <div className="mt-1 whitespace-pre-wrap break-words text-[12px] italic leading-relaxed text-slate-400 dark:text-slate-500">
          {text}
        </div>
      )}
    </Row>
  )
}

/**
 * Renderiza uma entrada do stream do agent no estilo de conversa.
 * Memoizado: as entradas de atividade são imutáveis (mesma referência entre
 * renders), então cada linha — e o parse de markdown, que é caro — só roda UMA
 * vez. Sem isso, o Terminal re-parseava todas as linhas a cada token do streaming.
 */
const Line = memo(function Line({ e }: { e: ActivityEntry }): JSX.Element {
  switch (e.kind) {
    case 'prompt':
      return (
        <div className="my-3 rounded-xl border border-emerald-500/20 bg-emerald-500/[0.06] px-3.5 py-2.5">
          <div className="mb-1 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-emerald-600 dark:text-emerald-400">
            <Icon name="user" size={12} /> Você
          </div>
          <div className="break-words text-[13px] text-slate-700 dark:text-slate-200">
            <ReactMarkdown remarkPlugins={[remarkGfm]} components={CHAT_MD}>
              {withHardBreaks(e.text)}
            </ReactMarkdown>
          </div>
        </div>
      )
    case 'plan':
      return (
        <div className="my-3 flex items-center gap-2.5 rounded-xl border border-emerald-500/25 bg-emerald-500/[0.08] px-3.5 py-2.5">
          <Icon name="rocket" size={17} className="shrink-0 text-emerald-500 dark:text-emerald-400" />
          <span className="text-[13px] font-medium text-emerald-700 dark:text-emerald-300">
            {e.text}
          </span>
        </div>
      )
    case 'thinking':
      return <ThinkingRow text={e.text} />
    case 'assistant':
      return (
        <Row icon="sparkle" tone="emerald">
          <div className="break-words text-[13px] text-slate-700 dark:text-slate-300">
            <ReactMarkdown remarkPlugins={[remarkGfm]} components={CHAT_MD}>
              {withHardBreaks(e.text)}
            </ReactMarkdown>
          </div>
        </Row>
      )
    case 'tool': {
      const { icon, verb, arg } = parseTool(e.text)
      return (
        <Row icon={icon} tone="sky" small indent>
          <div className="break-words text-[12px] leading-5">
            <span className="font-medium text-slate-600 dark:text-slate-300">{verb}</span>
            {arg && <span className="ml-1.5 font-mono text-slate-500 dark:text-slate-400">{arg}</span>}
          </div>
        </Row>
      )
    }
    case 'output':
      return <OutputRow text={e.text} />
    case 'result':
      return (
        <Row icon="check-circle" tone="emerald" small indent>
          <span className="text-[12px] text-emerald-600 dark:text-emerald-400/90">{e.text}</span>
        </Row>
      )
    case 'error':
      return (
        <Row icon="x" tone="rose" small indent>
          <span className="whitespace-pre-wrap break-words text-[12px] text-rose-600 dark:text-rose-300">
            {e.text}
          </span>
        </Row>
      )
    default:
      return (
        <Row icon={null} tone="slate" small indent>
          <span className="text-[12px] text-slate-400 dark:text-slate-500">{e.text}</span>
        </Row>
      )
  }
})

const SPINNER = ['⠋', '⠙', '⠹', '⠸', '⠼', '⠴', '⠦', '⠧', '⠇', '⠏']

/**
 * Indicador "vivo" (spinner + ação atual + cronômetro). O timer de animação vive
 * AQUI, isolado: antes ele estava no Terminal e re-renderizava toda a árvore de
 * linhas ~8x/s. Agora só este componentezinho re-renderiza no pulso.
 */
const RunningIndicator = memo(function RunningIndicator({
  currentActivity,
  lastTs
}: {
  currentActivity?: string
  lastTs: number
}): JSX.Element {
  const [tick, setTick] = useState(0)
  useEffect(() => {
    const t = setInterval(() => setTick((n) => n + 1), 250)
    return () => clearInterval(t)
  }, [])
  const frame = SPINNER[tick % SPINNER.length]
  const idleSecs = Math.floor((Date.now() - lastTs) / 1000)
  return (
    <Row icon={null} tone="sky" small>
      <div className="animate-fade-in flex items-center gap-2 text-[12px] text-slate-500 dark:text-slate-400">
        <span className="select-none text-sky-500 dark:text-sky-400">{frame}</span>
        <span className="truncate">{currentActivity || 'trabalhando…'}</span>
        <span className="tabular-nums text-slate-400 dark:text-slate-600">· {idleSecs}s</span>
      </div>
    </Row>
  )
})

const WINDOW = 200 // entradas visíveis por padrão (as mais recentes); as antigas ficam ocultas
const LOAD_STEP = 200 // quantas entradas a mais a cada "carregar mais"

export function Terminal({
  activity,
  status,
  streaming,
  currentActivity,
  runId
}: {
  activity: ActivityEntry[]
  status: AgentStatus
  streaming?: { kind: 'assistant' | 'thinking'; text: string }
  currentActivity?: string
  runId?: string
}): JSX.Element {
  const boxRef = useRef<HTMLDivElement>(null)
  const [stick, setStick] = useState(true)
  // janela visível: renderiza apenas a partir de `startIndex` (otimiza conversas longas)
  const [startIndex, setStartIndex] = useState(() => Math.max(0, activity.length - WINDOW))
  const [atTop, setAtTop] = useState(false)
  // guarda a métrica de scroll antes de "carregar mais" p/ preservar a posição visual
  const restoreRef = useRef<{ top: number; height: number } | null>(null)
  const running = status === 'running' || status === 'starting'

  const onScroll = (): void => {
    const el = boxRef.current
    if (!el) return
    const dist = el.scrollHeight - el.scrollTop - el.clientHeight
    setStick(dist < 40)
    setAtTop(el.scrollTop < 40)
  }

  // Auto-scroll só quando "grudado" no fim — senão respeita a rolagem do usuário.
  useEffect(() => {
    if (stick && boxRef.current) {
      boxRef.current.scrollTop = boxRef.current.scrollHeight
    }
  }, [activity.length, stick, streaming?.text])

  // Janela deslizante: enquanto grudado no fim, mantém só as últimas WINDOW entradas
  // (descarta as antigas da renderização). Ao ler o histórico (stick=false) a janela
  // fica congelada, então novas entradas no fim não deslocam o que o usuário vê.
  useEffect(() => {
    if (stick) setStartIndex(Math.max(0, activity.length - WINDOW))
  }, [activity.length, stick])

  // Troca de tarefa: volta a janela ao fim e oculta o "carregar mais".
  useEffect(() => {
    setStartIndex(Math.max(0, activity.length - WINDOW))
    setStick(true)
    setAtTop(false)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [runId])

  // Após "carregar mais", repõe a posição de scroll para a mesma linha (sem pulo).
  useLayoutEffect(() => {
    const r = restoreRef.current
    const el = boxRef.current
    if (r && el) {
      el.scrollTop = r.top + (el.scrollHeight - r.height)
      if (el.scrollTop > 40) setAtTop(false)
      restoreRef.current = null
    }
  }, [startIndex])

  const hasMore = startIndex > 0
  const loadMore = (): void => {
    const el = boxRef.current
    if (el) restoreRef.current = { top: el.scrollTop, height: el.scrollHeight }
    setStartIndex((s) => Math.max(0, s - LOAD_STEP))
  }

  const lastTs = activity.length ? activity[activity.length - 1].ts : Date.now()

  const jumpToBottom = (): void => {
    const el = boxRef.current
    if (el) el.scrollTop = el.scrollHeight
    setStick(true)
  }

  return (
    <div className="relative min-h-0 flex-1">
      <div
        ref={boxRef}
        onScroll={onScroll}
        className="h-full overflow-y-auto rounded-xl border border-slate-200 bg-white px-4 py-3 font-sans text-[13px] leading-relaxed text-slate-700 dark:border-white/5 dark:bg-[#161617] dark:text-slate-300"
      >
        {activity.length === 0 && !streaming?.text && (
          <div className="flex h-full flex-col items-center justify-center gap-2 text-center text-slate-400 dark:text-slate-600">
            <Icon name="sparkle" size={24} className="opacity-50" />
            <span className="text-sm">
              {running ? 'Aguardando a tarefa…' : 'Sem conversa registrada para esta tarefa.'}
            </span>
          </div>
        )}
        {activity.slice(startIndex).map((e, i) => {
          const idx = startIndex + i
          return (
            <div key={`${e.ts}-${idx}`} className="group/line animate-line-in" title={time(e.ts)}>
              <Line e={e} />
            </div>
          )
        })}

        {/* texto sendo gerado AGORA (streaming token-a-token) + cursor */}
        {streaming?.text &&
          (streaming.kind === 'thinking' ? (
            <Row icon="sparkle" tone="slate" small>
              <div className="animate-fade-in whitespace-pre-wrap break-words text-[12px] italic leading-relaxed text-slate-400 dark:text-slate-500">
                {streaming.text}
                <span className="ml-px inline-block animate-pulse-soft">▍</span>
              </div>
            </Row>
          ) : (
            <Row icon="sparkle" tone="emerald">
              <div className="animate-fade-in whitespace-pre-wrap break-words text-[13px] leading-relaxed text-slate-700 dark:text-slate-300">
                {streaming.text}
                <span className="ml-px inline-block animate-pulse-soft text-emerald-500">▍</span>
              </div>
            </Row>
          ))}

        {/* indicador de atividade: spinner + ação atual + cronômetro (timer isolado) */}
        {running && !streaming?.text && (
          <RunningIndicator currentActivity={currentActivity} lastTs={lastTs} />
        )}
      </div>

      {atTop && hasMore && (
        <button
          onClick={loadMore}
          className="absolute left-1/2 top-3 inline-flex -translate-x-1/2 items-center gap-1 rounded-full bg-white px-3 py-1 text-xs font-medium text-slate-600 shadow-lg ring-1 ring-slate-200 hover:bg-slate-50 dark:bg-slate-800 dark:text-slate-200 dark:ring-slate-700 dark:hover:bg-slate-700"
        >
          ↑ carregar mais ({startIndex} anteriores)
        </button>
      )}

      {!stick && (
        <button
          onClick={jumpToBottom}
          className="absolute bottom-3 right-3 inline-flex items-center gap-1 rounded-full bg-white px-3 py-1 text-xs font-medium text-slate-600 shadow-lg ring-1 ring-slate-200 hover:bg-slate-50 dark:bg-slate-800 dark:text-slate-200 dark:ring-slate-700 dark:hover:bg-slate-700"
        >
          ↓ ir para o fim
        </button>
      )}
    </div>
  )
}
