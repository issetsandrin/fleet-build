import { existsSync } from 'fs'
import { homedir } from 'os'
import { join } from 'path'
import type { AuthStatus } from '@shared/types'

/**
 * Detecta como o SDK vai se autenticar, sem expor segredos.
 * Precedência: ANTHROPIC_API_KEY > CLAUDE_CODE_OAUTH_TOKEN > ~/.claude/.credentials.json.
 * O caso desejado (equipe já logada no Claude Code) cai no credentials.json — sem pedir nada.
 */
export function authStatus(): AuthStatus {
  if (process.env.ANTHROPIC_API_KEY) {
    return { ok: true, method: 'api-key' }
  }
  if (process.env.CLAUDE_CODE_OAUTH_TOKEN) {
    return { ok: true, method: 'oauth-token' }
  }
  const credPath = join(homedir(), '.claude', '.credentials.json')
  if (existsSync(credPath)) {
    return { ok: true, method: 'credentials' }
  }
  return {
    ok: false,
    method: 'none',
    hint: 'Faça login no Claude Code (rode `claude login` no terminal) ou gere um token com `claude setup-token`. Depois reabra o Verso Fleet.'
  }
}
