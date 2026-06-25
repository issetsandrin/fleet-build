import type { PermissionMode, TodoItem } from '@shared/types'

// O SDK é ESM-only; o main é empacotado em CJS. Carregamos via import() dinâmico
// (preservado pelo Rollup como import nativo), o que permite CJS -> ESM em runtime.
type QueryObj = AsyncGenerator<any> & {
  interrupt?: () => Promise<void>
  setPermissionMode?: (mode: string) => Promise<void>
  supportedCommands?: () => Promise<
    { name: string; description?: string; argumentHint?: string }[]
  >
}
type QueryFn = (args: { prompt: unknown; options: Record<string, unknown> }) => QueryObj
async function loadQuery(): Promise<QueryFn> {
  const mod = (await import('@anthropic-ai/claude-agent-sdk')) as { query: QueryFn }
  return mod.query
}

/**
 * Probe leve: abre uma query só até o init, captura os slash commands e aborta.
 * Não gera turno de assistant (custo ~nulo). Usado para popular o autocomplete
 * mesmo antes de qualquer agent rodar.
 */
export async function probeCommands(
  cwd: string
): Promise<{ name: string; description: string; argumentHint?: string }[]> {
  const query = await loadQuery()
  const abort = new AbortController()
  const q = query({
    prompt: 'noop',
    options: { cwd, permissionMode: 'bypassPermissions', allowDangerouslySkipPermissions: true, maxTurns: 1, abortController: abort }
  }) as QueryObj
  try {
    const it = q[Symbol.asyncIterator]()
    await it.next() // aguarda o init
    const cmds = (await q.supportedCommands?.()) ?? []
    return cmds.map((c) => ({ name: c.name, description: c.description || '', argumentHint: c.argumentHint }))
  } finally {
    try {
      abort.abort()
    } catch {
      /* noop */
    }
  }
}

export interface AgentSessionOptions {
  prompt: string // mensagem inicial
  cwd: string
  model?: string
  resume?: string // session id para retomar
  permissionMode?: PermissionMode
}

export interface AgentResult {
  ok: boolean
  subtype: string
  costUsd?: number
  text?: string
}

export interface AgentSessionCallbacks {
  onInit?: (sessionId: string, model?: string) => void
  onCommands?: (commands: { name: string; description: string; argumentHint?: string }[]) => void
  onStreamStart?: (kind: 'assistant' | 'thinking') => void
  onStreamDelta?: (text: string) => void
  onAssistantText?: (text: string) => void
  onThinking?: (text: string) => void
  onToolUse?: (name: string, input: any) => void // chamada de ferramenta (estruturada)
  onToolResult?: (text: string) => void // saída da ferramenta (truncada)
  onTodos?: (todos: TodoItem[]) => void
  onResult?: (r: AgentResult) => void
  onError?: (err: Error) => void
}

/** Rótulo da chamada de ferramenta no estilo do CLI: Read(arquivo), Bash(comando)… */
export function describeTool(name: string, input: any): string {
  const f = input?.file_path || input?.path
  switch (name) {
    case 'Edit':
    case 'Write':
    case 'NotebookEdit':
    case 'Read':
      return `${name}(${shorten(f, 70)})`
    case 'Bash':
      return `Bash(${shorten(input?.command, 90)})`
    case 'Grep':
      return `Grep(${shorten(input?.pattern, 50)})`
    case 'Glob':
      return `Glob(${shorten(input?.pattern, 50)})`
    case 'TodoWrite':
      return 'TodoWrite'
    case 'Task':
      return `Task(${shorten(input?.description, 50)})`
    default:
      return name
  }
}

function shorten(s: unknown, max = 70): string {
  if (typeof s !== 'string') return ''
  const oneLine = s.replace(/\s+/g, ' ').trim()
  return oneLine.length > max ? oneLine.slice(0, max - 1) + '…' : oneLine
}

/** Extrai o texto de um tool_result e trunca para algumas linhas (como o CLI). */
function extractToolResult(content: any): string {
  let text = ''
  if (typeof content === 'string') text = content
  else if (Array.isArray(content)) {
    text = content
      .map((b: any) => (typeof b === 'string' ? b : b?.type === 'text' ? b.text : ''))
      .filter(Boolean)
      .join('\n')
  }
  text = text.replace(/\s+$/, '')
  if (!text) return ''
  const lines = text.split('\n')
  const MAX = 12
  if (lines.length > MAX) {
    return lines.slice(0, MAX).join('\n') + `\n… (+${lines.length - MAX} linhas)`
  }
  return text.length > 900 ? text.slice(0, 899) + '…' : text
}

function parseTodos(input: any): TodoItem[] | null {
  const todos = input?.todos
  if (!Array.isArray(todos)) return null
  return todos.map((t: any) => ({
    content: String(t?.content ?? t?.activeForm ?? ''),
    status: (t?.status as TodoItem['status']) ?? 'pending',
    activeForm: t?.activeForm
  }))
}

/**
 * Encapsula uma sessão de agent em MODO STREAMING INPUT: o prompt é um
 * AsyncIterable que entrega a mensagem inicial e depois novas mensagens
 * enviadas via send() — permitindo "escrever enquanto o agent trabalha".
 * A sessão fica viva entre turnos até stop() (igual ao Claude no terminal).
 */
export class AgentSession {
  private abort = new AbortController()
  private q: QueryObj | null = null
  private queue: string[] = []
  private waiter: ((v: string | null) => void) | null = null
  private closed = false

  constructor(
    private opts: AgentSessionOptions,
    private cb: AgentSessionCallbacks
  ) {}

  private msg(text: string): unknown {
    return { type: 'user', message: { role: 'user', content: text }, parent_tool_use_id: null }
  }

  private async *input(): AsyncGenerator<unknown> {
    yield this.msg(this.opts.prompt)
    while (true) {
      if (this.closed) return
      if (this.queue.length) {
        yield this.msg(this.queue.shift() as string)
        continue
      }
      const next = await new Promise<string | null>((res) => {
        this.waiter = res
      })
      if (next === null) return
      yield this.msg(next)
    }
  }

  /** Busca os slash commands disponíveis e repassa à UI (autocomplete). */
  private async fetchCommands(): Promise<void> {
    try {
      const cmds = await this.q?.supportedCommands?.()
      if (cmds?.length) {
        this.cb.onCommands?.(
          cmds.map((c) => ({
            name: c.name,
            description: c.description || '',
            argumentHint: c.argumentHint
          }))
        )
      }
    } catch {
      /* opcional — sem autocomplete se falhar */
    }
  }

  /** Troca o modo de permissão da sessão viva (Auto/Plan/Accept edits). */
  async setMode(mode: PermissionMode): Promise<void> {
    try {
      await this.q?.setPermissionMode?.(mode)
    } catch {
      /* sessão pode não estar pronta ainda */
    }
  }

  /** Envia uma nova mensagem ao agent (enfileira se ele estiver ocupado). */
  send(text: string): void {
    if (this.closed) return
    if (this.waiter) {
      const w = this.waiter
      this.waiter = null
      w(text)
    } else {
      this.queue.push(text)
    }
  }

  async run(): Promise<void> {
    try {
      const query = await loadQuery()
      if (this.closed) return
      this.q = query({
        prompt: this.input(),
        options: {
          cwd: this.opts.cwd,
          ...(this.opts.model ? { model: this.opts.model } : {}),
          ...(this.opts.resume ? { resume: this.opts.resume } : {}),
          permissionMode: this.opts.permissionMode || 'bypassPermissions',
          allowDangerouslySkipPermissions: true,
          includePartialMessages: true,
          abortController: this.abort
        }
      })
      for await (const message of this.q) {
        if (this.closed) break
        this.handle(message)
      }
    } catch (err) {
      if (this.closed) return
      this.cb.onError?.(err instanceof Error ? err : new Error(String(err)))
    }
  }

  private handle(message: any): void {
    const type = message?.type
    if (type === 'system' && message?.subtype === 'init') {
      this.cb.onInit?.(message?.session_id, message?.model)
      void this.fetchCommands()
      return
    }
    // Eventos parciais (token-a-token) — efeito de digitação ao vivo.
    if (type === 'stream_event') {
      const ev = message?.event
      if (ev?.type === 'content_block_start') {
        const bt = ev?.content_block?.type
        if (bt === 'text') this.cb.onStreamStart?.('assistant')
        else if (bt === 'thinking') this.cb.onStreamStart?.('thinking')
      } else if (ev?.type === 'content_block_delta') {
        const d = ev?.delta
        if (d?.type === 'text_delta') this.cb.onStreamDelta?.(d.text)
        else if (d?.type === 'thinking_delta') this.cb.onStreamDelta?.(d.thinking)
      }
      return
    }
    if (type === 'assistant') {
      const content = message?.message?.content
      if (Array.isArray(content)) {
        for (const block of content) {
          if (block?.type === 'text' && block.text?.trim()) {
            this.cb.onAssistantText?.(block.text.trim())
          } else if (block?.type === 'thinking' && block.thinking?.trim()) {
            this.cb.onThinking?.(block.thinking.trim())
          } else if (block?.type === 'tool_use') {
            if (block.name === 'TodoWrite') {
              const todos = parseTodos(block.input)
              if (todos) this.cb.onTodos?.(todos)
            }
            this.cb.onToolUse?.(block.name, block.input)
          }
        }
      }
      return
    }
    // Mensagem 'user' carrega os resultados das ferramentas (saída no terminal).
    if (type === 'user') {
      const content = message?.message?.content
      if (Array.isArray(content)) {
        for (const block of content) {
          if (block?.type === 'tool_result') {
            const out = extractToolResult(block.content)
            if (out) this.cb.onToolResult?.(out)
          }
        }
      }
      return
    }
    if (type === 'result') {
      const subtype = message?.subtype ?? 'unknown'
      // `subtype` é a fonte de verdade do SDK: 'success' = turno concluído.
      // (não cruzar com `is_error`, que às vezes vem truthy num 'success' e gerava
      //  o falso "Sessão: success" no topo da tarefa)
      const ok = subtype === 'success'
      this.cb.onResult?.({
        ok,
        subtype,
        costUsd: message?.total_cost_usd,
        text: message?.result
      })
      return
    }
  }

  /** Encerra a sessão (fecha o stream de entrada e interrompe o turno atual). */
  async stop(): Promise<void> {
    this.closed = true
    if (this.waiter) {
      const w = this.waiter
      this.waiter = null
      w(null)
    }
    try {
      await this.q?.interrupt?.()
    } catch {
      /* noop */
    }
    try {
      this.abort.abort()
    } catch {
      /* noop */
    }
  }
}
