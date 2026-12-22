/** Reports of the design project (backend: /api/reports, /api/reports/{id}, /api/document?path=, /api/source-file). */
export type ReportKind = 'overview' | 'analysis' | 'design' | 'software'

export interface ReportInfo { id: string; title: string; path: string; block: string | null; available: boolean; kind: ReportKind }

export interface ReportDoc {
  id: string | null; title: string; path: string; base: string; markdown: string; doc_title: string
  kind: ReportKind; modified: number; bytes: number; report_id?: string | null
}

export interface Figure { path: string; name: string; folder: string }

/** What the reader shows: a registered report, any markdown file by path, or the block's figure gallery. */
export type View = { kind: 'report'; id: string } | { kind: 'doc'; path: string } | { kind: 'figures' }

export const KIND_LABEL: Record<ReportKind, string> = {
  overview: 'Overview', analysis: 'Cross-design analysis', design: 'Design reports', software: 'Software baseline',
}

/** posix join + normalise ('a/b' + '../c.md' -> 'a/c.md'); null when the path climbs out of the project. */
export function joinPath(base: string, rel: string): string | null {
  const out: string[] = []
  for (const part of [...(base ? base.split('/') : []), ...rel.split('/')]) {
    if (!part || part === '.') continue
    if (part === '..') {
      if (!out.length) return null
      out.pop()
    } else out.push(part)
  }
  return out.join('/')
}

export const sourceUrl = (path: string) => `/api/source-file?path=${encodeURIComponent(path)}`

/** Files the backend serves (source.SERVABLE): opened in a new tab from a report link. */
const SERVABLE = /\.(svg|png|jpe?g|gif|md|sv|svh|v|c|h|csv|json|txt|tcl|py|sdc|log)$/i

export type LinkTarget =
  | { type: 'external'; href: string }
  | { type: 'anchor'; id: string }
  | { type: 'doc'; path: string; anchor: string | null }
  | { type: 'file'; path: string }
  | { type: 'folder'; path: string }

/** Where a link inside a report (relative to the report's folder) points. */
export function linkTarget(href: string, base: string): LinkTarget | null {
  if (/^[a-z]+:/i.test(href)) return { type: 'external', href }
  if (href.startsWith('#')) return { type: 'anchor', id: href.slice(1) }
  const [p, anchor] = href.split('#')
  const path = joinPath(base, decodeURIComponent(p))
  if (path == null) return null
  if (/\.md$/i.test(path)) return { type: 'doc', path, anchor: anchor ?? null }
  if (SERVABLE.test(path)) return { type: 'file', path }
  return { type: 'folder', path: path.replace(/\/$/, '') }
}

/** GitHub-style heading slug (lower case, punctuation dropped, spaces -> '-'). */
export const slug = (text: string) => text.toLowerCase().trim().replace(/[^\p{L}\p{N}\s-]/gu, '').replace(/\s+/g, '-')

/** Every heading (h1-h4, code blocks skipped) with its source line and unique id; the table of contents uses
 * levels 2-3, the renderer looks ids up by line, so both always agree. */
export function headings(md: string): { level: number; text: string; id: string; line: number }[] {
  const out: { level: number; text: string; id: string; line: number }[] = []
  const seen = new Map<string, number>()
  let fence = false
  md.split('\n').forEach((line, i) => {
    if (/^\s*(```|~~~)/.test(line)) fence = !fence
    if (fence) return
    const m = /^(#{1,4})\s+(.+?)\s*#*\s*$/.exec(line)
    if (!m) return
    const text = m[2].replace(/[*_`]/g, '').replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    out.push({ level: m[1].length, text, id: uniqueSlug(slug(text), seen), line: i + 1 })
  })
  return out
}

export function uniqueSlug(base: string, seen: Map<string, number>): string {
  const n = seen.get(base) ?? 0
  seen.set(base, n + 1)
  return n ? `${base}-${n}` : base
}

export const figureGroup = (folder: string) =>
  /\/analysis\/figures$/.test(folder) ? 'Cross-design analysis'
    : /nios-v_software_baseline/.test(folder) ? 'Software baseline'
      : folder.split('/').slice(-3, -2)[0]?.replace(/_/g, ' ') ?? folder
