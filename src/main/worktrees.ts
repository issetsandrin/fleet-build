import { execFile } from 'child_process'
import { app } from 'electron'
import { existsSync, readdirSync, statSync } from 'fs'
import { join } from 'path'
import { promisify } from 'util'
import type { BranchInfo, RepoInfo, RunType } from '@shared/types'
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

// Branches que são "base" (ponto de partida de tarefas novas) — ocultadas da
// lista de "Iniciar de uma branch", que foca em branches de trabalho.
const BASE_BRANCHES = new Set(['main', 'master', 'dev', 'develop', 'release'])

// Separador de unidade (US, 0x1F): nunca aparece em nomes/assuntos de commit.
const US = String.fromCharCode(31)

// Quantas branches retornar: as N mais recentes (ou as N que casam com a busca).
// Repos podem ter centenas de branches locais — a UI busca incrementalmente.
const BRANCH_LIMIT = 10

/**
 * Lista as branches LOCAIS de trabalho de um repo (exclui as bases), ordenadas
 * pelo commit mais recente, marcando quais já estão em uso num worktree —
 * continuar a partir delas reutiliza o worktree em vez de criar outro.
 *
 * Retorna no máximo BRANCH_LIMIT itens: por padrão as mais recentes; com `query`,
 * as mais recentes que casam (no nome ou no assunto do último commit).
 */
export async function listBranches(repo: string, query?: string): Promise<BranchInfo[]> {
  const repoDir = join(getConfig().projectsDir, repo)
  if (!existsSync(join(repoDir, '.git'))) return []
  const q = (query || '').trim().toLowerCase()

  // Quais branches estão checadas em algum worktree (inclui o repo principal).
  const checkedOut = new Set<string>()
  try {
    const { stdout } = await pexec('git', ['-C', repoDir, 'worktree', 'list', '--porcelain'])
    for (const line of stdout.split('\n')) {
      const m = line.match(/^branch refs\/heads\/(.+)$/)
      if (m) checkedOut.add(m[1])
    }
  } catch {
    /* sem info de worktree — segue sem o marcador */
  }

  const fmt = ['%(refname:short)', '%(committerdate:relative)', '%(committerdate:unix)', '%(subject)', '%(authorname)'].join('%1f')
  let raw = ''
  try {
    const { stdout } = await pexec(
      'git',
      ['-C', repoDir, 'for-each-ref', '--sort=-committerdate', 'refs/heads/', `--format=${fmt}`],
      { maxBuffer: 1024 * 1024 * 8 }
    )
    raw = stdout
  } catch {
    return []
  }

  const out: BranchInfo[] = []
  for (const line of raw.split('\n')) {
    if (!line.trim()) continue
    const [name, relative, unix, subject, author] = line.split(US)
    if (!name || BASE_BRANCHES.has(name)) continue
    // Filtro pela busca (nome ou assunto do commit), antes do corte por limite.
    if (q && !name.toLowerCase().includes(q) && !(subject || '').toLowerCase().includes(q)) continue
    out.push({
      name,
      relative: relative || '',
      committedAt: (Number(unix) || 0) * 1000,
      subject: subject || '',
      author: author || '',
      hasWorktree: checkedOut.has(name)
    })
    if (out.length >= BRANCH_LIMIT) break // já ordenado por recência: corta no topo
  }
  return out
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

/**
 * Cria (ou reutiliza) um worktree sobre uma branch local JÁ EXISTENTE — usado
 * pelo fluxo "Iniciar de uma branch". Se a branch já está checada em algum
 * worktree, o script o reutiliza; caso contrário cria um worktree novo sobre ela.
 */
export async function prepareWorktreeFromBranch(opts: {
  repo: string
  branch: string
}): Promise<PrepareResult> {
  const script = resolveScript('prepare_worktree.sh')
  if (!existsSync(script)) {
    throw new Error(`Script de worktree não encontrado: ${script}`)
  }
  const args = [script, '--repo', opts.repo, '--source-branch', opts.branch]
  const { stdout } = await pexec('bash', args, { env: scriptEnv(), maxBuffer: 1024 * 1024 * 8 })
  const line = stdout
    .split('\n')
    .reverse()
    .find((l) => l.startsWith('WORKTREE_PATH='))
  if (!line) throw new Error('prepare_worktree.sh não retornou WORKTREE_PATH')
  const worktreePath = line.slice('WORKTREE_PATH='.length).trim()
  let branch = opts.branch
  try {
    const { stdout: b } = await pexec('git', ['-C', worktreePath, 'rev-parse', '--abbrev-ref', 'HEAD'])
    branch = b.trim() || opts.branch
  } catch {
    /* mantém o nome informado */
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

/**
 * Slug descritivo que compõe a branch DEPOIS do código (type/DEV-XXX-<slug>).
 * Remove o próprio código da task do texto para não duplicá-lo — o título quase
 * sempre começa com "DEV-6777 ...", o que geraria "DEV-6777-dev-6777-...".
 * Para demandas adhoc o taskId já é um slug descritivo, então não acrescenta nada.
 */
export function branchSlug(title: string, context: string, taskId: string): string {
  if (taskId.startsWith('adhoc-')) return ''
  const text = (title || context).replace(/\b(?:DEV|SUP|IMPL)-\d+\b/gi, ' ')
  return slugify(text, 40)
}
