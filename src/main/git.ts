import { execFile } from 'child_process'
import { promisify } from 'util'
import type { CommitInfo, GitStats } from '@shared/types'

const pexec = promisify(execFile)

async function git(cwd: string, args: string[]): Promise<string> {
  const { stdout } = await pexec('git', ['-C', cwd, ...args], { maxBuffer: 1024 * 1024 * 8 })
  return stdout.trim()
}

/** Infere a branch base quando não informada, a partir do prefixo da branch. */
export function inferBase(branch: string): string {
  if (/^feat(ure)?\//.test(branch)) return 'dev'
  return 'release' // hotfix/bugfix e desconhecidos partem de release
}

/**
 * Converte o remote `origin` num link web para a branch (Bitbucket Cloud).
 * Aceita remotes SSH (`git@host:ws/repo.git`, `ssh://git@host/ws/repo.git`) e
 * HTTPS (`https://user@host/ws/repo.git`). Retorna null quando não há remote,
 * não é Bitbucket ou o formato é desconhecido.
 */
export async function branchWebUrl(worktreePath: string, branch: string): Promise<string | null> {
  const remote = await git(worktreePath, ['remote', 'get-url', 'origin']).catch(() => '')
  if (!remote) return null
  const m =
    /^git@([^:]+):(.+?)(?:\.git)?$/.exec(remote) ||
    /^ssh:\/\/(?:git@)?([^/]+)\/(.+?)(?:\.git)?$/.exec(remote) ||
    /^https?:\/\/(?:[^@/]+@)?([^/]+)\/(.+?)(?:\.git)?$/.exec(remote)
  if (!m) return null
  const host = m[1]
  const path = m[2]
  if (!/bitbucket/i.test(host)) return null
  // preserva as barras da branch como separadores, escapando o restante
  const encBranch = branch.split('/').map(encodeURIComponent).join('/')
  return `https://${host}/${path}/branch/${encBranch}`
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

  // Onda 1: independentes da existência da base — rodam em paralelo.
  // (confirma se a base existe; último commit; status do working tree)
  const [hasBase, logLine, porcelain] = await Promise.all([
    git(worktreePath, ['rev-parse', '--verify', '--quiet', baseRef])
      .then(() => true)
      .catch(() => false),
    git(worktreePath, ['--no-pager', 'log', '-1', `--pretty=%h%x1f%an%x1f%ar%x1f%s`]).catch(
      () => ''
    ),
    git(worktreePath, ['status', '--porcelain']).catch(() => '')
  ])

  let commitsAhead = 0
  let filesChanged = 0
  let insertions = 0
  let deletions = 0
  let lastCommit: GitStats['lastCommit']

  // Onda 2: métricas comparativas — só fazem sentido se a base existe; em paralelo.
  if (hasBase) {
    const [countRaw, shortstat] = await Promise.all([
      git(worktreePath, ['rev-list', '--count', `${baseRef}..HEAD`]).catch(() => '0'),
      git(worktreePath, ['--no-pager', 'diff', '--shortstat', `${baseRef}...HEAD`]).catch(() => '')
    ])
    commitsAhead = Number(countRaw)
    const fm = shortstat.match(/(\d+) files? changed/)
    const im = shortstat.match(/(\d+) insertions?\(\+\)/)
    const dm = shortstat.match(/(\d+) deletions?\(-\)/)
    filesChanged = fm ? Number(fm[1]) : 0
    insertions = im ? Number(im[1]) : 0
    deletions = dm ? Number(dm[1]) : 0
  }

  if (logLine) {
    const [hash, author, relative, subject] = logLine.split(US)
    lastCommit = { hash, author, relative, subject }
  }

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

/** Acumula linhas de `git diff --numstat` (adds/dels por arquivo) no mapa. */
function parseNumstat(map: Map<string, ChangedFile>, raw: string): void {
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

/** Acumula linhas de `git diff --name-status` (status por arquivo) no mapa. */
function parseNameStatus(map: Map<string, ChangedFile>, raw: string): void {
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

/** Lista os arquivos alterados (commitados + working) com +adds/-dels e status por arquivo. */
export async function listChangedFiles(worktreePath: string, base?: string): Promise<ChangedFile[]> {
  const branch = await git(worktreePath, ['rev-parse', '--abbrev-ref', 'HEAD']).catch(() => '?')
  const baseRef = `origin/${base || inferBase(branch)}`
  const map = new Map<string, ChangedFile>()

  // Os 4 diffs rodam em paralelo; o parsing no mapa segue ordem fixa (determinístico).
  const [numCommitted, numWorking, nameCommitted, nameWorking] = await Promise.all([
    git(worktreePath, ['--no-pager', 'diff', '--numstat', `${baseRef}...HEAD`]).catch(() => ''),
    git(worktreePath, ['--no-pager', 'diff', '--numstat']).catch(() => ''),
    git(worktreePath, ['--no-pager', 'diff', '--name-status', `${baseRef}...HEAD`]).catch(() => ''),
    git(worktreePath, ['--no-pager', 'diff', '--name-status']).catch(() => '')
  ])
  parseNumstat(map, numCommitted)
  parseNumstat(map, numWorking)
  parseNameStatus(map, nameCommitted)
  parseNameStatus(map, nameWorking)

  return [...map.values()].sort((a, b) => a.path.localeCompare(b.path))
}

// Aceita apenas hashes git (hex) — os comandos recebem o hash como argumento
// literal (execFile, sem shell), e esta checagem evita que algo como "--flag"
// vindo do renderer seja interpretado como opção.
const HASH_RE = /^[0-9a-f]{7,40}$/i

/**
 * Lista os commits que o agent produziu (origin/<base>..HEAD), do mais recente
 * para o mais antigo, com adds/dels e nº de arquivos por commit.
 */
export async function listCommits(worktreePath: string, base?: string): Promise<CommitInfo[]> {
  const branch = await git(worktreePath, ['rev-parse', '--abbrev-ref', 'HEAD']).catch(() => '?')
  const baseRef = `origin/${base || inferBase(branch)}`
  const hasBase = await git(worktreePath, ['rev-parse', '--verify', '--quiet', baseRef])
    .then(() => true)
    .catch(() => false)
  if (!hasBase) return []

  // RS (0x1e) separa cada commit; US (0x1f) separa os campos do cabeçalho.
  // Em seguida vêm as linhas de --numstat daquele commit.
  const RS = String.fromCharCode(30)
  const raw = await git(worktreePath, [
    '--no-pager',
    'log',
    `${baseRef}..HEAD`,
    `--pretty=format:${RS}%H${US}%h${US}%an${US}%ar${US}%s`,
    '--numstat'
  ]).catch(() => '')
  if (!raw) return []

  const commits: CommitInfo[] = []
  for (const rec of raw.split(RS)) {
    const block = rec.replace(/^\n+/, '')
    if (!block) continue
    const lines = block.split('\n')
    const [hash, shortHash, author, relative, subject] = lines[0].split(US)
    if (!hash) continue
    let additions = 0
    let deletions = 0
    let filesChanged = 0
    for (let i = 1; i < lines.length; i++) {
      const m = lines[i].match(/^(\d+|-)\t(\d+|-)\t/)
      if (!m) continue
      filesChanged++
      additions += m[1] === '-' ? 0 : Number(m[1])
      deletions += m[2] === '-' ? 0 : Number(m[2])
    }
    commits.push({ hash, shortHash, author, relative, subject, additions, deletions, filesChanged })
  }
  return commits
}

/** Arquivos modificados por UM commit (apenas esse commit, não o acumulado). */
export async function commitChangedFiles(worktreePath: string, hash: string): Promise<ChangedFile[]> {
  if (!HASH_RE.test(hash)) return []
  const map = new Map<string, ChangedFile>()
  parseNumstat(map, await git(worktreePath, ['--no-pager', 'show', hash, '--numstat', '--format=']).catch(() => ''))
  parseNameStatus(map, await git(worktreePath, ['--no-pager', 'show', hash, '--name-status', '--format=']).catch(() => ''))
  return [...map.values()].sort((a, b) => a.path.localeCompare(b.path))
}

/** Diff de UM commit (contra seu pai), para a visualização de diff. */
export async function commitDiff(worktreePath: string, hash: string): Promise<string> {
  if (!HASH_RE.test(hash)) return '(commit inválido)'
  const diff = await git(worktreePath, ['--no-pager', 'show', hash, '--format=']).catch(() => '')
  return diff.trim() || '(sem alterações)'
}

/** Diff completo do worktree contra a base, para a visualização de diff. */
export async function fullDiff(worktreePath: string, base?: string): Promise<string> {
  const branch = await git(worktreePath, ['rev-parse', '--abbrev-ref', 'HEAD']).catch(() => '?')
  const baseRef = `origin/${base || inferBase(branch)}`
  const [committed, working] = await Promise.all([
    git(worktreePath, ['--no-pager', 'diff', `${baseRef}...HEAD`]).catch(() => ''),
    git(worktreePath, ['--no-pager', 'diff']).catch(() => '')
  ])
  return [committed, working].filter(Boolean).join('\n') || '(sem alterações)'
}
