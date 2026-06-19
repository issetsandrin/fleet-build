import type { ReactNode } from 'react'

/**
 * Recolhe/expande o conteúdo animando a altura via `grid-template-rows: 0fr↔1fr`
 * (vide `.collapsible` no index.css). Funciona com altura desconhecida e dentro
 * de layouts flex — o conteúdo permanece montado, só é cortado quando fechado.
 *
 * `className` aplica-se ao wrapper (ex.: `flex-1` para ocupar espaço quando aberto);
 * `innerClassName` ao container interno (ex.: `overflow-y-auto` para rolagem).
 */
export function Collapse({
  open,
  children,
  className = '',
  innerClassName = ''
}: {
  open: boolean
  children: ReactNode
  className?: string
  innerClassName?: string
}): JSX.Element {
  return (
    <div className={`collapsible ${className}`} data-open={open}>
      <div className={`collapsible-inner ${innerClassName}`}>{children}</div>
    </div>
  )
}
