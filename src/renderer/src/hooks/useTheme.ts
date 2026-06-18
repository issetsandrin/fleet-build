import { useEffect, useState } from 'react'

type Theme = 'dark' | 'light'

function apply(theme: Theme): void {
  const root = document.documentElement
  root.classList.toggle('dark', theme === 'dark')
}

/** Gerencia o tema (dark/light), aplicando a classe e persistindo na config. */
export function useTheme(): { theme: Theme; toggle: () => void } {
  const [theme, setTheme] = useState<Theme>('dark')

  useEffect(() => {
    window.fleet.getConfig().then((c) => {
      const t = (c.theme as Theme) || 'dark'
      setTheme(t)
      apply(t)
    })
  }, [])

  const toggle = (): void => {
    setTheme((prev) => {
      const next: Theme = prev === 'dark' ? 'light' : 'dark'
      apply(next)
      window.fleet.setConfig({ theme: next })
      return next
    })
  }

  return { theme, toggle }
}
