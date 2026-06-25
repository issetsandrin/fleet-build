import { app } from 'electron'
import { EventEmitter } from 'events'
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'fs'
import { rename, writeFile } from 'fs/promises'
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
  private persistTimer: NodeJS.Timeout | null = null
  // Evita duas gravações async concorrentes (corromperiam o tmp/rename);
  // `dirty` força um novo ciclo se o estado mudou durante a escrita em curso.
  private writing = false
  private dirty = false

  init(): void {
    const dir = app.getPath('userData')
    if (!existsSync(dir)) mkdirSync(dir, { recursive: true })
    this.filePath = join(dir, 'state.json')
    if (existsSync(this.filePath)) {
      try {
        const arr: AgentRun[] = JSON.parse(readFileSync(this.filePath, 'utf8'))
        for (const r of arr) {
          // erro só faz sentido com status 'error'; limpa erros presos de turnos
          // anteriores que ficaram em runs concluídos/checkpoint (ex.: "Sessão: success")
          if (r.status !== 'error' && r.error) r.error = undefined
          this.runs.set(r.id, r)
        }
      } catch {
        // ignora estado corrompido
      }
    }
  }

  /**
   * Agenda a gravação em disco (no máximo 1x/1.5s). Antes isso era síncrono a
   * CADA mutação — e o streaming do agent dispara dezenas de patches por segundo,
   * o que travava o event loop do main com JSON.stringify + writeFileSync. O push
   * ao renderer (emit 'changed') continua imediato; só o disco é coalescido.
   */
  private schedulePersist(): void {
    if (!this.filePath || this.persistTimer) return
    this.persistTimer = setTimeout(() => {
      this.persistTimer = null
      void this.flush()
    }, 1500)
  }

  /** Serializa o estado durável (sem `streaming`, efêmero) sem pretty-print
   *  — o arquivo não é lido por humano; isso corta ~30-40% de tamanho/CPU. */
  private serialize(): string {
    const snapshot = [...this.runs.values()].map((r) => ({ ...r, streaming: undefined }))
    return JSON.stringify(snapshot)
  }

  /**
   * Grava o estado de forma ASSÍNCRONA e ATÔMICA (escreve em .tmp + rename).
   * Async para não bloquear o event loop do main (antes era writeFileSync, o que
   * travava a UI em rajadas a cada 1.5s); atômico para nunca deixar o state.json
   * truncado num crash no meio da escrita.
   */
  async flush(): Promise<void> {
    if (!this.filePath) return
    if (this.persistTimer) {
      clearTimeout(this.persistTimer)
      this.persistTimer = null
    }
    if (this.writing) {
      this.dirty = true // já há uma gravação em curso — reprocessa ao terminar
      return
    }
    this.writing = true
    const tmp = `${this.filePath}.tmp`
    try {
      do {
        this.dirty = false
        await writeFile(tmp, this.serialize(), 'utf8')
        await rename(tmp, this.filePath)
      } while (this.dirty) // estado mudou durante a escrita → regrava
    } catch {
      /* ignora falha de escrita */
    } finally {
      this.writing = false
    }
  }

  /** Gravação SÍNCRONA — usada só no encerramento do app, quando não há tempo
   *  para aguardar I/O assíncrono. Também atômica (tmp + rename). */
  flushSync(): void {
    if (!this.filePath) return
    if (this.persistTimer) {
      clearTimeout(this.persistTimer)
      this.persistTimer = null
    }
    const tmp = `${this.filePath}.tmp`
    try {
      writeFileSync(tmp, this.serialize(), 'utf8')
      renameSync(tmp, this.filePath)
    } catch {
      /* ignora falha de escrita */
    }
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

  /** Busca um run em qualquer mapa (gerenciado ou externo) — usado pelo canal de detalhe. */
  getAny(id: string): AgentRun | undefined {
    return this.runs.get(id) ?? this.external.get(id)
  }

  /**
   * Versão LEVE da lista para o push de alta frequência (~8x/s): remove os campos
   * pesados — `activity` (até 600 entradas), `report`, `prompt`, `commands`,
   * `streaming`, etc. — que só o detalhe do agent SELECIONADO precisa. O sidebar
   * usa apenas campos escalares + `git`/`todos`. Corta o grosso do payload do IPC.
   */
  listSummary(): AgentRun[] {
    return this.list().map((r) => ({
      ...r,
      activity: [],
      streaming: undefined,
      report: undefined,
      prompt: '',
      commands: undefined,
      pendingQuestion: undefined,
      suggestedSubAgent: undefined
    }))
  }

  upsert(run: AgentRun): AgentRun {
    run.updatedAt = Date.now()
    this.runs.set(run.id, run)
    this.schedulePersist()
    this.emit('changed')
    return run
  }

  /**
   * Atualização parcial conveniente; emite 'changed'.
   * `volatile`: a mudança NÃO agenda gravação em disco — usado para o `streaming`
   * (texto ao vivo, que nem vai pro disco). Sem isso, cada token do agent reagenda
   * um flush completo a cada 1.5s; com isso, só activity/status/git/etc. persistem.
   */
  patch(id: string, patch: Partial<AgentRun>, opts?: { volatile?: boolean }): AgentRun | undefined {
    const cur = this.runs.get(id)
    if (!cur) return undefined
    const next = { ...cur, ...patch, updatedAt: Date.now() }
    this.runs.set(id, next)
    if (!opts?.volatile) this.schedulePersist()
    this.emit('changed')
    return next
  }

  remove(id: string): void {
    if (this.runs.delete(id)) {
      this.flushSync() // exclusão é durável e infrequente — grava na hora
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
