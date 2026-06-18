import { useState } from 'react'
import type { AgentQuestion } from '@shared/types'
import { Icon } from './Icon'

/** Pergunta do agent (AskUserQuestion) respondida inline, sem quebrar o fluxo. */
export function QuestionCard({
  pending,
  onAnswer
}: {
  pending: { questions: AgentQuestion[] }
  onAnswer: (text: string) => void
}): JSX.Element {
  const single = pending.questions.length === 1 && !pending.questions[0].multiSelect
  const [sel, setSel] = useState<Record<number, string[]>>({})

  const toggle = (qi: number, label: string, multi: boolean): void => {
    setSel((prev) => {
      const cur = prev[qi] || []
      if (multi) {
        return { ...prev, [qi]: cur.includes(label) ? cur.filter((l) => l !== label) : [...cur, label] }
      }
      return { ...prev, [qi]: [label] }
    })
  }

  const submit = (answers?: Record<number, string[]>): void => {
    const s = answers || sel
    if (pending.questions.length === 1) {
      onAnswer((s[0] || []).join(', '))
      return
    }
    const parts = pending.questions.map((q, qi) => {
      const head = q.header || q.question
      return `${head}: ${(s[qi] || []).join(', ') || '—'}`
    })
    onAnswer(parts.join(' | '))
  }

  return (
    <div className="shrink-0 rounded-lg border-2 border-amber-500/50 bg-amber-500/10 p-3">
      <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-amber-700 dark:text-amber-300">
        <Icon name="review" size={13} /> O agent fez uma pergunta
      </div>
      {pending.questions.map((q, qi) => (
        <div key={qi} className="mb-2.5 last:mb-0">
          <div className="mb-1.5 text-sm text-slate-700 dark:text-slate-200">{q.question}</div>
          <div className="flex flex-wrap gap-1.5">
            {q.options.map((o, oi) => {
              const active = (sel[qi] || []).includes(o.label)
              return (
                <button
                  key={oi}
                  title={o.description}
                  onClick={() => (single ? submit({ 0: [o.label] }) : toggle(qi, o.label, !!q.multiSelect))}
                  className={`rounded-md border px-2.5 py-1 text-xs font-medium transition ${
                    active
                      ? 'border-amber-500 bg-amber-500/20 text-amber-800 dark:text-amber-200'
                      : 'border-slate-300 bg-white text-slate-700 hover:border-amber-400 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200'
                  }`}
                >
                  {o.label}
                </button>
              )
            })}
          </div>
        </div>
      ))}
      {!single && (
        <button
          onClick={() => submit()}
          className="mt-1 rounded-md bg-amber-600 px-3 py-1 text-xs font-medium text-white hover:bg-amber-500"
        >
          Responder
        </button>
      )}
    </div>
  )
}
