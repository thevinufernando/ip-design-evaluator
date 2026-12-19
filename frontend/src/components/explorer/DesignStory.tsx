import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'

export interface Explain {
  design: string; label: string; kind: string; principle: string; color: string; model: string | null
  report: { id: string; title: string; path: string } | null
  sections: { heading: string; markdown: string }[]; files: string[]; rtl_comment: string
}

/** "How it works": the design's report sections and the header comment of its RTL, as written in the design project. */
export default function DesignStory({ e }: { e: Explain }) {
  return (
    <div className="space-y-4">
      {e.rtl_comment && (
        <div className="rounded-xl border border-ink-600 bg-ink-950/60 p-3">
          <div className="mb-1.5 text-[10.5px] uppercase tracking-wider text-zinc-500">From the source: {e.files[0]?.split('/').pop()}</div>
          <pre className="overflow-x-auto font-mono text-[11.5px] leading-relaxed text-zinc-300">{e.rtl_comment}</pre>
        </div>
      )}
      {e.sections.map((s) => (
        <div key={s.heading} className="prose-verilab">
          <h4 className="mb-2 text-sm font-medium text-zinc-200">{s.heading} <span className="text-[10.5px] font-normal text-zinc-600">· {e.report?.title}</span></h4>
          <ReactMarkdown remarkPlugins={[remarkGfm]}>{s.markdown}</ReactMarkdown>
        </div>
      ))}
    </div>
  )
}
