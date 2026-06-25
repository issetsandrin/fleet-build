import { app, BrowserWindow, ipcMain, shell } from 'electron'
import { existsSync } from 'fs'
import { join } from 'path'
import chokidar from 'chokidar'
import { agentManager } from './agent-manager'
import { getConfig } from './config'
import { registerIpc } from './ipc'
import { store } from './store'

let mainWindow: BrowserWindow | null = null
let tickerFast: NodeJS.Timeout | null = null
let tickerSlow: NodeJS.Timeout | null = null
// Agent atualmente aberto na UI: só ele recebe o detalhe completo (activity etc.).
let subscribedId: string | null = null
let lastDetailUpdatedAt = -1

/** Push do detalhe completo do agent selecionado (evita reenviar se nada mudou). */
function pushDetail(force = false): void {
  if (!mainWindow || mainWindow.isDestroyed() || !subscribedId) return
  const full = store.getAny(subscribedId)
  if (!full) {
    mainWindow.webContents.send('agent:detail', null)
    lastDetailUpdatedAt = -1
    return
  }
  if (!force && full.updatedAt === lastDetailUpdatedAt) return
  lastDetailUpdatedAt = full.updatedAt
  mainWindow.webContents.send('agent:detail', full)
}

function broadcast(): void {
  if (!mainWindow || mainWindow.isDestroyed()) return
  // Lista leve para todos os cards + detalhe completo só do agent selecionado.
  mainWindow.webContents.send('agents:updated', store.listSummary())
  pushDetail()
}

// Coalesce atualizações frequentes (stream do agent) num único push ~6x/s.
let broadcastPending: NodeJS.Timeout | null = null
function scheduleBroadcast(): void {
  if (broadcastPending) return
  broadcastPending = setTimeout(() => {
    broadcastPending = null
    broadcast()
  }, 160)
}

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 860,
    minWidth: 560,
    minHeight: 460,
    backgroundColor: '#0b1120',
    show: false,
    title: 'VersoFleet',
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: false,
      contextIsolation: true,
      nodeIntegration: false
    }
  })

  mainWindow.on('ready-to-show', () => mainWindow?.show())

  // Links externos (PR, etc.) abrem no navegador padrão, não numa janela do app.
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('http://') || url.startsWith('https://')) void shell.openExternal(url)
    return { action: 'deny' }
  })

  if (process.env['ELECTRON_RENDERER_URL']) {
    mainWindow.loadURL(process.env['ELECTRON_RENDERER_URL'])
  } else {
    mainWindow.loadFile(join(__dirname, '../renderer/index.html'))
  }
}

/** Executa `fn` sobre `items` com no máximo `limit` em paralelo — evita disparar
 *  uma rajada de processos `git` de uma vez quando há muitos agents. */
async function mapPool<T>(items: T[], limit: number, fn: (item: T) => Promise<void>): Promise<void> {
  let i = 0
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (i < items.length) {
      const item = items[i++]
      await fn(item)
    }
  })
  await Promise.all(workers)
}

const isActive = (s: string): boolean => s === 'running' || s === 'starting'

/** Tick RÁPIDO: só agents ativos (running/starting) — git + plano (transcript).
 *  É onde o estado realmente muda, então roda em alta frequência. */
async function tickActive(): Promise<void> {
  const active = store
    .list()
    .filter((r) => !r.external && !r.archived && r.worktreePath && isActive(r.status))
  await mapPool(active, 4, async (r) => {
    await agentManager.refreshGit(r.id)
    await agentManager.refreshPlan(r.id)
  })
}

/** Tick LENTO: todos os gerenciados não-arquivados — só git. Captura drift de
 *  quem está parado (checkpoint/paused/completed/error: commits manuais, estado
 *  final do diff) sem manter a rajada de `git` de antes a cada poucos segundos. */
async function tickAll(): Promise<void> {
  const managed = store.list().filter((r) => !r.external && !r.archived && r.worktreePath)
  await mapPool(managed, 4, (r) => agentManager.refreshGit(r.id))
}

function startWatchers(): void {
  store.on('changed', scheduleBroadcast)

  // Poll periódico (git stats não disparam eventos de FS confiáveis no root).
  // Dois ritmos: ativos com frequência alta; todos (drift) com frequência baixa.
  tickerFast = setInterval(() => void tickActive(), 5000)
  tickerSlow = setInterval(() => void tickAll(), 30000)
  void tickAll()

  // Detecta criação/remoção de worktrees rapidamente.
  const { worktreesDir } = getConfig()
  if (existsSync(worktreesDir)) {
    chokidar
      .watch(worktreesDir, { depth: 0, ignoreInitial: true, persistent: true })
      .on('addDir', () => void tickAll())
      .on('unlinkDir', () => void tickAll())
  }
}

app.whenReady().then(() => {
  store.init()
  registerIpc()
  // A UI informa qual agent está aberto; só dele enviamos o detalhe completo.
  ipcMain.handle('agent:subscribe', (_e, id: string | null) => {
    subscribedId = id
    lastDetailUpdatedAt = -1
    pushDetail(true)
  })
  startWatchers()
  createWindow()
  // popula o autocomplete de slash commands em background (probe leve)
  void agentManager.ensureCommands()

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

// Garante que a última versão do estado vá para o disco (o persist é debounced).
// No encerramento usamos a versão SÍNCRONA — o processo pode morrer antes de um
// flush assíncrono completar.
app.on('before-quit', () => store.flushSync())

app.on('window-all-closed', () => {
  if (tickerFast) clearInterval(tickerFast)
  if (tickerSlow) clearInterval(tickerSlow)
  store.flushSync()
  if (process.platform !== 'darwin') app.quit()
})
