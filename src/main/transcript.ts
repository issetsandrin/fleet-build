import { existsSync, readdirSync, statSync } from 'fs'
import { open } from 'fs/promises'
import { homedir } from 'os'
import { join } from 'path'
import { StringDecoder } from 'string_decoder'
import type { TodoItem } from '@shared/types'

const PROJECTS = join(homedir(), '.claude', 'projects')

/** Localiza o arquivo de transcript de uma sessão (<sessionId>.jsonl). */
export function findTranscript(sessionId: string): string | null {
  if (!existsSync(PROJECTS)) return null
  for (const dir of readdirSync(PROJECTS)) {
    const p = join(PROJECTS, dir, `${sessionId}.jsonl`)
    if (existsSync(p)) return p
  }
  return null
}

export function transcriptMtime(path: string): number {
  try {
    return statSync(path).mtimeMs
  } catch {
    return 0
  }
}

function resultText(content: unknown): string {
  if (typeof content === 'string') return content
  if (Array.isArray(content)) {
    return content
      .map((b: any) => (typeof b === 'string' ? b : b?.type === 'text' ? b.text : ''))
      .join('\n')
  }
  return ''
}

/** Estado acumulado por transcript, para parsing INCREMENTAL (só lê os bytes novos). */
interface PlanState {
  offset: number // bytes já consumidos
  decoder: StringDecoder // preserva caracteres multibyte partidos na fronteira de leitura
  carry: string // resto da última linha (sem \n) ainda não processada
  tasks: Map<string, TodoItem>
  lastTodoWrite: TodoItem[] | null
}
const planCache = new Map<string, PlanState>()

function freshState(): PlanState {
  return {
    offset: 0,
    decoder: new StringDecoder('utf8'),
    carry: '',
    tasks: new Map(),
    lastTodoWrite: null
  }
}

/** Aplica uma linha JSONL ao estado acumulado (mutação in-place). */
function applyLine(st: PlanState, line: string): void {
  if (!line) return
  let m: any
  try {
    m = JSON.parse(line)
  } catch {
    return
  }
  const content = m?.message?.content ?? m?.content
  if (!Array.isArray(content)) return

  for (const b of content) {
    if (b?.type === 'tool_use') {
      if (b.name === 'TaskUpdate') {
        const tid = String(b.input?.taskId ?? '')
        if (!tid) continue
        if (b.input?.status === 'deleted') {
          st.tasks.delete(tid)
        } else {
          const t = st.tasks.get(tid) || { id: tid, content: '', status: 'pending' as const }
          if (b.input?.status) t.status = b.input.status
          if (b.input?.subject) t.content = String(b.input.subject)
          st.tasks.set(tid, t)
        }
      } else if (b.name === 'TaskCreate') {
        // título real; o id vem no resultado, então só guardamos como fallback
        // (tratado quando o resultado aparece)
      } else if (b.name === 'TodoWrite' && Array.isArray(b.input?.todos)) {
        st.lastTodoWrite = b.input.todos.map((t: any) => ({
          content: String(t?.content ?? t?.activeForm ?? ''),
          status: (t?.status as TodoItem['status']) ?? 'pending',
          activeForm: t?.activeForm
        }))
      }
    } else if (b?.type === 'tool_result') {
      const txt = resultText(b.content)
      const cm = txt.match(/Task #(\d+) created successfully:\s*([^\n]+)/)
      if (cm) {
        const tid = cm[1]
        const prev = st.tasks.get(tid)
        st.tasks.set(tid, { id: tid, content: cm[2].trim(), status: prev?.status ?? 'pending' })
      }
    }
  }
}

function projectTodos(st: PlanState): TodoItem[] {
  if (st.tasks.size > 0) {
    // garante nome mesmo se algum update referenciou id sem create capturado
    return [...st.tasks.values()]
      .map((t) => ({ ...t, content: t.content || `Tarefa ${t.id}` }))
      .sort((a, b) => Number(a.id) - Number(b.id))
  }
  return st.lastTodoWrite ?? []
}

/**
 * Reconstrói o plano (lista de tarefas) a partir do transcript da sessão —
 * fonte de verdade. Lê na ordem do arquivo: o resultado "Task #N created
 * successfully: <nome>" dá id+nome reais (vem antes dos TaskUpdate), então
 * os TaskUpdate apenas mudam o status. Cobre também agents que usam TodoWrite.
 *
 * INCREMENTAL: mantém o estado acumulado por arquivo e lê apenas os BYTES NOVOS
 * desde a última chamada (o transcript só cresce). Antes relia o arquivo inteiro
 * (podia ser MB) a cada mudança durante o streaming. Reseta se o arquivo encolheu
 * (resume/replace) e cai no full-read da próxima chamada.
 */
export async function parsePlanFromTranscript(path: string): Promise<TodoItem[]> {
  let fh
  try {
    fh = await open(path, 'r')
  } catch {
    return []
  }
  try {
    const size = (await fh.stat()).size
    let st = planCache.get(path)
    // arquivo encolheu (ou primeira vez) → recomeça do zero
    if (!st || size < st.offset) {
      st = freshState()
      planCache.set(path, st)
    }
    const len = size - st.offset
    if (len > 0) {
      const buf = Buffer.allocUnsafe(len)
      const { bytesRead } = await fh.read(buf, 0, len, st.offset)
      st.offset += bytesRead
      // decoder.write preserva multibyte partido entre leituras sucessivas
      const chunk = st.carry + st.decoder.write(buf.subarray(0, bytesRead))
      const lines = chunk.split('\n')
      st.carry = lines.pop() ?? '' // última linha pode estar incompleta (mid-write)
      for (const line of lines) applyLine(st, line)
    }
    return projectTodos(st)
  } catch {
    return []
  } finally {
    await fh.close()
  }
}
