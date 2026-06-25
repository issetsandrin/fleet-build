import { randomUUID } from 'crypto'
import { basename } from 'path'
import { app } from 'electron'
import { existsSync, readFileSync, writeFileSync } from 'fs'
import { join } from 'path'
import type {
  ActivityEntry,
  AgentQuestion,
  AgentRun,
  ChangedFile,
  CommitInfo,
  NewRunInput,
  SlashCommand
} from '@shared/types'
import { AgentSession, describeTool, probeCommands } from './agent-session'
import { getConfig } from './config'
import {
  branchWebUrl,
  commitChangedFiles,
  commitDiff,
  computeGitStats,
  fullDiff,
  inferBase,
  listChangedFiles,
  listCommits
} from './git'
import {
  buildContinueBranchPrompt,
  buildLaunchPrompt,
  buildOpenPrPrompt,
  buildReviewPrompt
} from './prompts'
import { store } from './store'
import { findTranscript, parsePlanFromTranscript, transcriptMtime } from './transcript'
import {
  branchSlug,
  cleanupWorktree,
  deriveTaskId,
  listRepos,
  prepareWorktree,
  prepareWorktreeFromBranch
} from './worktrees'

/** Orquestra o ciclo de vida dos agents lançados pelo app. */
class AgentManager {
  private sessions = new Map<string, AgentSession>()
  // Evita reparsear o transcript quando não mudou.
  private planMtime = new Map<string, number>()
  // Debounce do refresh de git por agent (disparado por eventos que mexem no FS).
  private gitRefreshTimers = new Map<string, NodeJS.Timeout>()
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

  /** Tools que potencialmente alteram o working tree → vale recalcular o git. */
  private isMutatingTool(name: string): boolean {
    return (
      name === 'Edit' ||
      name === 'Write' ||
      name === 'MultiEdit' ||
      name === 'NotebookEdit' ||
      name === 'Bash'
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

    const fromBranch = input.sourceBranch?.trim()
    const taskId = deriveTaskId(input.title, input.context)
    const slug = branchSlug(input.title, input.context, taskId)
    const now = Date.now()
    const id = randomUUID()

    // No fluxo "iniciar de uma branch", tipo/base saem do prefixo da branch e o
    // título cai para o nome da branch quando não informado.
    const base = fromBranch ? inferBase(fromBranch) : input.base
    const type = fromBranch ? (base === 'dev' ? 'feature' : 'hotfix') : input.type
    const title = input.title || (fromBranch ? fromBranch : taskId)

    const run: AgentRun = {
      id,
      parentId: input.parentId,
      title,
      prompt: '',
      repo: input.repo,
      type,
      base,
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
    const fromBranch = input.sourceBranch?.trim()
    let worktreePath: string
    let branch: string
    try {
      const prep = fromBranch
        ? await prepareWorktreeFromBranch({ repo: input.repo, branch: fromBranch })
        : await prepareWorktree({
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
    const prompt = input.review
      ? buildReviewPrompt({ worktreePath, branch }, input.context)
      : fromBranch
        ? buildContinueBranchPrompt(input, { worktreePath, branch })
        : buildLaunchPrompt(input, { worktreePath, branch })
    store.patch(id, { worktreePath, branch, prompt, status: 'running' })
    const activityLabel = input.review
      ? `Revisar branch ${branch}${input.context?.trim() ? '\n' + input.context : ''}`
      : fromBranch
        ? `Continuar branch ${branch}${input.context?.trim() ? '\n' + input.context : ''}`
        : `${input.title}${input.context ? '\n' + input.context : ''}`
    this.pushActivity(id, 'prompt', activityLabel)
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

  /**
   * Encerra a tarefa e a move para o Histórico: para a sessão viva, mas PRESERVA
   * todos os dados (atividade, plano, prompt, git stats, relatório) e mantém o
   * worktree intacto — para que a restauração seja imediata. Cascateia para os
   * sub-agents vinculados.
   */
  async archiveAgent(id: string): Promise<void> {
    for (const child of store.list().filter((r) => r.parentId === id && !r.archived)) {
      await this.archiveAgent(child.id)
    }
    const session = this.sessions.get(id)
    if (session) await session.stop()
    this.sessions.delete(id)
    store.patch(id, {
      archived: true,
      archivedAt: Date.now(),
      streaming: undefined,
      pendingQuestion: undefined
    })
  }

  /** Restaura uma tarefa do Histórico de volta às listas ativas (status preservado). */
  restoreAgent(id: string): void {
    const run = store.get(id)
    if (!run) return
    for (const child of store.list().filter((r) => r.parentId === id && r.archived)) {
      this.restoreAgent(child.id)
    }
    store.patch(id, { archived: false, archivedAt: undefined })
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

  async getCommits(id: string): Promise<CommitInfo[]> {
    const run = store.get(id)
    if (!run?.worktreePath) return []
    return listCommits(run.worktreePath, run.base).catch(() => [])
  }

  async getBranchUrl(id: string): Promise<string | null> {
    const run = store.get(id)
    const branch = run?.branch
    if (!run?.worktreePath || !branch) return null
    return branchWebUrl(run.worktreePath, branch).catch(() => null)
  }

  async getCommitFiles(id: string, hash: string): Promise<ChangedFile[]> {
    const run = store.get(id)
    if (!run?.worktreePath) return []
    return commitChangedFiles(run.worktreePath, hash).catch(() => [])
  }

  async getCommitDiff(id: string, hash: string): Promise<string> {
    const run = store.get(id)
    if (!run?.worktreePath) return '(sem worktree)'
    return commitDiff(run.worktreePath, hash).catch(() => '(erro ao obter diff)')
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

  /**
   * Agenda um refresh de git debounced (800ms), disparado por eventos que mexem no
   * working tree (tools de edição/bash, fim de turno). Substitui a dependência do
   * poll cego: em vez de spawnar `git` a cada poucos segundos para todo mundo, só
   * recalcula quando algo realmente mudou. Coalesce rajadas de edições num só refresh.
   */
  private scheduleGitRefresh(id: string): void {
    if (this.gitRefreshTimers.has(id)) return
    const t = setTimeout(() => {
      this.gitRefreshTimers.delete(id)
      void this.refreshGit(id)
    }, 800)
    this.gitRefreshTimers.set(id, t)
  }

  private pushActivity(id: string, kind: ActivityEntry['kind'], text: string): void {
    const run = store.get(id)
    if (!run || !text) return
    // Mantém um histórico longo (toda a conversa do agent), com teto p/ memória.
    // Corte AMORTIZADO: deixa crescer até 800 e só então fatia p/ 600 — evita uma
    // realocação extra (.slice) a cada inserção; corta ~1x a cada 200 entradas.
    const activity = [...run.activity, { ts: Date.now(), kind, text }]
    store.patch(id, { activity: activity.length > 800 ? activity.slice(-600) : activity })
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
      // streaming é efêmero (não vai pro disco) → patches VOLÁTEIS: atualizam a UI
      // sem reagendar a gravação completa do estado a cada token.
      onStreamStart: (kind) => store.patch(id, { streaming: { kind, text: '' } }, { volatile: true }),
      onStreamDelta: (text) => {
        const run = store.get(id)
        if (!run) return
        const cur = run.streaming ?? { kind: 'assistant' as const, text: '' }
        const next = cur.text + text
        // Corte amortizado: cresce até 12000 e só então fatia p/ 8000.
        store.patch(
          id,
          { streaming: { kind: cur.kind, text: next.length > 12000 ? next.slice(-8000) : next } },
          { volatile: true }
        )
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
        if (name === 'ExitPlanMode' || name === 'exit_plan_mode') {
          // agent saiu do planejamento → libera execução autônoma (Auto) e
          // registra a transição com destaque no terminal
          const run = store.get(id)
          if (run?.permissionMode === 'plan') this.setMode(id, 'bypassPermissions')
          this.pushActivity(id, 'plan', 'Plano aprovado — modo alterado para Auto')
          this.setCurrent(id, 'Plano aprovado')
          void this.refreshPlan(id)
          return
        }
        if (this.isPlanTool(name)) {
          void this.refreshPlan(id) // plano vem do transcript (nomes/status reais)
          return
        }
        const label = describeTool(name, input)
        this.pushActivity(id, 'tool', label)
        this.setCurrent(id, label)
        // tool mexeu no FS → recalcula git (debounced), sem esperar o poll lento
        if (this.isMutatingTool(name)) this.scheduleGitRefresh(id)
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
          // motivo legível por subtype + detalhe REAL do erro quando o SDK o fornece
          // (em `r.text`) ou, na falta, a última saída de erro registrada na conversa.
          const label =
            r.subtype === 'error_max_turns'
              ? 'Limite de turnos da sessão atingido'
              : r.subtype === 'error_during_execution'
                ? 'Erro durante a execução da sessão'
                : `Sessão encerrada (${r.subtype})`
          const lastErr = [...(run?.activity ?? [])]
            .reverse()
            .find((a) => a.kind === 'error')
          const real = (r.text || '').trim() || (lastErr?.text || '').trim()
          const error = real ? `${label}\n\n${real}` : label
          store.patch(id, { status: 'error', error, costUsd: r.costUsd })
        } else if (run?.prUrl) {
          // turno bem-sucedido → limpa qualquer erro preso de um turno anterior
          store.patch(id, {
            status: 'completed',
            error: undefined,
            costUsd: r.costUsd,
            currentActivity: 'PR aberto',
            ...(report ? { report } : {})
          })
        } else {
          store.patch(id, {
            status: 'checkpoint',
            error: undefined,
            costUsd: r.costUsd,
            currentActivity: 'Aguardando review',
            ...(report ? { report } : {})
          })
        }
        void this.refreshPlan(id)
        void this.refreshGit(id) // estado final do diff ao terminar o turno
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

export const agentManager = new AgentManager()
