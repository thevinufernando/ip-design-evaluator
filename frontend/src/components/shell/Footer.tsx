import { useJSON } from '../../lib/useStored'

interface Meta { source: { root: string; commit_short: string | null; commit_date: string | null; dirty?: boolean } }

export default function Footer() {
  const { res } = useJSON<Meta>('/api/meta')
  return (
    <footer className="mt-10 border-t border-ink-700">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-2 px-6 py-5 text-[11px] text-zinc-600">
        <span>VeriLab · IP design evaluator · MIT License</span>
        {res && <span className="font-mono">design project {res.source.root} @ {res.source.commit_short ?? '—'} ({res.source.commit_date?.slice(0, 10)}){res.source.dirty ? ' + uncommitted changes' : ''} · read-only</span>}
      </div>
    </footer>
  )
}
