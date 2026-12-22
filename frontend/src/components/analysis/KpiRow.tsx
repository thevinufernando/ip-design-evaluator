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


type Range = { min: number; max: number } | null
interface PerConfig { n: number; width: number; design: string; label: string; value: number; ratio: number | null }
export interface MatrixHeadline {
  device_le: number
  highest_throughput: { design: string | null; label: string | null; own_mmat: Range; board_mmat: Range; per_config: PerConfig[] }
  best_gmac: { label: string; n: number; width: number; gmac_per_s: number; le: number } | null
  smallest: { design: string | null; label: string | null; ratio: Range; per_config: PerConfig[] }
  area_time: { design: string | null; label: string | null; ratio: Range }
  no_fit: { label: string; n: number; width: number; le: number }[]
  software: { label: string; cycles_min: number; cycles_max: number; worst_cycles_max: number | null; latency_speedup: Range; throughput_speedup: Range } | null
}

const cap = (s: string | null) => (s ? s[0].toUpperCase() + s.slice(1) : '')

/** The matrix block's headline facts (backend analysis.headline_matrix, unsigned configurations). */
export function MatrixKpis({ h }: { h: MatrixHeadline }) {
  const t = h.highest_throughput, sm = h.smallest, at = h.area_time, sw = h.software
  const r = (x: Range, d = 0) => (x ? `${full(x.min, d)}–${full(x.max, d)}` : '—')
  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
      {t.design && <Tile i={0} icon={<Timer className="size-3.5" />} label="Highest throughput"
        value={<>{cap(t.label)} <span className="font-mono text-lab-300">{r(t.own_mmat)} M/s</span></>}
        sub={<>matrix products per second at its own Fmax, at every size where both designs fit ({r(t.board_mmat)} M/s on the 50 MHz board)
          {h.best_gmac && <>; peak {full(h.best_gmac.gmac_per_s, 2)} G MAC/s at {h.best_gmac.n}×{h.best_gmac.n}×{h.best_gmac.width}</>}</>} />}
      {sm.design && <Tile i={1} icon={<Ruler className="size-3.5" />} label="Smallest"
        value={<>{cap(sm.label)} <span className="font-mono text-lab-300">{r(sm.ratio, 2)}×</span></>}
        sub={<span className="font-mono">{sm.per_config.map((x) => `${x.n}×${x.n}×${x.width}: ${full(x.value)}`).join(' · ')} LEs</span>} />}
      <Tile i={2} icon={<ShieldAlert className="size-3.5" />} label="Does not fit the EP4CE22"
        value={h.no_fit.length ? h.no_fit.map((x) => `${cap(x.label.split(' (')[0])} ${x.n}×${x.n}×${x.width}`).join(', ') : 'none'}
        sub={<span className="font-mono">{h.no_fit.map((x) => `${full(x.le)} LEs`).join(' · ')} estimated vs {full(h.device_le)} available</span>} />
      {at.design && <Tile i={3} icon={<Gauge className="size-3.5" />} label="Lowest area × latency"
        value={<>{cap(at.label)} <span className="font-mono text-lab-300">{r(at.ratio, 1)}×</span></>}
        sub="lower LE·ns for one product at a time, at every size where both designs fit" />}
      {sw && <Tile i={4} icon={<MemoryStick className="size-3.5" />} label="Hardware vs software"
        value={<span className="font-mono">{r(sw.throughput_speedup)}× <span className="font-sans text-sm text-zinc-400">throughput</span></span>}
        sub={<>{r(sw.latency_speedup)}× lower latency than the optimised C on the Nios V ({full(Math.round(sw.cycles_min))}–{full(Math.round(sw.cycles_max))} cycles per matrix), same 50 MHz clock</>} />}
      <Tile i={5} icon={<Cpu className="size-3.5" />} label="Scope"
        value="Unsigned, 3×3 … 7×7, 8 / 16 bit" sub="the fused engine's pipeline-depth variants are compared under Design options and in the Explorer" />
    </div>
  )
}
