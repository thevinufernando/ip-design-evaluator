import { motion } from 'motion/react'
import { SECTIONS, type SectionId } from './sections'

export type Origin = 'live' | 'stored' | 'reference' | 'mixed'

const ORIGIN: Record<Origin, { label: string; cls: string; title: string }> = {
  live: { label: 'LIVE', cls: 'border-lab-700/60 text-lab-400', title: 'Computed now (simulator, board or Nios V)' },
  stored: { label: 'STORED', cls: 'border-zinc-600 text-zinc-400', title: 'Pre-computed results from the design project' },
  reference: { label: 'REFERENCE', cls: 'border-mint-400/50 text-mint-400', title: 'Computed by Python, not by a design' },
  mixed: { label: 'LIVE + STORED', cls: 'border-lab-700/60 text-lab-400', title: 'Live runs next to the stored results' },
}

export function OriginBadge({ origin, extra }: { origin: Origin; extra?: string }) {
  const o = ORIGIN[origin]
  return (
    <span title={o.title} className={`rounded border px-1.5 py-px text-[10px] font-semibold tracking-wide ${o.cls}`}>
      {o.label}{extra && <span className="ml-1 font-normal text-zinc-500">{extra}</span>}
    </span>
  )
}

/** One page section: anchor, heading with icon, origin badge, fade-in when scrolled into view. */
export default function Section({ id, subtitle, origin, originExtra, actions, children }: {
  id: SectionId; subtitle?: string; origin?: Origin; originExtra?: string; actions?: React.ReactNode; children: React.ReactNode
}) {
  const s = SECTIONS.find((x) => x.id === id)!
  const Icon = s.icon
  return (
    <section id={id} data-section className="scroll-mt-28 py-8">
      <motion.div initial={{ opacity: 0, y: 14 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true, margin: '-60px' }} transition={{ duration: 0.4 }}>
        <div className="mb-5 flex flex-wrap items-end justify-between gap-3 border-b border-ink-700 pb-3">
          <div className="flex items-center gap-3">
            <span className="flex size-9 items-center justify-center rounded-lg border border-lab-700/50 bg-lab-500/10">
              <Icon className="size-4.5 text-lab-400" />
            </span>
            <div>
              <h2 className="text-xl font-semibold tracking-tight text-zinc-100">{s.label}</h2>
              {subtitle && <p className="text-xs text-zinc-500">{subtitle}</p>}
            </div>
          </div>
          <div className="flex items-center gap-2">
            {actions && <span className="print:hidden">{actions}</span>}
            {origin && <OriginBadge origin={origin} extra={originExtra} />}
          </div>
        </div>
        {children}
      </motion.div>
    </section>
  )
}
