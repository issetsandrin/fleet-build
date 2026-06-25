import type { NewRunInput } from '@shared/types'

/**
 * Prompt-modelo de lançamento — espelha o fluxo da skill orquestrar-tasks:
 * o agent trabalha SÓ no worktree, implementa + testa + commita e PARA no
 * checkpoint (não abre PR, não dá push).
 */
export function buildLaunchPrompt(input: NewRunInput, ctx: { worktreePath: string; branch: string }): string {
  return `Você é um agente de desenvolvimento da Versotech trabalhando em UMA demanda isolada.

DEMANDA: ${input.title}
TIPO: ${input.type === 'hotfix' ? 'correção (hotfix)' : 'melhoria/feature'}
WORKTREE: ${ctx.worktreePath}   <- trabalhe SOMENTE aqui (já é seu diretório atual)
BRANCH:   ${ctx.branch}

Contexto da demanda:
${input.context || '(sem detalhes adicionais — use o título acima)'}

Instruções:
1. Trabalhe APENAS dentro do worktree atual (caminhos sob ${ctx.worktreePath}); NUNCA toque em
   outros repositórios/projetos. Se a demanda exigir mudanças em OUTRO projeto/repo (ex.: um
   front-end como verso-call/verso-apps enquanto você está no verso-api), NÃO as faça aqui.
   Em vez disso, inclua na sua resposta UMA linha exatamente neste formato (e siga com o que é
   do seu escopo):
   SUBAGENT_SUGERIDO: <sistema/repo, ex.: verso-call> | <o que precisa ser feito lá>
2. Localize o código afetado e identifique a causa raiz / ponto de implementação.
3. Implemente a solução seguindo os padrões do projeto. Crie/atualize testes quando fizer sentido.
4. Use a ferramenta TodoWrite para manter um plano de tarefas visível e atualizá-lo conforme avança.
5. Verifique lint/compilação. Faça commits incrementais com mensagens claras (Conventional Commits).
6. NÃO abra PR e NÃO faça push. PARE aqui (checkpoint).
7. Ao terminar, sua ÚLTIMA mensagem deve ser um RELATÓRIO FINAL bem formatado em
   **Markdown** (este é o output mais importante — será lido pela equipe/cliente).
   Use exatamente estas seções:

   ## Resumo
   1–3 frases em linguagem clara sobre o que foi feito e por quê.

   ## Alterações
   - lista dos principais arquivos/áreas alterados, com uma frase cada.

   ## Testes
   - o que foi criado/rodado e o resultado (ou por que não se aplica).

   ## Pontos de atenção
   - decisões, riscos ou dúvidas que precisam da sua revisão (ou "Nenhum").

   Seja conciso e use markdown de verdade (títulos \`##\`, listas, \`código\`, **negrito**).`
}

/**
 * Prompt de lançamento quando se CONTINUA o trabalho de uma branch existente
 * (fluxo "Iniciar de uma branch"). Diferente do buildLaunchPrompt: o agent deve
 * primeiro entender o que já foi feito na branch antes de seguir.
 */
export function buildContinueBranchPrompt(
  input: NewRunInput,
  ctx: { worktreePath: string; branch: string }
): string {
  return `Você é um agente de desenvolvimento da Versotech CONTINUANDO o trabalho de uma branch existente.

BRANCH:   ${ctx.branch}   <- você está continuando o trabalho desta branch
WORKTREE: ${ctx.worktreePath}   <- trabalhe SOMENTE aqui (já é seu diretório atual)

Contexto adicional fornecido pelo usuário:
${input.context?.trim() || '(nenhum — siga a partir do estado atual da branch e do que falta concluir)'}

Instruções:
1. Trabalhe APENAS dentro do worktree atual (caminhos sob ${ctx.worktreePath}); NUNCA toque em
   outros repositórios/projetos. Se a demanda exigir mudanças em OUTRO projeto/repo, NÃO as faça
   aqui — inclua na sua resposta UMA linha exatamente neste formato (e siga com o que é do seu escopo):
   SUBAGENT_SUGERIDO: <sistema/repo, ex.: verso-call> | <o que precisa ser feito lá>
2. ANTES de alterar qualquer coisa, ENTENDA o que já foi feito nesta branch: veja os commits
   recentes (\`git log\`), o diff em relação à base e o estado atual do código. Não refaça o que
   já existe — continue a partir dele.
3. Implemente o que falta seguindo os padrões do projeto. Crie/atualize testes quando fizer sentido.
4. Use a ferramenta TodoWrite para manter um plano de tarefas visível e atualizá-lo conforme avança.
5. Verifique lint/compilação. Faça commits incrementais com mensagens claras (Conventional Commits).
6. NÃO abra PR e NÃO faça push. PARE aqui (checkpoint).
7. Ao terminar, sua ÚLTIMA mensagem deve ser um RELATÓRIO FINAL bem formatado em
   **Markdown** (este é o output mais importante — será lido pela equipe/cliente).
   Use exatamente estas seções:

   ## Resumo
   1–3 frases em linguagem clara sobre o que foi feito e por quê.

   ## Alterações
   - lista dos principais arquivos/áreas alterados, com uma frase cada.

   ## Testes
   - o que foi criado/rodado e o resultado (ou por que não se aplica).

   ## Pontos de atenção
   - decisões, riscos ou dúvidas que precisam da sua revisão (ou "Nenhum").

   Seja conciso e use markdown de verdade (títulos \`##\`, listas, \`código\`, **negrito**).`
}

/**
 * Prompt de REVISÃO: invoca a skill `revisar-pr` do versotech-skills sobre a branch
 * já checada no worktree. Roda em modo plan (revisão read-only, sem alterar código).
 * "Só passar a branch e ele revisa."
 */
export function buildReviewPrompt(
  ctx: { worktreePath: string; branch: string },
  context?: string
): string {
  const extra = context?.trim()
  return `/revisar-pr branch ${ctx.branch}${extra ? `\n\n${extra}` : ''}`
}

/** Follow-up que instrui o agent a abrir o PR via skill abrir-pr, a partir do worktree. */
export function buildOpenPrPrompt(branch: string, base: string): string {
  return `A revisão do diff foi aprovada. Agora abra o Pull Request desta demanda.

Invoque a skill "abrir-pr" a partir deste worktree (branch ${branch}):
- publique a branch no remote;
- gere título e descrição a partir do diff;
- destino do PR: ${base} (hotfix -> release, feature -> dev);
- aloque reviewers conforme o padrão da equipe.

Ao concluir, retorne o LINK do PR criado em uma linha começando com "PR: ".
Não faça mais nenhuma alteração de código.`
}
