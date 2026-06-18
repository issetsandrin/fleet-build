import { existsSync, readdirSync, statSync } from 'fs'
import { readFile } from 'fs/promises'
import { homedir } from 'os'
import { join } from 'path'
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

/**
 * Reconstrói o plano (lista de tarefas) a partir do transcript da sessão —
 * fonte de verdade. Lê na ordem do arquivo: o resultado "Task #N created
 * successfully: <nome>" dá id+nome reais (vem antes dos TaskUpdate), então
 * os TaskUpdate apenas mudam o status. Cobre também agents que usam TodoWrite.
 */
export async function parsePlanFromTranscript(path: string): Promise<TodoItem[]> {
  let raw: string
  try {
    raw = await readFile(path, 'utf8')
  } catch {
    return []
  }
  const tasks = new Map<string, TodoItem>()
  let lastTodoWrite: TodoItem[] | null = null

  for (const line of raw.split('\n')) {
    if (!line) continue
    let m: any
    try {
      m = JSON.parse(line)
    } catch {
      continue
    }
    const content = m?.message?.content ?? m?.content
    if (!Array.isArray(content)) continue

    for (const b of content) {
      if (b?.type === 'tool_use') {
        if (b.name === 'TaskUpdate') {
          const tid = String(b.input?.taskId ?? '')
          if (!tid) continue
          if (b.input?.status === 'deleted') {
            tasks.delete(tid)
          } else {
            const t = tasks.get(tid) || { id: tid, content: '', status: 'pending' as const }
            if (b.input?.status) t.status = b.input.status
            if (b.input?.subject) t.content = String(b.input.subject)
            tasks.set(tid, t)
          }
        } else if (b.name === 'TaskCreate') {
          // título real; o id vem no resultado, então só guardamos como fallback
          // (tratado quando o resultado aparece)
        } else if (b.name === 'TodoWrite' && Array.isArray(b.input?.todos)) {
          lastTodoWrite = b.input.todos.map((t: any) => ({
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
          const prev = tasks.get(tid)
          tasks.set(tid, {
            id: tid,
            content: cm[2].trim(),
            status: prev?.status ?? 'pending'
          })
        }
      }
    }
  }

  if (tasks.size > 0) {
    // garante nome mesmo se algum update referenciou id sem create capturado
    return [...tasks.values()]
      .map((t) => ({ ...t, content: t.content || `Tarefa ${t.id}` }))
      .sort((a, b) => Number(a.id) - Number(b.id))
  }
  return lastTodoWrite ?? []
}
