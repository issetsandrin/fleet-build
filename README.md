# Fleetbuild — VersoFleet

Orquestrador desktop de **agents do Claude** para a equipe Versotech. Mostra, num painel
visual e sempre-aberto, **quais tarefas estão sendo desenvolvidas por agents**, em que
repo/branch, **quantos commits** cada um já fez, o plano (TODO) em tempo real e o diff — e
permite **controlar** os agents: iniciar, parar, dar follow-up e abrir PR.

Cada dev roda na própria máquina (Linux) e vê seus próprios agents. Não exige API key:
reaproveita o login existente do Claude Code.

---

## Como funciona

- Cada demanda vira um **git worktree isolado** em `~/projects/.worktrees/<repo>__<tarefa>`
  (reaproveitando os scripts da skill `orquestrar-tasks`).
- O app lança um agent via **Claude Agent SDK** (`@anthropic-ai/claude-agent-sdk`) com o
  `cwd` apontando para o worktree. O agent implementa, commita e **para no checkpoint**.
- O painel mostra, em tempo real: status, **nº de commits à frente da base**, último commit,
  diff stat, arquivos não commitados, o **plano (TodoWrite)** do agent e a ação atual.
- Botões por card: **Parar**, **Follow-up** (retoma a sessão com uma nova mensagem),
  **Abrir PR** (invoca a skill `abrir-pr`), **Diff**, **Editor**, **Limpar** (remove o
  worktree via `cleanup_worktrees.sh`).
- Worktrees iniciados **fora do app** (pela skill no terminal) também aparecem, como cards
  somente-leitura.

---

## Requisitos

- **Linux** com **Node.js 18+**, **git ≥ 2.31** (suporte a worktree) e **bash**.
- **Claude Code** instalado e logado (`claude login`) — o app usa as credenciais de
  `~/.claude/.credentials.json`. Alternativamente, defina `ANTHROPIC_API_KEY` ou gere um
  token com `claude setup-token` (`CLAUDE_CODE_OAUTH_TOKEN`).
- Uma pasta com seus repositórios git (ex.: `~/projects/<repo>`). **Cada um configura a
  sua** em **Configurações** (ícone de engrenagem) — nada é fixo por máquina.

> Os scripts de worktree já vêm **empacotados no app**; não é preciso ter nenhuma skill
> instalada. No primeiro uso, abra **Configurações** e aponte a sua pasta de projetos.

---

## Rodar em desenvolvimento

```bash
cd ~/projects/verso-fleet
npm install
npm run dev
```

## Gerar o app (AppImage + .deb)

```bash
npm run dist
# binários em ./release/  → Verso Fleet-<versão>.AppImage
```

Instalação para a equipe: distribua o **AppImage**. No destino:

```bash
chmod +x "Verso Fleet-0.1.0.AppImage"
./"Verso Fleet-0.1.0.AppImage"     # ou duplo clique
```

Sem root, sem dependências de distro. O `.deb` é uma alternativa para quem preferir instalar
via `dpkg -i`.

---

## Configuração

Pela tela de **Configurações** (engrenagem na barra lateral), ou editando
`~/.config/verso-fleet/config.json`:

| Campo | Padrão | Descrição |
|-------|--------|-----------|
| `projectsDir` | `~/projects` | Onde estão os repositórios git (**ajuste o seu**) |
| `worktreesDir` | `<projectsDir>/.worktrees` | Onde os worktrees são criados |
| `defaultModel` | `sonnet` | Modelo padrão dos agents (`sonnet`/`opus`/`haiku`) |
| `maxParallel` | `3` | Máximo de agents simultâneos |
| `editorCommand` | `code` | Comando do editor (botão "Editor") |
| `skillScriptsDir` | _(vazio)_ | Opcional: diretório de scripts custom. Vazio = usa os **scripts empacotados** no app |

---

## Limites do v1

- Visão **local por dev** (sem servidor central da equipe).
- Para o **vínculo de agents externos** ↔ sessão Claude, o card externo mostra métricas de
  git (não controla o processo, pois foi iniciado por fora).
- Rodar muitos agents em paralelo consome o limite da sua assinatura Claude — por isso o
  `maxParallel` padrão é 3.

## Arquitetura (resumo)

```
Renderer (React)  ⇄ IPC ⇄  Main (Node):
  AgentManager  → AgentSession (Claude Agent SDK, 1 por agent)
                → worktrees.ts (prepare_/cleanup_worktree.sh)
                → git.ts (rev-list/diff/log por worktree)
  GitWatcher (poll 4s) + ExternalScanner (chokidar) → store (JSON) → push p/ UI
```
