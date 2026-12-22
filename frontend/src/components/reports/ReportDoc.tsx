import { FolderOpen } from 'lucide-react'
import { Children, isValidElement, useMemo, type ReactNode } from 'react'
import ReactMarkdown, { type Components } from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { headings, joinPath, linkTarget, slug, sourceUrl } from '../../lib/reports'

/** Plain text of rendered heading children (for its id). */
function textOf(node: ReactNode): string {
  return Children.toArray(node).map((c) => (typeof c === 'string' || typeof c === 'number' ? String(c)
    : isValidElement<{ children?: ReactNode }>(c) ? textOf(c.props.children) : '')).join('')
}

/**
 * One markdown document of the design project, rendered: headings get the ids the table of contents uses,
 * images are served from the project by path (click = enlarge), links open other reports in the reader,
 * project files in a new tab; folders are named, not linked.
 */
export default function ReportDoc({ markdown, base, onOpenDoc, onAnchor, onFigure }: {
  markdown: string; base: string
  onOpenDoc: (path: string, anchor: string | null) => void
  onAnchor: (id: string) => void
  onFigure: (path: string, caption: string) => void
}) {
  const ids = useMemo(() => new Map(headings(markdown).map((h) => [h.line, h.id])), [markdown])
  const components = useMemo<Components>(() => {
    const heading = (Tag: 'h1' | 'h2' | 'h3' | 'h4') => ({ children, node }: { children?: ReactNode; node?: { position?: { start: { line: number } } } }) => {
      const id = ids.get(node?.position?.start.line ?? -1) ?? slug(textOf(children))
      return <Tag id={id}>{children}</Tag>
    }
    return {
      h1: heading('h1'), h2: heading('h2'), h3: heading('h3'), h4: heading('h4'),
      a: ({ href, children }) => {
        const t = href ? linkTarget(href, base) : null
        if (!t) return <span>{children}</span>
        switch (t.type) {
          case 'external': return <a href={t.href} target="_blank" rel="noreferrer">{children}</a>
          case 'anchor': return <a href={`#${t.id}`} onClick={(e) => { e.preventDefault(); onAnchor(t.id) }}>{children}</a>
          case 'doc': return <a href={`#doc:${t.path}`} title={t.path} onClick={(e) => { e.preventDefault(); onOpenDoc(t.path, t.anchor) }}>{children}</a>
          case 'file': return <a href={sourceUrl(t.path)} target="_blank" rel="noreferrer" title={`${t.path} (opens the file)`}>{children}</a>
          case 'folder': return (
            <span className="inline-flex items-center gap-0.5 text-lab-300" title={`folder in the design project: ${t.path}`}>
              <FolderOpen className="inline size-3.5" />{children}
            </span>
          )
        }
      },
      img: ({ src, alt }) => {
        const path = typeof src === 'string' && !/^[a-z]+:/i.test(src) ? joinPath(base, src) : null
        if (!path) return <span className="text-zinc-500">[{alt}]</span>
        return (
          <span className="report-fig my-4 block max-w-full">
            <button onClick={() => onFigure(path, alt ?? path)} className="inline-block cursor-zoom-in overflow-hidden rounded-lg border border-ink-600 bg-white p-2 transition hover:border-lab-600" title="Enlarge">
              <img src={sourceUrl(path)} alt={alt ?? ''} loading="lazy" className="max-h-[420px] w-auto max-w-full" />
            </button>
            {alt && <span className="mt-1 block text-[11px] text-zinc-500">{alt}</span>}
          </span>
        )
      },
      table: ({ children }) => <div className="overflow-x-auto"><table>{children}</table></div>,
    }
  }, [base, ids, onOpenDoc, onAnchor, onFigure])
  return (
    <div className="prose-verilab report-doc">
      <ReactMarkdown remarkPlugins={[remarkGfm]} components={components}>{markdown}</ReactMarkdown>
    </div>
  )
}
