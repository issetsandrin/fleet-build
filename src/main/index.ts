import { app, BrowserWindow, shell } from 'electron'
import { existsSync } from 'fs'
import { join } from 'path'
import chokidar from 'chokidar'
import { agentManager } from './agent-manager'
import { getConfig } from './config'
import { registerIpc } from './ipc'
import { store } from './store'

let mainWindow: BrowserWindow | null = null
let ticker: NodeJS.Timeout | null = null

function broadcast(): void {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('agents:updated', store.list())
  }
}

// Coalesce atualizações frequentes (stream do agent) num único push ~8x/s.
let broadcastPending: NodeJS.Timeout | null = null
function scheduleBroadcast(): void {
  if (broadcastPending) return
  broadcastPending = setTimeout(() => {
    broadcastPending = null
    broadcast()
  }, 120)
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

/** Refresca métricas de git + plano (transcript) dos runs gerenciados. */
async function tick(): Promise<void> {
  const managed = store.list().filter((r) => !r.external && r.worktreePath)
  await Promise.all(
    managed.flatMap((r) => [agentManager.refreshGit(r.id), agentManager.refreshPlan(r.id)])
  )
}

function startWatchers(): void {
  store.on('changed', scheduleBroadcast)

  // Poll periódico (git stats não disparam eventos de FS confiáveis no root).
  ticker = setInterval(() => void tick(), 4000)
  void tick()

  // Detecta criação/remoção de worktrees rapidamente.
  const { worktreesDir } = getConfig()
  if (existsSync(worktreesDir)) {
    chokidar
      .watch(worktreesDir, { depth: 0, ignoreInitial: true, persistent: true })
      .on('addDir', () => void tick())
      .on('unlinkDir', () => void tick())
  }
}

app.whenReady().then(() => {
  store.init()
  registerIpc()
  startWatchers()
  createWindow()
  // popula o autocomplete de slash commands em background (probe leve)
  void agentManager.ensureCommands()

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('window-all-closed', () => {
  if (ticker) clearInterval(ticker)
  if (process.platform !== 'darwin') app.quit()
})
