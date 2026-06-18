import { useEffect, useState } from 'react'
import type { AgentRun } from '@shared/types'

/** Mantém a lista de agents sincronizada via push do main (com fetch inicial). */
export function useAgents(): AgentRun[] {
  const [agents, setAgents] = useState<AgentRun[]>([])

  useEffect(() => {
    let mounted = true
    window.fleet.listAgents().then((a) => mounted && setAgents(a))
    const off = window.fleet.onAgentsUpdated((a) => setAgents(a))
    return () => {
      mounted = false
      off()
    }
  }, [])

  return agents
}
