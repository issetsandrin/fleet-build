// Contrato de dados compartilhado entre o processo main (orquestrador) e o renderer (UI).

export type AgentStatus =
  | 'starting' // worktree sendo criado / sessão iniciando
  | 'running' // agent trabalhando
  | 'checkpoint' // parou no checkpoint, aguardando revisão do diff
  | 'paused' // interrompido pelo usuário (pode retomar via follow-up)
  | 'completed' // concluiu (ex.: PR aberto)
  | 'error' // falhou
  | 'external' // agent iniciado fora do app (somente leitura)

// Slash command disponível na sessão (skills + comandos do Claude Code).
export interface SlashCommand {
  name: string
  description: string
  argumentHint?: string
}

export interface TodoItem {
  id?: string // id da Task (TaskCreate) quando disponível — preserva nomes em resume
  content: string
  status: 'pending' | 'in_progress' | 'completed'
  activeForm?: string
}

export interface LastCommit {
  hash: string
  author: string
  relative: string
  subject: string
}

export interface GitStats {
  branch: string
  base: string
  commitsAhead: number // commits à frente da base (= o que o agent produziu)
  lastCommit?: LastCommit
  filesChanged: number
  insertions: number
  deletions: number
  uncommitted: number // arquivos modificados ainda não commitados
}

export interface ActivityEntry {
  ts: number
  kind:
    | 'assistant'
    | 'tool'
    | 'output'
    | 'thinking'
    | 'system'
    | 'result'
    | 'error'
    | 'prompt'
    | 'plan' // transição de modo (ex.: saída do planejamento via ExitPlanMode)
  text: string
}

export type RunType = 'hotfix' | 'feature'

// Pergunta do agent (ferramenta AskUserQuestion) respondível inline na UI.
export interface AgentQuestion {
  question: string
  header?: string
  multiSelect?: boolean
  options: { label: string; description?: string }[]
}

// Modos de permissão expostos na UI (subconjunto do SDK).
// auto = bypassPermissions (autônomo, sem prompts) · plan = só planejamento ·
// acceptEdits = auto-aceita edições de arquivo.
export type PermissionMode = 'bypassPermissions' | 'plan' | 'acceptEdits'

export interface AgentRun {
  id: string
  parentId?: string // se for um sub-agent, id do agent principal (mesma demanda)
  title: string // título curto exibido no card (DEV-XXX ou resumo ad-hoc)
  prompt: string // prompt completo enviado ao agent
  repo: string
  type: RunType
  base: string // release | dev
  branch?: string
  worktreePath?: string
  sessionId?: string
  status: AgentStatus
  external: boolean // iniciado fora do app
  todos: TodoItem[]
  currentActivity?: string // última ação do agent (ex.: "Editando auth.php")
  // Texto sendo gerado AGORA (streaming token-a-token), exibido ao vivo com cursor.
  streaming?: { kind: 'assistant' | 'thinking'; text: string }
  activity: ActivityEntry[] // histórico curto (cauda)
  git?: GitStats
  prUrl?: string
  costUsd?: number
  model?: string
  report?: string // relatório final do agent (markdown) — última resposta do turno
  // sugestão do agent de criar um sub-agent em outro repo (detectada no output)
  suggestedSubAgent?: { repo: string; description: string }
  // pergunta pendente do agent (AskUserQuestion) para responder inline
  pendingQuestion?: { questions: AgentQuestion[] }
  // slash commands disponíveis nesta sessão (para autocomplete no input)
  commands?: SlashCommand[]
  permissionMode: PermissionMode
  startedAt: number
  updatedAt: number
  error?: string
  // Histórico: tarefa encerrada e movida para o histórico (dados preservados,
  // some das listas ativas). Restaurável. O worktree é mantido intacto.
  archived?: boolean
  archivedAt?: number
}

export interface NewRunInput {
  title: string
  context: string // descrição da demanda / DEV-XXX + detalhes
  repo: string
  type: RunType
  base: string
  model?: string
  permissionMode?: PermissionMode
  parentId?: string // vincula como sub-agent do agent principal (mesma demanda)
  // Quando presente, o agent CONTINUA o trabalho de uma branch local existente
  // (worktree sobre ela) em vez de criar uma branch nova a partir da base.
  sourceBranch?: string
  // Tarefa de REVISÃO: worktree sobre a branch, modo plan, e o prompt invoca a
  // skill /revisar-pr (só passar a branch). Implica sourceBranch.
  review?: boolean
}

export interface RepoInfo {
  name: string
  path: string
}

// Branch local de um repositório, exibida no fluxo "Iniciar de uma branch".
export interface BranchInfo {
  name: string
  relative: string // data relativa do último commit (ex.: "2 horas atrás")
  committedAt: number // timestamp do último commit (ms) — para ordenação/exibição
  subject: string // assunto do último commit
  author: string
  hasWorktree: boolean // já está em uso num worktree (continuar reutiliza ele)
}

export type FileStatus = 'added' | 'modified' | 'deleted' | 'renamed'

export interface ChangedFile {
  path: string
  additions: number
  deletions: number
  status: FileStatus
}

// Um commit produzido pelo agent (intervalo origin/<base>..HEAD do worktree).
export interface CommitInfo {
  hash: string // hash completo — usado nos comandos git
  shortHash: string // hash curto exibido na UI
  subject: string // primeira linha da mensagem
  author: string
  relative: string // data relativa (ex.: "2 horas atrás")
  additions: number
  deletions: number
  filesChanged: number
}

export interface AuthStatus {
  ok: boolean
  method: 'credentials' | 'oauth-token' | 'api-key' | 'none'
  hint?: string
}

export interface AppConfig {
  projectsDir: string
  worktreesDir: string
  skillScriptsDir: string // onde estão prepare_worktree.sh / cleanup_worktrees.sh
  defaultModel: string
  maxParallel: number
  theme: 'dark' | 'light'
}

// Eventos enviados main -> renderer
export interface FleetEvents {
  'agents:updated': AgentRun[]
}

// Canais invoke renderer -> main
export interface FleetApi {
  // listAgents devolve a versão LEVE (sem activity/report/prompt/commands) — para
  // o detalhe completo de um agent use getAgent + subscribeAgent/onAgentDetail.
  listAgents(): Promise<AgentRun[]>
  getAgent(id: string): Promise<AgentRun | null>
  subscribeAgent(id: string | null): Promise<void>
  listRepos(): Promise<RepoInfo[]>
  // query opcional: filtra por nome/assunto; retorna no máximo as 10 mais recentes.
  listBranches(repo: string, query?: string): Promise<BranchInfo[]>
  listCommands(): Promise<SlashCommand[]>
  launch(input: NewRunInput): Promise<AgentRun>
  stop(id: string): Promise<void>
  send(id: string, message: string): Promise<void>
  resumeAgent(id: string): Promise<void>
  complete(id: string): Promise<void>
  archiveAgent(id: string): Promise<void>
  restoreAgent(id: string): Promise<void>
  setMode(id: string, mode: PermissionMode): Promise<void>
  openPR(id: string): Promise<void>
  cleanup(id: string): Promise<void>
  deleteAgent(id: string): Promise<void>
  dismissSuggestion(id: string): Promise<void>
  getDiff(id: string): Promise<string>
  getChangedFiles(id: string): Promise<ChangedFile[]>
  getCommits(id: string): Promise<CommitInfo[]>
  getBranchUrl(id: string): Promise<string | null>
  getCommitFiles(id: string, hash: string): Promise<ChangedFile[]>
  getCommitDiff(id: string, hash: string): Promise<string>
  openExternal(url: string): Promise<void>
  removeCard(id: string): Promise<void>
  authStatus(): Promise<AuthStatus>
  pickFolder(defaultPath?: string): Promise<string | null>
  isFirstRun(): Promise<boolean>
  getConfig(): Promise<AppConfig>
  setConfig(patch: Partial<AppConfig>): Promise<AppConfig>
  onAgentsUpdated(cb: (agents: AgentRun[]) => void): () => void
  onAgentDetail(cb: (run: AgentRun | null) => void): () => void
}
