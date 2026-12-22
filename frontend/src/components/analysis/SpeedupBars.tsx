import { motion } from 'motion/react'
import type { PerfView, SummaryRow } from '../../lib/analysis'
import ChartCard from './ChartCard'
import { full } from './theme'

/** How many times faster than the compiler ('*', or '/' '%') on the Nios V, per design at one width: ranked bars, one hue. */
export default function SpeedupBars({ rows, width, view, labels, compiler = 'compiler *', unit = 'product', swKey = 'c_sw', at, derived = false }: {
  rows: SummaryRow[]; width: number; view: PerfView; labels: Record<string, string>; compiler?: string; unit?: string
  swKey?: string; at?: string; derived?: boolean        // derived: speed-ups computed here from the stored cycles / latencies
}) {
  const where = at ?? `${width} bits`
  const key = view === 'board' ? 'speedup_vs_c_board' : 'speedup_vs_c_time'
  const items = rows.filter((r) => r.width === width && r.kind !== 'sw' && r[key] != null)
    .map((r) => ({ r, v: r[key] as number })).sort((a, b) => b.v - a.v)
  const max = Math.max(1, ...items.map((x) => x.v))
  const sw = rows.find((r) => r.design === swKey && r.width === width)
  const pos = (v: number) => 0.8 * Math.log10(Math.max(1, v)) / Math.log10(max)   // leave room for the value label
  return (
    <ChartCard title={`Hardware vs software at ${where}`}
      subtitle={view === 'board' ? `speed-up over the ${compiler} on the Nios V/m, both at 50 MHz (cycles) · log scale`
        : `speed-up over the ${compiler} at each one’s own clock (hardware Fmax vs Nios 70.2 MHz) · log scale`}
      table={{ columns: ['design', 'speed-up ×', 'source'], rows: items.map(({ r, v }) => [labels[r.design] ?? r.label, full(v, 1), r.board_source === 'formula' ? 'derived latency' : 'board']) }}
      footnote={sw && <>{compiler[0].toUpperCase() + compiler.slice(1)} at {where}: {full(sw.board_latency_cycles, 1)} cycles per {unit} on average (stored software baseline){derived ? '; speed-up = software cycles ÷ hardware latency (both stored)' : ''}.</>}>
      <ul className="space-y-1.5">
        {items.map(({ r, v }, i) => (
          <li key={r.design} className="grid grid-cols-[11rem_1fr] items-center gap-3 text-xs">
            <span className="flex min-w-0 items-center gap-2 text-zinc-300">
              <span className="size-2 shrink-0 rounded-full" style={{ background: r.color }} />
              <span className="truncate">{labels[r.design] ?? r.label}</span>
            </span>
            <div className="relative h-5">
              <motion.div className="absolute inset-y-0.5 left-0 rounded-r bg-lab-600/70" initial={{ width: 0 }}
                animate={{ width: `${pos(v) * 100}%` }} transition={{ duration: 0.6, delay: i * 0.04 }}
                style={r.board_source === 'formula' && view === 'board' ? { background: 'repeating-linear-gradient(135deg, #1fd96b55 0 5px, transparent 5px 10px)', border: '1px dashed #1fd96b' } : undefined} />
              <span className="absolute top-1/2 -translate-y-1/2 pl-1.5 font-mono text-zinc-100" style={{ left: `${pos(v) * 100}%` }}>
                {full(v, 1)}×
              </span>
            </div>
          </li>
        ))}
      </ul>
    </ChartCard>
  )
}
