import { spawn } from 'child_process'
import { randomUUID } from 'crypto'
import { basename } from 'path'
import { app } from 'electron'
import { existsSync, readFileSync, writeFileSync } from 'fs'
import { join } from 'path'
import type { ActivityEntry, AgentQuestion, AgentRun, NewRunInput, SlashCommand } from '@shared/types'
import { AgentSession, describeTool, probeCommands } from './agent-session'
import { getConfig } from './config'
import { computeGitStats, fullDiff, listChangedFiles } from './git'
import { buildLaunchPrompt, buildOpenPrPrompt } from './prompts'
import { store } from './store'
import { findTranscript, parsePlanFromTranscript, transcriptMtime } from './transcript'
import { cleanupWorktree, deriveTaskId, listRepos, prepareWorktree, slugify } from './worktrees'

/** Orquestra o ciclo de vida dos agents lançados pelo app. */
class AgentManager {
  private sessions = new Map<string, AgentSession>()
  // Evita reparsear o transcript quando não mudou.
  private planMtime = new Map<string, number>()
  // Cache global dos slash commands (compartilhado por todos os runs).
  private commandsCache: SlashCommand[] = []
  private commandsLoading = false

  private cacheFile(): string {
    return join(app.getPath('userData'), 'commands-cache.json')
  }

  /** Slash commands em cache (lidos do disco na 1ª chamada). */
  getCommands(): SlashCommand[] {
    if (!this.commandsCache.length) {
      try {
        const f = this.cacheFile()
        if (existsSync(f)) this.commandsCache = JSON.parse(readFileSync(f, 'utf8'))
      } catch {
        /* ignora cache corrompido */
      }
    }
    return this.commandsCache
  }

  private setCommands(cmds: SlashCommand[]): void {
    if (!cmds.length) return
    this.commandsCache = cmds
    try {
      writeFileSync(this.cacheFile(), JSON.stringify(cmds), 'utf8')
    } catch {
      /* sem persistência se falhar */
    }
  }

  /** Garante o autocomplete: se o cache está vazio, faz um probe leve no projectsDir. */
  async ensureCommands(): Promise<void> {
    if (this.getCommands().length || this.commandsLoading) return
    this.commandsLoading = true
    try {
      const cmds = await probeCommands(getConfig().projectsDir)
      this.setCommands(cmds)
    } catch {
      /* sem autocomplete se o probe falhar */
    } finally {
      this.commandsLoading = false
    }
  }

  /**
   * Reconstrói o plano lendo o transcript da sessão — fonte de verdade, com os
   * nomes e status reais (robusto a resume/restart e a tasks criadas fora do
   * stream ao vivo). É o que corrige o antigo "Tarefa N".
   */
  async refreshPlan(id: string): Promise<void> {
    const run = store.get(id)
    if (!run?.sessionId) return
    const path = findTranscript(run.sessionId)
    if (!path) return
    const mt = transcriptMtime(path)
    if (this.planMtime.get(id) === mt) return
    this.planMtime.set(id, mt)
    const todos = await parsePlanFromTranscript(path)
    if (todos.length) store.patch(id, { todos })
  }

  /** As tools de plano viram o painel Plano; suprimimos o ruído delas no terminal. */
  private isPlanTool(name: string): boolean {
    return (
      name === 'TaskCreate' || name === 'TaskUpdate' || name === 'TaskList' || name === 'TodoWrite'
    )
  }

  /** Registra uma pergunta do agent (AskUserQuestion) para resposta inline. */
  private setQuestion(id: string, input: any): void {
    const qs = Array.isArray(input?.questions) ? input.questions : []
    const questions = qs
      .map((q: any) => ({
        question: String(q?.question ?? ''),
        header: q?.header,
        multiSelect: !!q?.multiSelect,
        options: Array.isArray(q?.options)
          ? q.options.map((o: any) => ({ label: String(o?.label ?? ''), description: o?.description }))
          : []
      }))
      .filter((q: AgentQuestion) => q.options.length > 0)
    if (questions.length) store.patch(id, { pendingQuestion: { questions } })
  }

  private isPlanResult(text: string): boolean {
    return (
      /Task #\d+ created successfully/.test(text) ||
      /^Updated task #\d+/.test(text) ||
      /^Deleted task/.test(text) ||
      /Todos? have been (modified|updated)/i.test(text)
    )
  }

  private activeCount(): number {
    return store
      .list()
      .filter((r) => !r.external && (r.status === 'running' || r.status === 'starting')).length
  }

  async launch(input: NewRunInput): Promise<AgentRun> {
    if (this.activeCount() >= getConfig().maxParallel) {
      throw new Error(
        `Limite de ${getConfig().maxParallel} agents rodando ao mesmo tempo. Conclua ou pare um antes de iniciar outro.`
      )
    }

    const taskId = deriveTaskId(input.title, input.context)
    const slug = slugify(input.title || input.context, 40)
    const now = Date.now()
    const id = randomUUID()

    const run: AgentRun = {
      id,
      parentId: input.parentId,
      title: input.title || taskId,
      prompt: '',
      repo: input.repo,
      type: input.type,
      base: input.base,
      status: 'starting',
      external: false,
      todos: [],
      activity: [],
      model: input.model || getConfig().defaultModel,
      permissionMode: input.permissionMode || 'bypassPermissions',
      startedAt: now,
      updatedAt: now
    }
    store.upsert(run)

    // Preparo do worktree (git fetch/add) é lento — roda em background para o
    // dialog fechar na hora. O card aparece como "iniciando" e evolui sozinho.
    void this.startRun(id, input, { taskId, slug })
    return run
  }

  /** Prepara o worktree e dispara a sessão (assíncrono, após o launch retornar). */
  private async startRun(
    id: string,
    input: NewRunInput,
    ids: { taskId: string; slug: string }
  ): Promise<void> {
    let worktreePath: string
    let branch: string
    try {
      const prep = await prepareWorktree({
        repo: input.repo,
        task: ids.taskId,
        slug: ids.slug,
        type: input.type,
        base: input.base
      })
      worktreePath = prep.worktreePath
      branch = prep.branch
    } catch (err) {
      store.patch(id, {
        status: 'error',
        error: `Falha ao preparar worktree: ${(err as Error).message}`
      })
      return
    }

    const run = store.get(id)
    if (!run) return // pode ter sido excluído enquanto preparava
    const prompt = buildLaunchPrompt(input, { worktreePath, branch })
    store.patch(id, { worktreePath, branch, prompt, status: 'running' })
    this.pushActivity(id, 'prompt', `${input.title}${input.context ? '\n' + input.context : ''}`)
    await this.refreshGit(id)

    this.runSession(id, {
      prompt,
      cwd: worktreePath,
      model: run.model,
      permissionMode: run.permissionMode
    })
  }

  /**
   * Entrega uma mensagem ao agent: se há sessão viva, faz steering ao vivo;
   * senão, inicia uma nova sessão retomando o session id (resume).
   */
  private deliver(id: string, text: string, activityLabel?: string): void {
    const run = store.get(id)
    if (!run?.worktreePath) throw new Error('Run sem worktree')
    this.pushActivity(id, 'prompt', activityLabel || text)
    store.patch(id, { status: 'running', pendingQuestion: undefined })
    const live = this.sessions.get(id)
    if (live) {
      live.send(text)
    } else {
      this.runSession(id, {
        prompt: text,
        cwd: run.worktreePath,
        model: run.model,
        resume: run.sessionId,
        permissionMode: run.permissionMode
      })
    }
  }

  /** Mensagem do usuário (steering ao vivo OU retomada). */
  send(id: string, message: string): void {
    if (!message.trim()) return
    this.deliver(id, message.trim())
  }

  /** Troca o modo de permissão (Auto/Plan/Accept edits) do agent. */
  setMode(id: string, mode: AgentRun['permissionMode']): void {
    store.patch(id, { permissionMode: mode })
    void this.sessions.get(id)?.setMode(mode)
  }

  async stop(id: string): Promise<void> {
    const session = this.sessions.get(id)
    if (session) await session.stop()
    this.sessions.delete(id)
    const run = store.get(id)
    if (run && (run.status === 'running' || run.status === 'starting')) {
      store.patch(id, {
        status: 'paused',
        currentActivity: 'Interrompido pelo usuário',
        streaming: undefined
      })
    }
    await this.refreshGit(id)
  }

  /** Marca a tarefa como concluída manualmente (move para Concluídos). */
  async completeAgent(id: string): Promise<void> {
    const session = this.sessions.get(id)
    if (session) await session.stop()
    this.sessions.delete(id)
    store.patch(id, {
      status: 'completed',
      currentActivity: 'Concluído',
      streaming: undefined,
      pendingQuestion: undefined
    })
    await this.refreshGit(id)
  }

  /** Reabre um agent concluído para continuar (retoma via follow-up/send). */
  resumeAgent(id: string): void {
    const run = store.get(id)
    if (!run) return
    store.patch(id, { status: 'checkpoint', currentActivity: 'Retomado — pronto para continuar' })
  }

  openPR(id: string): void {
    const run = store.get(id)
    if (!run?.worktreePath || !run.branch) throw new Error('Run sem worktree/branch')
    this.deliver(id, buildOpenPrPrompt(run.branch, run.base), 'Abrir Pull Request')
  }

  async cleanup(id: string): Promise<void> {
    const session = this.sessions.get(id)
    if (session) await session.stop()
    this.sessions.delete(id)
    const run = store.get(id)
    if (run?.worktreePath) {
      const task = basename(run.worktreePath).split('__')[1] || run.title
      await cleanupWorktree(task).catch(() => undefined)
    }
    this.planMtime.delete(id)
    store.remove(id)
  }

  removeCard(id: string): void {
    const session = this.sessions.get(id)
    if (session) void session.stop()
    this.sessions.delete(id)
    this.planMtime.delete(id)
    store.remove(id)
  }

  /** Exclui o agent por completo: para a sessão, remove o worktree (forçado) e o card.
   *  Em cascata: exclui também os sub-agents vinculados. */
  async deleteAgent(id: string): Promise<void> {
    for (const child of store.list().filter((r) => r.parentId === id)) {
      await this.deleteAgent(child.id)
    }
    const session = this.sessions.get(id)
    if (session) await session.stop()
    this.sessions.delete(id)
    const run = store.get(id)
    if (run?.worktreePath && !run.external) {
      const task = basename(run.worktreePath).split('__')[1] || run.title
      await cleanupWorktree(task, true).catch(() => undefined)
    }
    this.planMtime.delete(id)
    store.remove(id)
  }

  async getDiff(id: string): Promise<string> {
    const run = store.get(id)
    if (!run?.worktreePath) return '(sem worktree)'
    return fullDiff(run.worktreePath, run.base)
  }

  async getChangedFiles(id: string): Promise<{ path: string; additions: number; deletions: number }[]> {
    const run = store.get(id)
    if (!run?.worktreePath) return []
    return listChangedFiles(run.worktreePath, run.base).catch(() => [])
  }

  /** Abre o worktree no editor; tenta uma lista e reporta erro amigável. */
  async openInEditor(id: string): Promise<void> {
    const run = store.get(id)
    if (!run?.worktreePath) throw new Error('Run sem worktree')
    const candidates = [
      getConfig().editorCommand,
      'code',
      'cursor',
      'codium',
      'code-insiders',
      'subl',
      'xdg-open'
    ].filter((c, i, arr) => c && arr.indexOf(c) === i) as string[]

    for (const cmd of candidates) {
      if (await trySpawn(cmd, run.worktreePath)) return
    }
    throw new Error(
      `Não foi possível abrir um editor. Tentei: ${candidates.join(', ')}. Ajuste "editorCommand" em ~/.config/verso-fleet/config.json.`
    )
  }

  async refreshGit(id: string): Promise<void> {
    const run = store.get(id)
    if (!run?.worktreePath) return
    try {
      const git = await computeGitStats(run.worktreePath, run.base)
      store.patch(id, { git })
    } catch {
      /* worktree pode ter sido removido */
    }
  }

  private pushActivity(id: string, kind: ActivityEntry['kind'], text: string): void {
    const run = store.get(id)
    if (!run || !text) return
    // Mantém um histórico longo (toda a conversa do agent), com teto p/ memória.
    const activity = [...run.activity, { ts: Date.now(), kind, text }].slice(-600)
    store.patch(id, { activity })
  }

  private setCurrent(id: string, text: string): void {
    const run = store.get(id)
    if (!run || !text) return
    const line = text.split('\n')[0]
    store.patch(id, { currentActivity: line.length > 100 ? line.slice(0, 99) + '…' : line })
  }

  private runSession(
    id: string,
    opts: {
      prompt: string
      cwd: string
      model?: string
      resume?: string
      permissionMode?: AgentRun['permissionMode']
    }
  ): void {
    const session = new AgentSession(opts, {
      onInit: (sessionId) => store.patch(id, { sessionId }),
      onCommands: (commands) => {
        this.setCommands(commands)
        store.patch(id, { commands })
      },
      onStreamStart: (kind) => store.patch(id, { streaming: { kind, text: '' } }),
      onStreamDelta: (text) => {
        const run = store.get(id)
        if (!run) return
        const cur = run.streaming ?? { kind: 'assistant' as const, text: '' }
        const next = cur.text + text
        store.patch(id, {
          streaming: { kind: cur.kind, text: next.length > 8000 ? next.slice(-8000) : next }
        })
      },
      onAssistantText: (text) => {
        this.pushActivity(id, 'assistant', text.length > 4000 ? text.slice(0, 3999) + '…' : text)
        store.patch(id, { streaming: undefined })
        this.setCurrent(id, text)
        this.tryExtractPrUrl(id, text)
        this.tryExtractSubAgent(id, text)
      },
      onThinking: (text) => {
        this.pushActivity(id, 'thinking', text.length > 1500 ? text.slice(0, 1499) + '…' : text)
        store.patch(id, { streaming: undefined })
      },
      onToolUse: (name, input) => {
        store.patch(id, { streaming: undefined })
        if (name === 'AskUserQuestion') {
          this.setQuestion(id, input) // pergunta respondível inline
          return
        }
        if (this.isPlanTool(name)) {
          void this.refreshPlan(id) // plano vem do transcript (nomes/status reais)
          return
        }
        const label = describeTool(name, input)
        this.pushActivity(id, 'tool', label)
        this.setCurrent(id, label)
      },
      onToolResult: (text) => {
        if (this.isPlanResult(text)) {
          void this.refreshPlan(id)
          return
        }
        this.pushActivity(id, 'output', text)
      },
      onTodos: () => void this.refreshPlan(id),
      onResult: (r) => {
        const run = store.get(id)
        store.patch(id, { streaming: undefined })
        this.pushActivity(
          id,
          r.ok ? 'result' : 'error',
          r.ok ? `turno concluído (${r.subtype})` : `falhou (${r.subtype})`
        )
        // guarda o relatório final (markdown) para exibição destacada
        const report = (r.text || '').trim()
        if (!r.ok) {
          store.patch(id, { status: 'error', error: `Sessão: ${r.subtype}`, costUsd: r.costUsd })
        } else if (run?.prUrl) {
          store.patch(id, {
            status: 'completed',
            costUsd: r.costUsd,
            currentActivity: 'PR aberto',
            ...(report ? { report } : {})
          })
        } else {
          store.patch(id, {
            status: 'checkpoint',
            costUsd: r.costUsd,
            currentActivity: 'Aguardando review',
            ...(report ? { report } : {})
          })
        }
        void this.refreshPlan(id)
      },
      onError: (err) => {
        this.pushActivity(id, 'error', err.message)
        store.patch(id, { status: 'error', error: err.message })
      }
    })

    this.sessions.set(id, session)
    void session
      .run()
      .catch(() => undefined)
      .finally(async () => {
        this.sessions.delete(id)
        const run = store.get(id)
        if (run && (run.status === 'running' || run.status === 'starting')) {
          store.patch(id, { status: 'checkpoint' })
        }
        await this.refreshGit(id)
      })
  }

  /** Limpa a sugestão de sub-agent (usuário dispensou ou já criou). */
  dismissSuggestion(id: string): void {
    store.patch(id, { suggestedSubAgent: undefined })
  }

  /** Resolve um repositório a partir de um hint de sistema (ex.: "verso-call" -> verso-apps). */
  private resolveRepo(hint: string): string {
    const h = hint.toLowerCase()
    const repos = listRepos().map((r) => r.name)
    const direct = repos.find((r) => h.includes(r.toLowerCase()))
    if (direct) return direct
    const map: [RegExp, string][] = [
      [/call|sac|portal|checkout|apps|front|react/, 'verso-apps'],
      [/commerce|storefront|vitrine|loja|next/, 'verso-commerce'],
      [/\badm\b|painel|admin|vue/, 'verso-adm'],
      [/vendas|mobile|flutter/, 'verso-vendas'],
      [/cdn|imagens/, 'verso-cdn'],
      [/atualizador/, 'verso-atualizador'],
      [/api|backend|laravel/, 'verso-api']
    ]
    for (const [re, repo] of map) if (re.test(h) && repos.includes(repo)) return repo
    return ''
  }

  /** Detecta no output do agent a sugestão de um sub-agent em outro repo. */
  private tryExtractSubAgent(id: string, text: string): void {
    const m = text.match(/SUBAGENT_SUGERIDO:\s*([^\n|]+)\|\s*([^\n]+)/i)
    if (!m) return
    const hint = m[1].trim()
    const description = m[2].trim()
    const repo = this.resolveRepo(hint)
    // não re-sugere se já existe sub-agent para esse repo
    if (store.list().some((r) => r.parentId === id && repo && r.repo === repo)) return
    store.patch(id, {
      suggestedSubAgent: { repo, description: repo ? description : `[${hint}] ${description}` }
    })
  }

  private tryExtractPrUrl(id: string, text: string): void {
    const m =
      text.match(/PR:\s*(https?:\/\/\S+)/i) ||
      text.match(/(https?:\/\/[^\s)]*bitbucket[^\s)]*pull-requests\/\d+)/i) ||
      text.match(/(https?:\/\/[^\s)]*\/pull-requests\/\d+)/i)
    if (m) store.patch(id, { prUrl: m[1] })
  }
}

/** Tenta abrir um comando de editor; resolve true se não falhar de imediato. */
function trySpawn(cmd: string, path: string): Promise<boolean> {
  return new Promise((resolve) => {
    try {
      const child = spawn(cmd, [path], { detached: true, stdio: 'ignore' })
      let settled = false
      child.on('error', () => {
        if (!settled) {
          settled = true
          resolve(false)
        }
      })
      setTimeout(() => {
        if (!settled) {
          settled = true
          child.unref()
          resolve(true)
        }
      }, 500)
    } catch {
      resolve(false)
    }
  })
}

export const agentManager = new AgentManager()
