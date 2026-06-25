import { useEffect, useState } from 'react'
import type { AgentRun } from '@shared/types'

/**
 * Detalhe COMPLETO (activity, streaming, report, commands…) do agent selecionado.
 * Informa ao main qual agent está aberto (subscribeAgent) — só dele o main faz o
 * push pesado — e escuta as atualizações desse agent. A lista geral (useAgents)
 * traz só a versão leve; este hook hidrata o painel aberto.
 */
export function useAgentDetail(id: string | null): AgentRun | null {
  const [detail, setDetail] = useState<AgentRun | null>(null)

  useEffect(() => {
    void window.fleet.subscribeAgent(id)
    if (!id) {
      setDetail(null)
      return
    }
    let mounted = true
    // Limpa o detalhe anterior para não exibir dados de outro agent por um instante.
    setDetail((cur) => (cur && cur.id === id ? cur : null))
    window.fleet.getAgent(id).then((r) => {
      if (mounted && r && r.id === id) setDetail(r)
    })
    const off = window.fleet.onAgentDetail((r) => {
      if (mounted && r && r.id === id) setDetail(r)
    })
    return () => {
      mounted = false
      off()
    }
  }, [id])

  return detail
}
