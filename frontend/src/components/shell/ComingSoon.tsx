import { Construction } from 'lucide-react'

/** Placeholder for a section that a later build step fills in. */
export default function ComingSoon({ what, step, bullets }: { what: string; step: number; bullets?: string[] }) {
  return (
    <div className="rounded-xl border border-dashed border-ink-500 bg-ink-900/40 p-6">
      <div className="flex items-center gap-2 text-sm text-zinc-300">
        <Construction className="size-4 text-warn-400" /> {what} <span className="text-zinc-500">· arrives in build step {step}</span>
      </div>
      {bullets && (
        <ul className="mt-3 grid gap-1.5 text-xs text-zinc-500 sm:grid-cols-2">
          {bullets.map((b) => <li key={b} className="flex gap-2"><span className="text-lab-700">▸</span>{b}</li>)}
        </ul>
      )}
    </div>
  )
}
