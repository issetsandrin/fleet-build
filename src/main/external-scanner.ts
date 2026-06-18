import { existsSync, readdirSync, statSync } from 'fs'
import { join } from 'path'
import type { AgentRun } from '@shared/types'
import { getConfig } from './config'
import { computeGitStats } from './git'

/**
 * Descobre worktrees em ~/projects/.worktrees que NÃO foram criados pelo app
 * (ex.: iniciados pela skill orquestrar-tasks no terminal) e os expõe como
 * cards somente-leitura, para o painel mostrar "tudo que está em andamento".
 *
 * O vínculo com a sessão Claude original não é confiável a partir do disco,
 * então o card externo mostra repo/branch/commits (git), sem controle de processo.
 */
export async function scanExternal(managedWorktrees: Set<string>): Promise<AgentRun[]> {
  const { worktreesDir } = getConfig()
  if (!existsSync(worktreesDir)) return []

  const out: AgentRun[] = []
  for (const name of readdirSync(worktreesDir)) {
    const path = join(worktreesDir, name)
    try {
      if (!statSync(path).isDirectory()) continue
      if (!existsSync(join(path, '.git'))) continue
      if (managedWorktrees.has(path)) continue // já é gerenciado pelo app
    } catch {
      continue
    }

    const [repo, task] = name.split('__')
    let git
    try {
      git = await computeGitStats(path)
    } catch {
      git = undefined
    }
    let mtime = Date.now()
    try {
      mtime = statSync(path).mtimeMs
    } catch {
      /* noop */
    }

    out.push({
      id: 'ext:' + name,
      title: task || name,
      prompt: '',
      repo: repo || '?',
      type: git?.branch?.startsWith('feature/') ? 'feature' : 'hotfix',
      base: git?.base || 'release',
      branch: git?.branch,
      worktreePath: path,
      status: 'external',
      external: true,
      todos: [],
      activity: [],
      permissionMode: 'bypassPermissions',
      git,
      startedAt: mtime,
      updatedAt: mtime
    })
  }
  return out
}
