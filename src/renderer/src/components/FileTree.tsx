import { useMemo, useState } from 'react'
import type { ChangedFile, FileStatus } from '@shared/types'
import { Icon, type IconName } from './Icon'

interface LeafFile {
  file: ChangedFile // mantém o path COMPLETO original
  name: string // nome de exibição (folha)
}

interface TreeNode {
  name: string
  path: string
  dirs: Map<string, TreeNode>
  files: LeafFile[]
}

function emptyNode(name: string, path: string): TreeNode {
  return { name, path, dirs: new Map(), files: [] }
}

function buildTree(files: ChangedFile[]): TreeNode {
  const root = emptyNode('', '')
  for (const f of files) {
    const parts = f.path.split('/')
    const fileName = parts.pop() as string
    let node = root
    let acc = ''
    for (const part of parts) {
      acc = acc ? `${acc}/${part}` : part
      let child = node.dirs.get(part)
      if (!child) {
        child = emptyNode(part, acc)
        node.dirs.set(part, child)
      }
      node = child
    }
    node.files.push({ file: f, name: fileName })
  }
  return root
}

/** Compacta diretórios de filho único (src > components vira "src/components"). */
function collapseChain(node: TreeNode): { label: string; node: TreeNode } {
  let label = node.name
  let cur = node
  while (cur.files.length === 0 && cur.dirs.size === 1) {
    const only = [...cur.dirs.values()][0]
    label = label ? `${label}/${only.name}` : only.name
    cur = only
  }
  return { label, node: cur }
}

const STATUS_META: Record<FileStatus, { icon: IconName; cls: string; file: string }> = {
  added: { icon: 'plus', cls: 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400', file: 'text-emerald-600 dark:text-emerald-400' },
  modified: { icon: 'pencil', cls: 'bg-amber-500/15 text-amber-600 dark:text-amber-400', file: 'text-slate-700 dark:text-slate-200' },
  deleted: { icon: 'minus', cls: 'bg-red-500/15 text-red-500 dark:text-red-400', file: 'text-red-500/80 line-through dark:text-red-400/80' },
  renamed: { icon: 'arrow-right', cls: 'bg-sky-500/15 text-sky-600 dark:text-sky-400', file: 'text-slate-700 dark:text-slate-200' }
}

/**
 * Renderiza o conteúdo de um diretório. A indentação + a guia vertical vêm de um
 * ÚNICO container por subnível (border-l contínua), evitando os gaps de desenhar
 * a guia por linha.
 */
function Subtree({
  node,
  collapsed,
  toggle,
  onPick,
  activePath,
  readPaths
}: {
  node: TreeNode
  collapsed: Record<string, boolean>
  toggle: (path: string) => void
  onPick: (path: string) => void
  activePath?: string
  readPaths?: Set<string>
}): JSX.Element {
  const dirs = [...node.dirs.values()].sort((a, b) => a.name.localeCompare(b.name))
  const files = [...node.files].sort((a, b) => a.name.localeCompare(b.name))
  return (
    <>
      {dirs.map((d) => {
        const { label, node: target } = collapseChain(d)
        const open = !collapsed[target.path]
        return (
          <div key={target.path}>
            <button
              onClick={() => toggle(target.path)}
              className="flex w-full items-center gap-1.5 rounded py-1 pr-2 text-left text-sm text-slate-500 hover:bg-slate-200/50 dark:text-slate-400 dark:hover:bg-white/5"
            >
              <Icon
                name="chevron-right"
                size={15}
                className={`shrink-0 transition ${open ? 'rotate-90' : ''}`}
              />
              <Icon name="folder" size={17} className="shrink-0 text-slate-400" />
              <span className="truncate font-medium text-slate-600 dark:text-slate-300">{label}</span>
            </button>
            {open && (
              <div className="ml-[9px] border-l border-slate-200 pl-3 dark:border-white/10">
                <Subtree
                  node={target}
                  collapsed={collapsed}
                  toggle={toggle}
                  onPick={onPick}
                  activePath={activePath}
                  readPaths={readPaths}
                />
              </div>
            )}
          </div>
        )
      })}
      {files.map(({ file: f, name }) => {
        const meta = STATUS_META[f.status] ?? STATUS_META.modified
        const active = activePath === f.path
        const read = readPaths?.has(f.path) ?? false
        return (
          <button
            key={f.path}
            onClick={() => onPick(f.path)}
            className={`flex w-full items-center gap-1.5 rounded py-1 pl-[6px] pr-2 text-left text-sm ${
              active
                ? 'bg-emerald-500/10 ring-1 ring-inset ring-emerald-500/30'
                : 'hover:bg-slate-200/50 dark:hover:bg-white/5'
            } ${read ? 'opacity-50' : ''}`}
          >
            <span
              className={`flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded ${meta.cls}`}
            >
              <Icon name={meta.icon} size={12} />
            </span>
            <span className={`min-w-0 flex-1 truncate ${meta.file}`}>{name}</span>
            {read && (
              <Icon name="check" size={13} className="shrink-0 text-emerald-500" />
            )}
            <span className="shrink-0 font-mono text-xs">
              {f.additions > 0 && <span className="text-emerald-500">+{f.additions}</span>}{' '}
              {f.deletions > 0 && <span className="text-red-400">−{f.deletions}</span>}
            </span>
          </button>
        )
      })}
    </>
  )
}

export function FileTree({
  files,
  onPick,
  activePath,
  readPaths
}: {
  files: ChangedFile[]
  onPick: (path: string) => void
  activePath?: string
  readPaths?: Set<string>
}): JSX.Element {
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({})
  const toggle = (path: string): void => setCollapsed((c) => ({ ...c, [path]: !c[path] }))
  const root = useMemo(() => buildTree(files), [files])
  return (
    <div className="px-1">
      <Subtree
        node={root}
        collapsed={collapsed}
        toggle={toggle}
        onPick={onPick}
        activePath={activePath}
        readPaths={readPaths}
      />
    </div>
  )
}
