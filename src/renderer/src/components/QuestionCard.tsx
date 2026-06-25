import { useState } from 'react'
import type { AgentQuestion } from '@shared/types'
import { Icon } from './Icon'

/**
 * Pergunta do agent (AskUserQuestion) respondida inline. Quando há várias
 * perguntas, são apresentadas uma por etapa (estilo Claude): seleção única
 * avança sozinha; múltipla escolha usa "Próximo". A resposta só é enviada ao
 * concluir a última etapa.
 */
export function QuestionCard({
  pending,
  onAnswer
}: {
  pending: { questions: AgentQuestion[] }
  onAnswer: (text: string) => void
}): JSX.Element {
  const questions = pending.questions
  const total = questions.length
  const [step, setStep] = useState(0)
  const [sel, setSel] = useState<Record<number, string[]>>({})

  const q = questions[step]
  const multi = !!q.multiSelect
  const isLast = step === total - 1
  const curSel = sel[step] || []
  // stepper só faz sentido com várias perguntas; navegação só quando há para onde ir
  const showNav = total > 1 || multi

  const finish = (answers: Record<number, string[]>): void => {
    if (total === 1) {
      onAnswer((answers[0] || []).join(', '))
      return
    }
    const parts = questions.map((qq, qi) => {
      const head = qq.header || qq.question
      return `${head}: ${(answers[qi] || []).join(', ') || '—'}`
    })
    onAnswer(parts.join(' | '))
  }

  const advance = (answers: Record<number, string[]>): void => {
    if (isLast) finish(answers)
    else setStep((s) => s + 1)
  }

  const choose = (label: string): void => {
    if (multi) {
      setSel((prev) => {
        const cur = prev[step] || []
        return {
          ...prev,
          [step]: cur.includes(label) ? cur.filter((l) => l !== label) : [...cur, label]
        }
      })
      return
    }
    // seleção única: registra e avança imediatamente
    const next = { ...sel, [step]: [label] }
    setSel(next)
    advance(next)
  }

  return (
    <div className="animate-line-in shrink-0 overflow-hidden rounded-xl border border-emerald-500/30 bg-white shadow-sm dark:border-emerald-500/20 dark:bg-[#161617]">
      {/* cabeçalho discreto + posição na sequência */}
      <div className="flex items-center gap-2 border-b border-slate-200/70 bg-emerald-500/[0.06] px-3 py-2 dark:border-white/5">
        <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
          <Icon name="chat" size={13} />
        </span>
        <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
          A tarefa precisa de uma resposta
        </span>
        {total > 1 && (
          <span className="ml-auto shrink-0 text-[11px] tabular-nums text-slate-400 dark:text-slate-500">
            {step + 1} de {total}
          </span>
        )}
      </div>

      {/* barra de progresso por etapa */}
      {total > 1 && (
        <div className="flex gap-1 px-3 pt-2.5">
          {questions.map((_, i) => (
            <div
              key={i}
              className={`h-1 flex-1 rounded-full transition-colors duration-300 ${
                i < step
                  ? 'bg-emerald-500'
                  : i === step
                    ? 'bg-emerald-400'
                    : 'bg-slate-200 dark:bg-white/10'
              }`}
            />
          ))}
        </div>
      )}

      {/* etapa atual (re-anima a cada avanço) */}
      <div key={step} className="animate-tab-in p-3">
        {q.header && (
          <div className="mb-1.5 inline-flex rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-medium uppercase tracking-wide text-slate-500 dark:bg-white/5 dark:text-slate-400">
            {q.header}
          </div>
        )}
        <div className="mb-2 text-sm leading-snug text-slate-700 dark:text-slate-200">
          {q.question}
        </div>
        <div className="flex flex-wrap gap-1.5">
          {q.options.map((o, oi) => {
            const active = curSel.includes(o.label)
            return (
              <button
                key={oi}
                title={o.description}
                onClick={() => choose(o.label)}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition ${
                  active
                    ? 'border-emerald-500 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                    : 'border-slate-300 bg-white text-slate-700 hover:border-emerald-400 hover:bg-emerald-500/5 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:border-emerald-500/50'
                }`}
              >
                {active && <Icon name="check" size={12} className="shrink-0" />}
                {o.label}
              </button>
            )
          })}
        </div>

        {/* navegação entre etapas */}
        {showNav && (
          <div className="mt-3 flex items-center gap-2">
            {step > 0 && (
              <button
                onClick={() => setStep((s) => s - 1)}
                className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-medium text-slate-500 transition hover:bg-slate-100 hover:text-slate-700 dark:text-slate-400 dark:hover:bg-white/5 dark:hover:text-slate-200"
              >
                <Icon name="chevron-left" size={13} /> Voltar
              </button>
            )}
            {multi && (
              <button
                onClick={() => advance(sel)}
                className="ml-auto inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-1.5 text-xs font-medium text-white transition hover:bg-emerald-500"
              >
                {isLast ? (
                  <>
                    <Icon name="send" size={12} /> Responder
                  </>
                ) : (
                  <>
                    Próximo <Icon name="arrow-right" size={13} />
                  </>
                )}
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
