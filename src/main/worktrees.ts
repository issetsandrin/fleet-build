import { execFile } from 'child_process'
import { app } from 'electron'
import { existsSync, readdirSync, statSync } from 'fs'
import { join } from 'path'
import { promisify } from 'util'
import type { RepoInfo, RunType } from '@shared/types'
import { getConfig } from './config'

const pexec = promisify(execFile)

/**
 * Resolve um script de worktree. Prioriza um diretório custom em config
 * (skillScriptsDir, se existir) e cai para os scripts EMPACOTADOS no app —
 * assim o app funciona em qualquer máquina, sem depender da skill pessoal.
 */
function resolveScript(name: string): string {
  const custom = getConfig().skillScriptsDir
  if (custom && existsSync(join(custom, name))) return join(custom, name)
  const base = app.isPackaged
    ? join(process.resourcesPath, 'scripts')
    : join(app.getAppPath(), 'resources', 'scripts')
  return join(base, name)
}

/** Variáveis de ambiente que parametrizam os scripts (genéricas, da config). */
function scriptEnv(): NodeJS.ProcessEnv {
  const cfg = getConfig()
  return { ...process.env, PROJECTS_DIR: cfg.projectsDir, WORKTREES_DIR: cfg.worktreesDir }
}

/** Lista os repositórios git diretamente sob projectsDir (cada um é um repo principal). */
export function listRepos(): RepoInfo[] {
  const { projectsDir } = getConfig()
  if (!existsSync(projectsDir)) return []
  const out: RepoInfo[] = []
  for (const name of readdirSync(projectsDir)) {
    if (name.startsWith('.')) continue
    const path = join(projectsDir, name)
    try {
      if (statSync(path).isDirectory() && existsSync(join(path, '.git'))) {
        out.push({ name, path })
      }
    } catch {
      // ignora entradas inacessíveis
    }
  }
  return out.sort((a, b) => a.name.localeCompare(b.name))
}

export interface PrepareResult {
  worktreePath: string
  branch: string
}

/**
 * Garante que a branch base existe no remote; se não, cai para o branch default
 * do repositório (main/master). Evita "couldn't find remote ref dev" em repos
 * que não seguem a convenção dev/release.
 */
async function resolveBase(repoDir: string, base: string): Promise<string> {
  const exists = async (b: string): Promise<boolean> => {
    try {
      const { stdout } = await pexec('git', ['-C', repoDir, 'ls-remote', '--heads', 'origin', b])
      return stdout.trim().length > 0
    } catch {
      return false
    }
  }
  if (await exists(base)) return base
  // descobre o branch default do remote (origin/HEAD -> main/master/…)
  try {
    const { stdout } = await pexec('git', ['-C', repoDir, 'ls-remote', '--symref', 'origin', 'HEAD'])
    const m = stdout.match(/ref:\s*refs\/heads\/(\S+)\s+HEAD/)
    if (m && (await exists(m[1]))) return m[1]
  } catch {
    /* segue para os fallbacks */
  }
  for (const fb of ['main', 'master', 'dev', 'develop']) {
    if (fb !== base && (await exists(fb))) return fb
  }
  return base // deixa o script falhar com mensagem clara se nada existir
}

/**
 * Cria (ou reutiliza) o worktree isolado da demanda chamando prepare_worktree.sh.
 * Retorna o caminho do worktree (linha WORKTREE_PATH=) e a branch resultante.
 */
export async function prepareWorktree(opts: {
  repo: string
  task: string // DEV-XXX ou adhoc-<slug>
  slug: string
  type: RunType
  base: string
}): Promise<PrepareResult> {
  const script = resolveScript('prepare_worktree.sh')
  if (!existsSync(script)) {
    throw new Error(`Script de worktree não encontrado: ${script}`)
  }
  const repoDir = join(getConfig().projectsDir, opts.repo)
  const base = await resolveBase(repoDir, opts.base)
  const args = [
    script,
    '--repo',
    opts.repo,
    '--task',
    opts.task,
    '--slug',
    opts.slug,
    '--type',
    opts.type,
    '--base',
    base
  ]
  const { stdout } = await pexec('bash', args, {
    env: scriptEnv(),
    maxBuffer: 1024 * 1024 * 8
  })
  const line = stdout
    .split('\n')
    .reverse()
    .find((l) => l.startsWith('WORKTREE_PATH='))
  if (!line) throw new Error('prepare_worktree.sh não retornou WORKTREE_PATH')
  const worktreePath = line.slice('WORKTREE_PATH='.length).trim()
  // a branch é derivada pelo script; lemos do worktree para ter o valor real
  let branch = ''
  try {
    const { stdout: b } = await pexec('git', ['-C', worktreePath, 'rev-parse', '--abbrev-ref', 'HEAD'])
    branch = b.trim()
  } catch {
    branch = `${opts.type}/${opts.task}`
  }
  return { worktreePath, branch }
}

/** Remove o worktree chamando cleanup_worktrees.sh (force = mesmo com alterações). */
export async function cleanupWorktree(task: string, force = false): Promise<void> {
  const script = resolveScript('cleanup_worktrees.sh')
  if (!existsSync(script)) return
  const args = [script, '--task', task]
  if (force) args.push('--force')
  await pexec('bash', args, { env: scriptEnv() })
}

/** Gera um slug kebab-case curto a partir de um texto livre. */
export function slugify(text: string, max = 50): string {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, max)
    .replace(/-+$/g, '')
}

const TASK_RE = /\b((?:DEV|SUP|IMPL)-\d+)\b/i

/** Extrai um identificador da demanda: DEV-XXX se houver, senão adhoc-<slug>. */
export function deriveTaskId(title: string, context: string): string {
  const m = (title + ' ' + context).match(TASK_RE)
  if (m) return m[1].toUpperCase()
  return 'adhoc-' + slugify(title || context, 40)
}
