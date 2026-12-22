import { motion } from 'motion/react'
import { ArrowLeft, BookOpen, ExternalLink, FileText, Images, Printer } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { Block } from '../../lib/blocks'
import { printPart } from '../../lib/print'
import { figureGroup, headings, KIND_LABEL, sourceUrl, type Figure, type ReportDoc as Doc, type ReportInfo, type ReportKind, type View } from '../../lib/reports'
import { useStored } from '../../lib/useStored'
import ErrorCard from '../ErrorCard'
import BlockStatusPanel from '../shell/BlockStatusPanel'
import Lightbox, { type LightboxItem } from './Lightbox'
import ReportDoc from './ReportDoc'

const KIND_ORDER: ReportKind[] = ['overview', 'analysis', 'design', 'software']

function defaultView(reps: ReportInfo[], block: string): View {
  const pick = reps.find((r) => r.block === block && r.kind === 'analysis') ?? reps.find((r) => r.block === block) ?? reps[0]
  return pick ? { kind: 'report', id: pick.id } : { kind: 'figures' }
}

const sameView = (a: View, b: View) => JSON.stringify(a) === JSON.stringify(b)

/** The design project's reports, rendered: per-block list, reader with contents, figure gallery, print / PDF. */
export default function ReportsSection({ block }: { block: Block }) {
  const list = useStored<ReportInfo[]>('/api/reports')
  const figs = useStored<Figure[]>(block.status === 'active' ? `/api/blocks/${block.id}/figures` : null)
  const reps = useMemo(() => (list.res?.data ?? []).filter((r) => r.available && (r.block === block.id || r.block == null)), [list.res, block.id])
  const [view, setView] = useState<View | null>(null)
  const [back, setBack] = useState<View[]>([])
  const pendingAnchor = useRef<string | null>(null)       // anchor of the link that opened the next document
  const current: View | null = view ?? (reps.length ? defaultView(reps, block.id) : null)
  const url = current?.kind === 'report' ? `/api/reports/${current.id}` : current?.kind === 'doc' ? `/api/document?path=${encodeURIComponent(current.path)}` : null
  const doc = useStored<Doc>(url)
  const d = doc.res?.data
  const scroller = useRef<HTMLDivElement>(null)
  const [active, setActive] = useState<string | null>(null)
  const [lightbox, setLightbox] = useState<{ items: LightboxItem[]; index: number | null }>({ items: [], index: null })
  const toc = useMemo(() => (d ? headings(d.markdown).filter((h) => h.level === 2 || h.level === 3) : []), [d])
  // the report the reader shows, as a list entry (a document opened by path may be a registered report)
  const selectedId = current?.kind === 'report' ? current.id : d?.report_id ?? null

  const open = useCallback((v: View) => {
    if (current && sameView(current, v)) return
    if (current) setBack((b) => [...b.slice(-19), current])
    setView(v)
  }, [current])

  const scrollTo = useCallback((id: string) => {
    const el = scroller.current?.querySelector<HTMLElement>(`#${CSS.escape(id)}`)
    if (el && scroller.current) scroller.current.scrollTo({ top: el.offsetTop - 8, behavior: 'smooth' })
  }, [])

  // a new document starts at its top, or at the anchor its link named
  useEffect(() => {
    if (!d || !scroller.current) return
    const anchor = pendingAnchor.current
    pendingAnchor.current = null
    if (anchor) requestAnimationFrame(() => scrollTo(anchor))
    else scroller.current.scrollTo({ top: 0 })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [d?.path])

  // scroll-spy: the last heading above the top of the reader
  useEffect(() => {
    const sc = scroller.current
    if (!sc || !toc.length) return
    const onScroll = () => {
      let cur: string | null = null
      for (const h of toc) {
        const el = sc.querySelector<HTMLElement>(`#${CSS.escape(h.id)}`)
        if (el && el.offsetTop - sc.scrollTop <= 40) cur = h.id
      }
      setActive(cur)
    }
    onScroll()
    sc.addEventListener('scroll', onScroll, { passive: true })
    return () => sc.removeEventListener('scroll', onScroll)
  }, [toc, d?.path])

  const openDoc = useCallback((path: string, anchor: string | null) => {
    const reg = reps.find((r) => r.path === path) ?? (list.res?.data ?? []).find((r) => r.path === path && (r.block == null || r.block === block.id))
    pendingAnchor.current = anchor
    open(reg ? { kind: 'report', id: reg.id } : { kind: 'doc', path })
  }, [reps, list.res, block.id, open])
  const docFigures = useMemo<LightboxItem[]>(() => {
    if (!d) return []
    const out: LightboxItem[] = []
    for (const m of d.markdown.matchAll(/!\[([^\]]*)\]\(([^)\s]+)\)/g)) {
      const parts = [...(d.base ? d.base.split('/') : []), ...m[2].split('/')]
      const norm: string[] = []
      for (const p of parts) { if (p === '..') norm.pop(); else if (p && p !== '.') norm.push(p) }
      out.push({ path: norm.join('/'), caption: m[1] || norm[norm.length - 1] })
    }
    return out
  }, [d])
  const onFigure = useCallback((path: string) => {
    const i = docFigures.findIndex((f) => f.path === path)
    setLightbox({ items: docFigures, index: i < 0 ? 0 : i })
  }, [docFigures])

  if (block.status !== 'active') return <BlockStatusPanel block={block} />
  if (list.error) return <ErrorCard error={list.error} />

  const groups = KIND_ORDER.map((k) => ({ k, items: reps.filter((r) => r.kind === k).sort((a, b) => Number(a.block == null) - Number(b.block == null)) }))
    .filter((g) => g.items.length)
  const figList = figs.res?.data ?? []
  const figGroups = [...new Set(figList.map((f) => figureGroup(f.folder)))]
  const item = 'relative flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs transition'
  const docTitle = current?.kind === 'figures' ? `${block.label}: figures` : d?.title ?? ''

  return (
    <div className="grid gap-5 lg:grid-cols-[15rem_1fr]">
      <nav className="space-y-3 lg:sticky lg:top-32 lg:self-start" aria-label="Reports" data-ui="no-print">
        {groups.map((g) => (
          <div key={g.k}>
            <div className="mb-1 text-[10.5px] uppercase tracking-wider text-zinc-600">{KIND_LABEL[g.k]}</div>
            {g.items.map((r) => (
              <button key={r.id} onClick={() => open({ kind: 'report', id: r.id })} aria-current={selectedId === r.id ? 'page' : undefined}
                className={`${item} ${selectedId === r.id ? 'text-zinc-50' : 'text-zinc-400 hover:bg-ink-800/60 hover:text-zinc-200'}`}>
                {selectedId === r.id && <motion.span layoutId="report-pick" className="absolute inset-0 -z-10 rounded-lg border border-lab-700/60 bg-lab-500/10" />}
                <FileText className="size-3.5 shrink-0 text-zinc-500" />
                <span>{r.block == null ? 'Project overview (all blocks)' : r.title}</span>
              </button>
            ))}
          </div>
        ))}
        <div>
          <div className="mb-1 text-[10.5px] uppercase tracking-wider text-zinc-600">Figures</div>
          <button onClick={() => open({ kind: 'figures' })} className={`${item} ${current?.kind === 'figures' ? 'bg-lab-500/10 text-zinc-50 ring-1 ring-lab-700/60' : 'text-zinc-400 hover:bg-ink-800/60 hover:text-zinc-200'}`}>
            <Images className="size-3.5 shrink-0 text-zinc-500" /> All figures of the block <span className="ml-auto text-[10px] text-zinc-600">{figList.length}</span>
          </button>
        </div>
      </nav>

      <div className="min-w-0 rounded-xl border border-ink-600 bg-ink-900/40">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-ink-700 px-4 py-2.5" data-ui="no-print">
          <div className="flex min-w-0 items-center gap-2">
            <button onClick={() => { const b = back[back.length - 1]; if (b) { setBack(back.slice(0, -1)); setView(b) } }} disabled={!back.length}
              className="rounded-md border border-ink-600 p-1 text-zinc-400 transition hover:border-lab-600 hover:text-lab-300 disabled:opacity-30" aria-label="back" title="Back to the previous document">
              <ArrowLeft className="size-3.5" />
            </button>
            <BookOpen className="size-4 shrink-0 text-lab-400" />
            <span className="truncate text-sm font-medium text-zinc-100">{docTitle}</span>
            {d && current?.kind !== 'figures' && <span className="hidden truncate font-mono text-[11px] text-zinc-500 md:inline">{d.path}</span>}
          </div>
          <div className="flex items-center gap-2 text-[11px] text-zinc-500">
            {d && current?.kind !== 'figures' && <span>modified {new Date(d.modified * 1000).toLocaleDateString()}</span>}
            {d && current?.kind !== 'figures' && (
              <a href={sourceUrl(d.path)} target="_blank" rel="noreferrer" className="flex items-center gap-1 rounded-md border border-ink-600 px-2 py-1 text-zinc-300 hover:border-lab-600 hover:text-lab-300">
                <ExternalLink className="size-3.5" /> Markdown
              </a>
            )}
            <button onClick={() => printPart('reports', docTitle)} disabled={current?.kind !== 'figures' && !d}
              className="flex items-center gap-1 rounded-md border border-ink-600 px-2 py-1 text-zinc-300 hover:border-lab-600 hover:text-lab-300 disabled:opacity-40">
              <Printer className="size-3.5" /> Print / PDF
            </button>
          </div>
        </div>

        <div className="flex min-w-0">
          <div ref={scroller} className="report-scroll h-[78vh] min-w-0 flex-1 overflow-y-auto px-6 py-5 [scrollbar-width:thin]">
            {current?.kind === 'figures' ? (
              figList.length ? figGroups.map((g) => (
                <div key={g} className="mb-6">
                  <h3 className="mb-2 text-sm font-medium capitalize text-zinc-200">{g}</h3>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
                    {figList.filter((f) => figureGroup(f.folder) === g).map((f) => (
                      <button key={f.path} title={f.path}
                        onClick={() => setLightbox({ items: figList.map((x) => ({ path: x.path, caption: x.name.replace(/_/g, ' ') })), index: figList.indexOf(f) })}
                        className="report-fig group overflow-hidden rounded-lg border border-ink-600 bg-ink-900 text-left transition hover:border-lab-600">
                        <div className="flex h-40 items-center justify-center bg-white p-2"><img src={sourceUrl(f.path)} alt={f.name} loading="lazy" className="max-h-full max-w-full" /></div>
                        <div className="truncate px-2.5 py-1.5 text-[11px] text-zinc-400 group-hover:text-zinc-200">{f.name.replace(/_/g, ' ')}</div>
                      </button>
                    ))}
                  </div>
                </div>
              )) : <div className="text-sm text-zinc-500">{figs.loading ? 'Loading figures…' : 'No figures in this block.'}</div>
            ) : doc.error ? <ErrorCard error={doc.error} />
              : d ? <ReportDoc markdown={d.markdown} base={d.base} onOpenDoc={openDoc} onAnchor={scrollTo} onFigure={onFigure} />
                : <div className="h-96 animate-pulse rounded-xl bg-ink-800/40" />}
          </div>
          {d && current?.kind !== 'figures' && toc.length > 2 && (
            <aside className="hidden w-60 shrink-0 border-l border-ink-700 xl:block" aria-label="Contents" data-ui="no-print">
              <div className="h-[78vh] overflow-y-auto px-3 py-4 [scrollbar-width:thin]">
                <div className="mb-2 text-[10.5px] uppercase tracking-wider text-zinc-600">Contents</div>
                {toc.map((h) => (
                  <button key={h.id} onClick={() => scrollTo(h.id)}
                    className={`block w-full truncate rounded px-2 py-0.5 text-left text-[11.5px] transition ${h.level === 3 ? 'pl-5' : ''} ${active === h.id ? 'bg-lab-500/10 text-lab-300' : 'text-zinc-500 hover:text-zinc-200'}`}
                    title={h.text}>{h.text}</button>
                ))}
              </div>
            </aside>
          )}
        </div>
      </div>
      <Lightbox items={lightbox.items} index={lightbox.index} onIndex={(index) => setLightbox((l) => ({ ...l, index }))} />
    </div>
  )
}
