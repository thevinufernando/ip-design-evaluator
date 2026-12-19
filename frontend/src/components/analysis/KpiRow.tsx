import { Cpu, Gauge, MemoryStick, Ruler, ShieldAlert, Timer } from 'lucide-react'
import { motion } from 'motion/react'
import type { Headline } from '../../lib/analysis'
import type { BlockOp } from '../../lib/blockOps'
import { full } from './theme'

function Tile({ icon, label, value, sub, i }: { icon: React.ReactNode; label: string; value: React.ReactNode; sub: React.ReactNode; i: number }) {
  return (
    <motion.div initial={{ opacity: 0, y: 8 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true }} transition={{ delay: i * 0.05 }}
      className="rounded-xl border border-ink-600 bg-ink-900/70 p-4">
      <div className="flex items-center gap-1.5 text-[11px] uppercase tracking-wider text-zinc-500">{icon}{label}</div>
      <div className="mt-1.5 text-lg font-semibold text-zinc-100">{value}</div>
      <div className="mt-0.5 text-[11px] leading-snug text-zinc-500">{sub}</div>
    </motion.div>
  )
}

/** The headline facts, each derived from the stored data (backend /analysis), not typed in. */
export default function KpiRow({ h, op }: { h: Headline; op: BlockOp }) {
  const widths = Object.keys(h.smallest).map(Number).sort((a, b) => a - b)
  const dom = [...new Set(h.dominated.map((d) => d.label))]
  const domBy = [...new Set(h.dominated.map((d) => d.by_label))].filter((b) => !dom.includes(b))
  const sq = h.sta_vs_measured.square_unsigned
  const all = h.sta_vs_measured.all_probes
  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
      {h.fastest && <Tile i={0} icon={<Timer className="size-3.5" />} label="Fastest"
        value={<>{h.fastest.label} <span className="font-mono text-lab-300">{full(h.fastest.measured_ns, 1)} ns</span></>}
        sub={<>measured at {h.fastest.width}×{h.fastest.width} on the board{h.fastest.board_cycles && <>; {h.fastest.board_cycles.cycles} cycles at 50 MHz up to {h.fastest.board_cycles.max_width} bits</>}</>} />}
      {h.smallest_design && <Tile i={1} icon={<Ruler className="size-3.5" />} label="Smallest"
        value={h.smallest[String(widths[0])].label}
        sub={<span className="font-mono">{widths.map((w) => full(h.smallest[String(w)].le)).join(' / ')} LEs for {widths[0]}–{widths[widths.length - 1]} bit</span>} />}
      <Tile i={2} icon={<ShieldAlert className="size-3.5" />} label="Does not fit the EP4CE22"
        value={h.no_fit.length ? h.no_fit.map((x) => `${x.label.split(' (')[0]} ${x.width}`).join(', ') : 'none'}
        sub={<span className="font-mono">{h.no_fit.map((x) => `${full(x.le)} LEs`).join(' · ')} estimated vs {full(h.device_le)} available</span>} />
      <Tile i={3} icon={<Gauge className="size-3.5" />} label="Dominated designs"
        value={dom.length ? dom.map((d) => d.split(' (')[0]).join(', ') : 'none'}
        sub={domBy.length ? <>{domBy.join(', ')} is smaller and faster at every width where both fit</> : 'another design is smaller and faster at every width'} />
      {h.software && <Tile i={4} icon={<MemoryStick className="size-3.5" />} label="Hardware vs software"
        value={<span className="font-mono">{full(h.software.speedup_min, h.software.speedup_min < 10 ? 1 : 0)}–{full(h.software.speedup_max, 0)}× <span className="font-sans text-sm text-zinc-400">faster</span></span>}
        sub={<>than the compiler {op.id === 'divider' ? '/ %' : '*'} on the Nios V ({full(Math.round(h.software.cycles_min))}–{full(Math.round(h.software.cycles_max))} cycles typical{h.software.worst_cycles_max != null && <>, up to {full(h.software.worst_cycles_max)}</>}), same 50 MHz clock{h.software.speedup_worst_max != null && <>; {full(h.software.speedup_worst_min, 0)}–{full(h.software.speedup_worst_max, 0)}× against its worst case</>}{h.software.scope?.startsWith('board') && <> · board-measured designs</>}</>} />}
      {sq && <Tile i={5} icon={<Cpu className="size-3.5" />} label="Measured vs static timing"
        value={<span className="font-mono">{sq.min.toFixed(0)}–{sq.max.toFixed(0)} %</span>}
        sub={<>of the slow-corner STA delay, {sq.n} W×W {op.id === 'divider' ? 'probes' : 'designs'}{all && all.n !== sq.n && <> ({all.min.toFixed(0)}–{all.max.toFixed(0)} % over all {all.n} probes)</>}</>} />}
    </div>
  )
}
