import { useEffect, useRef, useState } from 'react'
import ReactMarkdown, { type Components } from 'react-markdown'
import remarkGfm from 'remark-gfm'
import type { ActivityEntry, AgentStatus } from '@shared/types'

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

// Markdown compacto para a "caixa de prompt" (tom esmeralda, legível como documento).
const PROMPT_MD: Components = {
  p: ({ node, ...p }) => <p className="my-1 leading-relaxed first:mt-0 last:mb-0" {...p} />,
  strong: ({ node, ...p }) => <strong className="font-semibold text-emerald-100" {...p} />,
  em: ({ node, ...p }) => <em className="italic" {...p} />,
  ul: ({ node, ...p }) => <ul className="my-1 ml-4 list-disc space-y-0.5" {...p} />,
  ol: ({ node, ...p }) => <ol className="my-1 ml-4 list-decimal space-y-0.5" {...p} />,
  li: ({ node, ...p }) => <li className="pl-0.5" {...p} />,
  h1: ({ node, ...p }) => (
    <h1 className="mb-1 mt-2 text-sm font-bold text-emerald-100 first:mt-0" {...p} />
  ),
  h2: ({ node, ...p }) => (
    <h2 className="mb-1 mt-2 text-sm font-semibold text-emerald-100 first:mt-0" {...p} />
  ),
  h3: ({ node, ...p }) => (
    <h3 className="mb-0.5 mt-1.5 font-semibold text-emerald-100 first:mt-0" {...p} />
  ),
  a: ({ node, ...p }) => (
    <a
      className="underline decoration-emerald-400/50 hover:text-emerald-100"
      target="_blank"
      rel="noreferrer"
      {...p}
    />
  ),
  code: ({ node, ...p }) => (
    <code className="rounded bg-emerald-400/10 px-1 py-0.5 font-mono text-[12px] text-emerald-100" {...p} />
  ),
  blockquote: ({ node, ...p }) => (
    <blockquote className="my-1 border-l-2 border-emerald-400/40 pl-2 italic text-emerald-200/80" {...p} />
  ),
  hr: () => <hr className="my-2 border-emerald-400/20" />
}

/** Renderiza uma linha do stream do Claude no estilo do terminal. */
function Line({ e }: { e: ActivityEntry }): JSX.Element {
  switch (e.kind) {
    case 'prompt':
      return (
        <div className="my-2 flex w-full items-start gap-2 rounded-md border border-emerald-400/15 bg-emerald-400/[0.05] px-2.5 py-2">
          <span className="select-none pt-0.5 text-emerald-300/80">❯</span>
          <div className="min-w-0 flex-1 break-words font-sans text-[13px] text-emerald-50/80">
            <ReactMarkdown remarkPlugins={[remarkGfm]} components={PROMPT_MD}>
              {withHardBreaks(e.text)}
            </ReactMarkdown>
          </div>
        </div>
      )
    case 'thinking':
      return (
        <div className="whitespace-pre-wrap break-words italic text-slate-500">{e.text}</div>
      )
    case 'assistant':
      return (
        <div className="my-2 w-full whitespace-pre-wrap break-words rounded-md border border-sky-400/25 bg-sky-400/[0.06] px-2.5 py-1.5 text-sky-200/90">
          {e.text}
        </div>
      )
    case 'tool':
      return (
        <div className="mt-1 flex gap-2">
          <span className="select-none text-sky-300/80">⏺</span>
          <span className="break-words font-medium text-slate-300">{e.text}</span>
        </div>
      )
    case 'output':
      return (
        <div className="flex gap-2 pl-2 text-slate-500">
          <span className="select-none text-slate-600">⎿</span>
          <span className="whitespace-pre-wrap break-words">{e.text}</span>
        </div>
      )
    case 'result':
      return (
        <div className="mt-1 flex gap-2">
          <span className="select-none text-emerald-300/80">✓</span>
          <span className="text-emerald-200/85">{e.text}</span>
        </div>
      )
    case 'error':
      return (
        <div className="mt-1 flex gap-2">
          <span className="select-none text-red-400">✗</span>
          <span className="whitespace-pre-wrap break-words text-red-300">{e.text}</span>
        </div>
      )
    default:
      return <div className="text-slate-500">{e.text}</div>
  }
}

const SPINNER = ['⠋', '⠙', '⠹', '⠸', '⠼', '⠴', '⠦', '⠧', '⠇', '⠏']

export function Terminal({
  activity,
  status,
  streaming,
  currentActivity
}: {
  activity: ActivityEntry[]
  status: AgentStatus
  streaming?: { kind: 'assistant' | 'thinking'; text: string }
  currentActivity?: string
}): JSX.Element {
  const boxRef = useRef<HTMLDivElement>(null)
  const [stick, setStick] = useState(true)
  const [tick, setTick] = useState(0)
  const running = status === 'running' || status === 'starting'

  // Pulso de animação (spinner + cronômetro) enquanto roda — dá sensação de vida.
  useEffect(() => {
    if (!running) return
    const t = setInterval(() => setTick((n) => n + 1), 120)
    return () => clearInterval(t)
  }, [running])

  const onScroll = (): void => {
    const el = boxRef.current
    if (!el) return
    const dist = el.scrollHeight - el.scrollTop - el.clientHeight
    setStick(dist < 40)
  }

  // Auto-scroll só quando "grudado" no fim — senão respeita a rolagem do usuário.
  useEffect(() => {
    if (stick && boxRef.current) {
      boxRef.current.scrollTop = boxRef.current.scrollHeight
    }
  }, [activity.length, stick, streaming?.text, tick])

  const lastTs = activity.length ? activity[activity.length - 1].ts : Date.now()
  const idleSecs = Math.floor((Date.now() - lastTs) / 1000)
  const frame = SPINNER[tick % SPINNER.length]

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
        className="h-full overflow-y-auto rounded-lg border border-white/5 bg-[#141416] p-4 font-mono text-[13px] leading-relaxed text-slate-300"
      >
        {activity.length === 0 && (
          <div className="text-slate-600">
            {running ? 'Aguardando saída do agent…' : 'Sem saída registrada para este agent.'}
          </div>
        )}
        {activity.map((e, i) => (
          <div key={`${e.ts}-${i}`} className="group/line animate-line-in" title={time(e.ts)}>
            <Line e={e} />
          </div>
        ))}

        {/* texto sendo gerado AGORA (streaming token-a-token) + cursor */}
        {streaming?.text && (
          <div
            className={
              streaming.kind === 'thinking'
                ? 'animate-line-in mt-1 whitespace-pre-wrap break-words italic text-slate-500'
                : 'animate-line-in my-2 w-full whitespace-pre-wrap break-words rounded-md border border-sky-400/25 bg-sky-400/[0.06] px-2.5 py-1.5 text-sky-200/90'
            }
          >
            {streaming.text}
            <span className="ml-px inline-block animate-pulse-soft">▍</span>
          </div>
        )}

        {/* indicador de atividade: spinner + ação atual + cronômetro */}
        {running && !streaming?.text && (
          <div className="animate-fade-in mt-2 flex items-center gap-2 text-slate-400">
            <span className="select-none text-sky-300/80">{frame}</span>
            <span className="truncate">{currentActivity || 'trabalhando…'}</span>
            <span className="tabular-nums text-slate-600">· {idleSecs}s</span>
          </div>
        )}
      </div>

      {!stick && (
        <button
          onClick={jumpToBottom}
          className="absolute bottom-3 right-3 inline-flex items-center gap-1 rounded-full bg-slate-800/90 px-3 py-1 text-xs font-medium text-slate-200 shadow-lg ring-1 ring-slate-700 backdrop-blur hover:bg-slate-700"
        >
          ↓ ir para o fim
        </button>
      )}
    </div>
  )
}
