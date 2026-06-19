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
  kind: 'assistant' | 'tool' | 'output' | 'thinking' | 'system' | 'result' | 'error' | 'prompt'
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
}

export interface RepoInfo {
  name: string
  path: string
}

export type FileStatus = 'added' | 'modified' | 'deleted' | 'renamed'

export interface ChangedFile {
  path: string
  additions: number
  deletions: number
  status: FileStatus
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
  listAgents(): Promise<AgentRun[]>
  listRepos(): Promise<RepoInfo[]>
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
  openExternal(url: string): Promise<void>
  removeCard(id: string): Promise<void>
  authStatus(): Promise<AuthStatus>
  pickFolder(defaultPath?: string): Promise<string | null>
  isFirstRun(): Promise<boolean>
  getConfig(): Promise<AppConfig>
  setConfig(patch: Partial<AppConfig>): Promise<AppConfig>
  onAgentsUpdated(cb: (agents: AgentRun[]) => void): () => void
}
