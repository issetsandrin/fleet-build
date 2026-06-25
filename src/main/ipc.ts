import { dialog, ipcMain, shell } from 'electron'
import type { AppConfig, NewRunInput, PermissionMode } from '@shared/types'
import { agentManager } from './agent-manager'
import { authStatus } from './auth'
import { getConfig, isFirstRun, setConfig } from './config'
import { store } from './store'
import { listBranches, listRepos } from './worktrees'

/** Registra todos os canais invoke renderer -> main. */
export function registerIpc(): void {
  ipcMain.handle('agents:list', () => store.listSummary())
  ipcMain.handle('agent:get', (_e, id: string) => store.getAny(id) ?? null)
  ipcMain.handle('repos:list', () => listRepos())
  ipcMain.handle('branches:list', (_e, repo: string, query?: string) => listBranches(repo, query))
  ipcMain.handle('commands:list', () => agentManager.getCommands())

  ipcMain.handle('agent:launch', (_e, input: NewRunInput) => agentManager.launch(input))
  ipcMain.handle('agent:stop', (_e, id: string) => agentManager.stop(id))
  ipcMain.handle('agent:send', (_e, id: string, message: string) => agentManager.send(id, message))
  ipcMain.handle('agent:setMode', (_e, id: string, mode: PermissionMode) =>
    agentManager.setMode(id, mode)
  )
  ipcMain.handle('agent:resume', (_e, id: string) => agentManager.resumeAgent(id))
  ipcMain.handle('agent:complete', (_e, id: string) => agentManager.completeAgent(id))
  ipcMain.handle('agent:archive', (_e, id: string) => agentManager.archiveAgent(id))
  ipcMain.handle('agent:restore', (_e, id: string) => agentManager.restoreAgent(id))
  ipcMain.handle('agent:openPR', (_e, id: string) => agentManager.openPR(id))
  ipcMain.handle('agent:cleanup', (_e, id: string) => agentManager.cleanup(id))
  ipcMain.handle('agent:delete', (_e, id: string) => agentManager.deleteAgent(id))
  ipcMain.handle('agent:dismissSuggestion', (_e, id: string) => agentManager.dismissSuggestion(id))
  ipcMain.handle('agent:diff', (_e, id: string) => agentManager.getDiff(id))
  ipcMain.handle('agent:changedFiles', (_e, id: string) => agentManager.getChangedFiles(id))
  ipcMain.handle('agent:commits', (_e, id: string) => agentManager.getCommits(id))
  ipcMain.handle('agent:branchUrl', (_e, id: string) => agentManager.getBranchUrl(id))
  ipcMain.handle('agent:commitFiles', (_e, id: string, hash: string) =>
    agentManager.getCommitFiles(id, hash)
  )
  ipcMain.handle('agent:commitDiff', (_e, id: string, hash: string) =>
    agentManager.getCommitDiff(id, hash)
  )
  ipcMain.handle('agent:removeCard', (_e, id: string) => agentManager.removeCard(id))

  ipcMain.handle('shell:openExternal', (_e, url: string) => shell.openExternal(url))

  ipcMain.handle('auth:status', () => authStatus())
  ipcMain.handle('dialog:pickFolder', async (_e, defaultPath?: string) => {
    const res = await dialog.showOpenDialog({
      properties: ['openDirectory', 'createDirectory'],
      ...(defaultPath ? { defaultPath } : {})
    })
    return res.canceled || !res.filePaths[0] ? null : res.filePaths[0]
  })

  ipcMain.handle('config:isFirstRun', () => isFirstRun())
  ipcMain.handle('config:get', () => getConfig())
  ipcMain.handle('config:set', (_e, patch: Partial<AppConfig>) => setConfig(patch))
}
