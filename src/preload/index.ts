import { contextBridge, ipcRenderer } from 'electron'
import type {
  AgentRun,
  AppConfig,
  AuthStatus,
  FleetApi,
  NewRunInput,
  RepoInfo
} from '@shared/types'

const api: FleetApi = {
  listAgents: () => ipcRenderer.invoke('agents:list'),
  getAgent: (id: string) => ipcRenderer.invoke('agent:get', id),
  subscribeAgent: (id: string | null) => ipcRenderer.invoke('agent:subscribe', id),
  listRepos: () => ipcRenderer.invoke('repos:list'),
  listBranches: (repo: string, query?: string) =>
    ipcRenderer.invoke('branches:list', repo, query),
  listCommands: () => ipcRenderer.invoke('commands:list'),
  launch: (input: NewRunInput) => ipcRenderer.invoke('agent:launch', input),
  stop: (id: string) => ipcRenderer.invoke('agent:stop', id),
  send: (id: string, message: string) => ipcRenderer.invoke('agent:send', id, message),
  resumeAgent: (id: string) => ipcRenderer.invoke('agent:resume', id),
  complete: (id: string) => ipcRenderer.invoke('agent:complete', id),
  archiveAgent: (id: string) => ipcRenderer.invoke('agent:archive', id),
  restoreAgent: (id: string) => ipcRenderer.invoke('agent:restore', id),
  setMode: (id: string, mode) => ipcRenderer.invoke('agent:setMode', id, mode),
  openPR: (id: string) => ipcRenderer.invoke('agent:openPR', id),
  cleanup: (id: string) => ipcRenderer.invoke('agent:cleanup', id),
  deleteAgent: (id: string) => ipcRenderer.invoke('agent:delete', id),
  dismissSuggestion: (id: string) => ipcRenderer.invoke('agent:dismissSuggestion', id),
  getDiff: (id: string) => ipcRenderer.invoke('agent:diff', id),
  getChangedFiles: (id: string) => ipcRenderer.invoke('agent:changedFiles', id),
  getCommits: (id: string) => ipcRenderer.invoke('agent:commits', id),
  getBranchUrl: (id: string) => ipcRenderer.invoke('agent:branchUrl', id),
  getCommitFiles: (id: string, hash: string) => ipcRenderer.invoke('agent:commitFiles', id, hash),
  getCommitDiff: (id: string, hash: string) => ipcRenderer.invoke('agent:commitDiff', id, hash),
  openExternal: (url: string) => ipcRenderer.invoke('shell:openExternal', url),
  removeCard: (id: string) => ipcRenderer.invoke('agent:removeCard', id),
  authStatus: () => ipcRenderer.invoke('auth:status'),
  pickFolder: (defaultPath?: string) => ipcRenderer.invoke('dialog:pickFolder', defaultPath),
  isFirstRun: () => ipcRenderer.invoke('config:isFirstRun'),
  getConfig: () => ipcRenderer.invoke('config:get'),
  setConfig: (patch: Partial<AppConfig>) => ipcRenderer.invoke('config:set', patch),
  onAgentsUpdated: (cb: (agents: AgentRun[]) => void) => {
    const listener = (_e: unknown, agents: AgentRun[]): void => cb(agents)
    ipcRenderer.on('agents:updated', listener)
    return () => ipcRenderer.removeListener('agents:updated', listener)
  },
  onAgentDetail: (cb: (run: AgentRun | null) => void) => {
    const listener = (_e: unknown, run: AgentRun | null): void => cb(run)
    ipcRenderer.on('agent:detail', listener)
    return () => ipcRenderer.removeListener('agent:detail', listener)
  }
}

contextBridge.exposeInMainWorld('fleet', api)

// tipos auxiliares re-exportados para o renderer
export type { AgentRun, RepoInfo, AuthStatus }
