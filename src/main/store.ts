import { app } from 'electron'
import { EventEmitter } from 'events'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs'
import { join } from 'path'
import type { AgentRun } from '@shared/types'

/**
 * Persistência simples em JSON dos runs lançados pelo app.
 * Mantém também um índice em memória e emite 'changed' a cada mutação,
 * que o main usa para fazer push do estado completo ao renderer.
 *
 * Apenas runs LANÇADOS pelo app são persistidos aqui. Agents externos
 * (descobertos pelo ExternalScanner) são efêmeros e recompostos a cada scan.
 */
class Store extends EventEmitter {
  private runs = new Map<string, AgentRun>()
  private external = new Map<string, AgentRun>()
  private filePath = ''

  init(): void {
    const dir = app.getPath('userData')
    if (!existsSync(dir)) mkdirSync(dir, { recursive: true })
    this.filePath = join(dir, 'state.json')
    if (existsSync(this.filePath)) {
      try {
        const arr: AgentRun[] = JSON.parse(readFileSync(this.filePath, 'utf8'))
        for (const r of arr) this.runs.set(r.id, r)
      } catch {
        // ignora estado corrompido
      }
    }
  }

  private persist(): void {
    if (!this.filePath) return
    writeFileSync(this.filePath, JSON.stringify([...this.runs.values()], null, 2), 'utf8')
  }

  /** Lista combinada: runs do app + agents externos. Ordena por criação (startedAt)
   *  — estável, para os cards NÃO mudarem de posição a cada resposta/atualização. */
  list(): AgentRun[] {
    return [...this.runs.values(), ...this.external.values()].sort(
      (a, b) => b.startedAt - a.startedAt
    )
  }

  get(id: string): AgentRun | undefined {
    return this.runs.get(id)
  }

  upsert(run: AgentRun): AgentRun {
    run.updatedAt = Date.now()
    this.runs.set(run.id, run)
    this.persist()
    this.emit('changed')
    return run
  }

  /** Atualização parcial conveniente; emite 'changed'. */
  patch(id: string, patch: Partial<AgentRun>): AgentRun | undefined {
    const cur = this.runs.get(id)
    if (!cur) return undefined
    const next = { ...cur, ...patch, updatedAt: Date.now() }
    this.runs.set(id, next)
    this.persist()
    this.emit('changed')
    return next
  }

  remove(id: string): void {
    if (this.runs.delete(id)) {
      this.persist()
      this.emit('changed')
    }
  }

  /** Substitui o conjunto de agents externos (vindo do ExternalScanner). */
  setExternal(runs: AgentRun[]): void {
    this.external.clear()
    for (const r of runs) {
      // não duplica um worktree que já é gerenciado pelo app
      const managed = [...this.runs.values()].some(
        (m) => m.worktreePath && m.worktreePath === r.worktreePath
      )
      if (!managed) this.external.set(r.id, r)
    }
    this.emit('changed')
  }
}

export const store = new Store()
