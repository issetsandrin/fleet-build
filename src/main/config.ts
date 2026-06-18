import { app } from 'electron'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs'
import { homedir } from 'os'
import { join } from 'path'
import type { AppConfig } from '@shared/types'

const HOME = homedir()

function defaults(): AppConfig {
  const projectsDir = join(HOME, 'projects')
  return {
    projectsDir,
    worktreesDir: join(projectsDir, '.worktrees'),
    // vazio = usa os scripts de worktree empacotados no app (portável).
    // preencha apenas para apontar a um diretório de scripts custom.
    skillScriptsDir: '',
    defaultModel: 'sonnet',
    maxParallel: 3,
    editorCommand: 'code',
    theme: 'dark' // V2 estilo Conductor: escuro por padrão
  }
}

let cached: AppConfig | null = null

function configPath(): string {
  const dir = app.getPath('userData')
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true })
  return join(dir, 'config.json')
}

/** Primeiro uso = ainda não existe config salva (usuário nunca configurou). */
export function isFirstRun(): boolean {
  return !existsSync(configPath())
}

export function getConfig(): AppConfig {
  if (cached) return cached
  const path = configPath()
  if (existsSync(path)) {
    try {
      const onDisk = JSON.parse(readFileSync(path, 'utf8')) as Partial<AppConfig>
      const cfg: AppConfig = { ...defaults(), ...onDisk }
      cached = cfg
      return cfg
    } catch {
      // arquivo corrompido — recai no default
    }
  }
  const cfg = defaults()
  cached = cfg
  return cfg
}

export function setConfig(patch: Partial<AppConfig>): AppConfig {
  cached = { ...getConfig(), ...patch }
  writeFileSync(configPath(), JSON.stringify(cached, null, 2), 'utf8')
  return cached
}
