import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'

/** Renderiza o relatório final do agent (markdown) de forma legível e destacada. */
export function Report({ markdown }: { markdown: string }): JSX.Element {
  return (
    <div className="min-h-0 flex-1 overflow-y-auto rounded-lg border border-slate-200 bg-slate-50 p-6 text-sm leading-relaxed text-slate-700 dark:border-white/5 dark:bg-[#141416] dark:text-slate-300">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          h1: ({ node, ...p }) => (
            <h1
              className="mb-3 mt-1 border-b border-slate-200 pb-1.5 text-xl font-bold text-slate-900 dark:border-slate-700 dark:text-slate-100"
              {...p}
            />
          ),
          h2: ({ node, ...p }) => (
            <h2 className="mb-2 mt-5 text-lg font-semibold text-slate-900 dark:text-slate-100" {...p} />
          ),
          h3: ({ node, ...p }) => (
            <h3 className="mb-1.5 mt-4 text-base font-semibold text-slate-900 dark:text-slate-100" {...p} />
          ),
          p: ({ node, ...p }) => <p className="my-2.5" {...p} />,
          ul: ({ node, ...p }) => <ul className="my-2.5 ml-5 list-disc space-y-1" {...p} />,
          ol: ({ node, ...p }) => <ol className="my-2.5 ml-5 list-decimal space-y-1" {...p} />,
          li: ({ node, ...p }) => <li className="pl-1" {...p} />,
          a: ({ node, ...p }) => (
            <a className="text-emerald-600 underline dark:text-emerald-400" target="_blank" rel="noreferrer" {...p} />
          ),
          strong: ({ node, ...p }) => (
            <strong className="font-semibold text-slate-900 dark:text-slate-100" {...p} />
          ),
          blockquote: ({ node, ...p }) => (
            <blockquote
              className="my-3 border-l-2 border-emerald-500/50 pl-3 italic text-slate-500 dark:text-slate-400"
              {...p}
            />
          ),
          hr: () => <hr className="my-4 border-slate-200 dark:border-slate-800" />,
          code: ({ node, className, children, ...rest }) => {
            const inline = !String(className || '').includes('language-')
            return inline ? (
              <code
                className="rounded bg-slate-100 px-1 py-0.5 font-mono text-[12px] text-rose-600 dark:bg-slate-800 dark:text-rose-300"
                {...rest}
              >
                {children}
              </code>
            ) : (
              <code className={`font-mono text-[12px] ${className ?? ''}`} {...rest}>
                {children}
              </code>
            )
          },
          pre: ({ node, ...p }) => (
            <pre className="my-3 overflow-x-auto rounded-lg bg-[#0a0f1a] p-3 text-slate-200" {...p} />
          ),
          table: ({ node, ...p }) => (
            <div className="my-3 overflow-x-auto">
              <table className="w-full border-collapse text-left" {...p} />
            </div>
          ),
          th: ({ node, ...p }) => (
            <th
              className="border border-slate-200 bg-slate-100 px-2 py-1 font-semibold dark:border-slate-700 dark:bg-slate-800"
              {...p}
            />
          ),
          td: ({ node, ...p }) => (
            <td className="border border-slate-200 px-2 py-1 dark:border-slate-700" {...p} />
          )
        }}
      >
        {markdown}
      </ReactMarkdown>
    </div>
  )
}
