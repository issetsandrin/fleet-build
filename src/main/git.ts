import { execFile } from 'child_process'
import { promisify } from 'util'
import type { GitStats } from '@shared/types'

const pexec = promisify(execFile)

async function git(cwd: string, args: string[]): Promise<string> {
  const { stdout } = await pexec('git', ['-C', cwd, ...args], { maxBuffer: 1024 * 1024 * 8 })
  return stdout.trim()
}

/** Infere a branch base quando não informada, a partir do prefixo da branch. */
export function inferBase(branch: string): string {
  if (branch.startsWith('feature/')) return 'dev'
  return 'release' // hotfix/bugfix e desconhecidos partem de release
}

// Separador de unidade (US, 0x1F): nunca aparece em mensagens de commit.
const US = String.fromCharCode(31)

/**
 * Calcula as métricas exibidas no card a partir de um worktree.
 * `commitsAhead` usa origin/<base>..HEAD = exatamente o que o agent produziu,
 * e não o histórico inteiro do repo.
 */
export async function computeGitStats(worktreePath: string, base?: string): Promise<GitStats> {
  const branch = await git(worktreePath, ['rev-parse', '--abbrev-ref', 'HEAD']).catch(() => '?')
  const resolvedBase = base || inferBase(branch)
  const baseRef = `origin/${resolvedBase}`

  // Confirma que a base existe localmente; senão zera as métricas comparativas.
  const hasBase = await git(worktreePath, ['rev-parse', '--verify', '--quiet', baseRef])
    .then(() => true)
    .catch(() => false)

  let commitsAhead = 0
  let filesChanged = 0
  let insertions = 0
  let deletions = 0
  let lastCommit: GitStats['lastCommit']

  if (hasBase) {
    commitsAhead = Number(
      await git(worktreePath, ['rev-list', '--count', `${baseRef}..HEAD`]).catch(() => '0')
    )
    const shortstat = await git(worktreePath, [
      '--no-pager',
      'diff',
      '--shortstat',
      `${baseRef}...HEAD`
    ]).catch(() => '')
    const fm = shortstat.match(/(\d+) files? changed/)
    const im = shortstat.match(/(\d+) insertions?\(\+\)/)
    const dm = shortstat.match(/(\d+) deletions?\(-\)/)
    filesChanged = fm ? Number(fm[1]) : 0
    insertions = im ? Number(im[1]) : 0
    deletions = dm ? Number(dm[1]) : 0
  }

  const logLine = await git(worktreePath, [
    '--no-pager',
    'log',
    '-1',
    `--pretty=%h%x1f%an%x1f%ar%x1f%s`
  ]).catch(() => '')
  if (logLine) {
    const [hash, author, relative, subject] = logLine.split(US)
    lastCommit = { hash, author, relative, subject }
  }

  const porcelain = await git(worktreePath, ['status', '--porcelain']).catch(() => '')
  const uncommitted = porcelain ? porcelain.split('\n').filter(Boolean).length : 0

  return {
    branch,
    base: resolvedBase,
    commitsAhead,
    lastCommit,
    filesChanged,
    insertions,
    deletions,
    uncommitted
  }
}

export type FileStatus = 'added' | 'modified' | 'deleted' | 'renamed'

export interface ChangedFile {
  path: string
  additions: number
  deletions: number
  status: FileStatus
}

const STATUS_MAP: Record<string, FileStatus> = {
  A: 'added',
  M: 'modified',
  D: 'deleted',
  R: 'renamed',
  C: 'added'
}

/** Lista os arquivos alterados (commitados + working) com +adds/-dels e status por arquivo. */
export async function listChangedFiles(worktreePath: string, base?: string): Promise<ChangedFile[]> {
  const branch = await git(worktreePath, ['rev-parse', '--abbrev-ref', 'HEAD']).catch(() => '?')
  const baseRef = `origin/${base || inferBase(branch)}`
  const map = new Map<string, ChangedFile>()

  const addNumstat = (raw: string): void => {
    for (const line of raw.split('\n')) {
      const m = line.match(/^(\d+|-)\t(\d+|-)\t(.+)$/)
      if (!m) continue
      const path = m[3]
      const cur = map.get(path) || { path, additions: 0, deletions: 0, status: 'modified' as FileStatus }
      cur.additions += m[1] === '-' ? 0 : Number(m[1])
      cur.deletions += m[2] === '-' ? 0 : Number(m[2])
      map.set(path, cur)
    }
  }
  const addStatus = (raw: string): void => {
    for (const line of raw.split('\n')) {
      const parts = line.split('\t')
      if (parts.length < 2) continue
      const code = parts[0][0] // A, M, D, R100…
      const path = parts[parts.length - 1] // renomeado: usa o novo path
      const cur = map.get(path)
      const status = STATUS_MAP[code] || 'modified'
      if (cur) cur.status = status
      else map.set(path, { path, additions: 0, deletions: 0, status })
    }
  }

  addNumstat(await git(worktreePath, ['--no-pager', 'diff', '--numstat', `${baseRef}...HEAD`]).catch(() => ''))
  addNumstat(await git(worktreePath, ['--no-pager', 'diff', '--numstat']).catch(() => ''))
  addStatus(await git(worktreePath, ['--no-pager', 'diff', '--name-status', `${baseRef}...HEAD`]).catch(() => ''))
  addStatus(await git(worktreePath, ['--no-pager', 'diff', '--name-status']).catch(() => ''))

  return [...map.values()].sort((a, b) => a.path.localeCompare(b.path))
}

/** Diff completo do worktree contra a base, para a visualização de diff. */
export async function fullDiff(worktreePath: string, base?: string): Promise<string> {
  const branch = await git(worktreePath, ['rev-parse', '--abbrev-ref', 'HEAD']).catch(() => '?')
  const baseRef = `origin/${base || inferBase(branch)}`
  const committed = await git(worktreePath, ['--no-pager', 'diff', `${baseRef}...HEAD`]).catch(
    () => ''
  )
  const working = await git(worktreePath, ['--no-pager', 'diff']).catch(() => '')
  return [committed, working].filter(Boolean).join('\n') || '(sem alterações)'
}
