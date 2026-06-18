// Parser de diff (git): formato unificado (estilo Conductor) e side-by-side.

export interface UniLine {
  type: 'context' | 'add' | 'del' | 'hunk'
  oldNo: number | null
  newNo: number | null
  text: string
}

export interface UniFile {
  path: string
  lines: UniLine[]
}

/** Converte `git diff` em arquivos com linhas no formato UNIFICADO (Conductor). */
export function parseDiffUnified(diff: string): UniFile[] {
  const files: UniFile[] = []
  let cur: UniFile | null = null
  let oldNo = 0
  let newNo = 0
  for (const raw of diff.split('\n')) {
    if (raw.startsWith('diff --git')) {
      const m = raw.match(/ b\/(.+)$/)
      cur = { path: m ? m[1] : raw.replace('diff --git ', ''), lines: [] }
      files.push(cur)
      continue
    }
    if (!cur) continue
    if (
      raw.startsWith('index ') ||
      raw.startsWith('--- ') ||
      raw.startsWith('+++ ') ||
      raw.startsWith('new file') ||
      raw.startsWith('deleted file') ||
      raw.startsWith('similarity ') ||
      raw.startsWith('rename ') ||
      raw.startsWith('old mode') ||
      raw.startsWith('new mode')
    ) {
      continue
    }
    if (raw.startsWith('@@')) {
      const m = raw.match(/@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/)
      if (m) {
        oldNo = Number(m[1])
        newNo = Number(m[2])
      }
      cur.lines.push({ type: 'hunk', oldNo: null, newNo: null, text: raw })
      continue
    }
    if (raw.startsWith('+')) {
      cur.lines.push({ type: 'add', oldNo: null, newNo: newNo++, text: raw.slice(1) })
      continue
    }
    if (raw.startsWith('-')) {
      cur.lines.push({ type: 'del', oldNo: oldNo++, newNo: null, text: raw.slice(1) })
      continue
    }
    const text = raw.startsWith(' ') ? raw.slice(1) : raw
    cur.lines.push({ type: 'context', oldNo: oldNo++, newNo: newNo++, text })
  }
  return files.filter((f) => f.lines.length > 0)
}

// Parser de diff unificado (git) -> estrutura side-by-side estilo Bitbucket.

export interface SideLine {
  leftNo: number | null
  rightNo: number | null
  left: string | null // conteúdo antes (null = vazio/adicionado)
  right: string | null // conteúdo depois (null = vazio/removido)
  type: 'context' | 'add' | 'del' | 'replace' | 'hunk'
}

export interface DiffFile {
  path: string
  lines: SideLine[]
}

/** Converte o texto de `git diff` unificado em arquivos com linhas pareadas. */
export function parseDiff(diff: string): DiffFile[] {
  const files: DiffFile[] = []
  let cur: DiffFile | null = null
  let leftNo = 0
  let rightNo = 0
  // buffers de remoções/adições pendentes (para parear em "replace")
  let dels: string[] = []
  let adds: string[] = []

  const flush = (): void => {
    if (!cur) return
    const n = Math.max(dels.length, adds.length)
    for (let i = 0; i < n; i++) {
      const l = i < dels.length ? dels[i] : null
      const r = i < adds.length ? adds[i] : null
      cur.lines.push({
        leftNo: l !== null ? ++leftNo : null,
        rightNo: r !== null ? ++rightNo : null,
        left: l,
        right: r,
        type: l !== null && r !== null ? 'replace' : l !== null ? 'del' : 'add'
      })
    }
    dels = []
    adds = []
  }

  for (const raw of diff.split('\n')) {
    if (raw.startsWith('diff --git')) {
      flush()
      const m = raw.match(/ b\/(.+)$/)
      cur = { path: m ? m[1] : raw.replace('diff --git ', ''), lines: [] }
      files.push(cur)
      leftNo = 0
      rightNo = 0
      continue
    }
    if (!cur) continue
    if (
      raw.startsWith('index ') ||
      raw.startsWith('--- ') ||
      raw.startsWith('+++ ') ||
      raw.startsWith('new file') ||
      raw.startsWith('deleted file') ||
      raw.startsWith('similarity ') ||
      raw.startsWith('rename ') ||
      raw.startsWith('old mode') ||
      raw.startsWith('new mode')
    ) {
      continue
    }
    if (raw.startsWith('@@')) {
      flush()
      const m = raw.match(/@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/)
      if (m) {
        leftNo = Number(m[1]) - 1
        rightNo = Number(m[2]) - 1
      }
      cur.lines.push({ leftNo: null, rightNo: null, left: raw, right: null, type: 'hunk' })
      continue
    }
    if (raw.startsWith('+')) {
      adds.push(raw.slice(1))
      continue
    }
    if (raw.startsWith('-')) {
      dels.push(raw.slice(1))
      continue
    }
    // linha de contexto (começa com espaço, ou vazia)
    flush()
    const text = raw.startsWith(' ') ? raw.slice(1) : raw
    cur.lines.push({
      leftNo: ++leftNo,
      rightNo: ++rightNo,
      left: text,
      right: text,
      type: 'context'
    })
  }
  flush()
  return files.filter((f) => f.lines.length > 0)
}
