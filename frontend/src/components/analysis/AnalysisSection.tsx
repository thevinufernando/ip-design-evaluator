import { motion } from 'motion/react'
import { useMemo, useState } from 'react'
import type { Analysis, PerfView, SummaryRow } from '../../lib/analysis'
import type { Block } from '../../lib/blocks'
import type { Design } from '../../lib/live'
import { useStored } from '../../lib/useStored'
import ErrorCard from '../ErrorCard'
import BlockStatusPanel from '../shell/BlockStatusPanel'
import DelayPanel from './DelayPanel'
import KpiRow from './KpiRow'
import OptionsPanel from './OptionsPanel'
import ParetoChart from './ParetoChart'
import SpeedupBars from './SpeedupBars'
import WidthChart, { type MetricSpec, type Series } from './WidthChart'

/** The five representative designs of the design project's figures + the compiler '*' (primary software reference). */
const DEFAULT_SHOWN = ['v2', 'r8', 'sa', 'arr', 'dad', 'c_sw']

function Seg<T extends string>({ value, options, onChange, label }: { value: T; options: [T, string][]; onChange: (v: T) => void; label: string }) {
  return (
    <div className="flex items-center gap-2">
      <span className="text-[11px] text-zinc-500">{label}</span>
      <div className="relative flex rounded-lg border border-ink-600 bg-ink-900 p-0.5 text-xs" role="radiogroup" aria-label={label}>
        {options.map(([k, l]) => (
          <button key={k} role="radio" aria-checked={value === k} onClick={() => onChange(k)}
            className={`relative z-10 rounded-md px-2.5 py-1 transition ${value === k ? 'text-ink-950' : 'text-zinc-400 hover:text-zinc-200'}`}>
            {value === k && <motion.span layoutId={`seg-${label}`} className="absolute inset-0 -z-10 rounded-md bg-lab-500" transition={{ type: 'spring', damping: 30, stiffness: 400 }} />}
            {l}
          </button>
        ))}
      </div>
    </div>
  )
}

export default function AnalysisSection({ block }: { block: Block }) {
  const active = block.status === 'active'
  const sum = useStored<SummaryRow[]>(active ? `/api/blocks/${block.id}/summary` : null)
  const an = useStored<Analysis>(active ? `/api/blocks/${block.id}/analysis` : null)
  const des = useStored<Design[]>(active ? `/api/blocks/${block.id}/designs` : null)
  const [view, setView] = useState<PerfView>('board')
  const [width, setWidth] = useState(32)
  const [shown, setShown] = useState<Set<string>>(new Set(DEFAULT_SHOWN))

  const rows = useMemo(() => sum.res?.data ?? [], [sum.res])
  const designs = des.res?.data ?? []
  const widths = useMemo(() => [...new Set(rows.map((r) => r.width))].sort((a, b) => a - b), [rows])
  const colors = Object.fromEntries(designs.map((d) => [d.key, d.color]))
  const labels = Object.fromEntries(designs.map((d) => [d.key, d.label]))
  const series: Series[] = designs.filter((d) => shown.has(d.key))
    .map((d) => ({ key: d.key, label: d.label, color: d.color, dashed: d.key === 'sa_sw' }))
  const h = an.res?.data.headline

  if (!active) return <BlockStatusPanel block={block} />
  if (sum.error || an.error) return <ErrorCard error={sum.error ?? an.error} />
  if (!rows.length || !h) return <div className="h-96 animate-pulse rounded-xl bg-ink-800/40" />

  const derived = (r: SummaryRow) => (view === 'board' && r.board_source === 'formula' ? 'derived ⌈W/k⌉+1, not run on the board' : null)
  const board = view === 'board'
  const specs: MetricSpec[] = [
    { title: 'Area', unit: 'post-fit logic elements (LEs) · log scale', value: (r) => r.le,
      note: (r) => (r.fit === 0 ? 'synthesis estimate: does not fit' : null),
      reference: { value: h.device_le, label: `EP4CE22: ${h.device_le.toLocaleString()} LEs` },
      footnote: 'Software lines: the whole Nios V/m system. Hollow markers: does not fit the device (synthesis estimate).' },
    { title: 'Maximum clock frequency', unit: 'worst-case Fmax, slow corner 85 °C (MHz) · log scale', value: (r) => r.fmax_mhz,
      reference: { value: 50, label: 'board clock 50 MHz' },
      footnote: 'Static timing analysis (a worst-case bound, not a measurement). Software lines: the Nios V/m system clock.' },
    board
      ? { title: 'Latency on the board', unit: 'clock cycles at 50 MHz, operand capture to result · log scale', value: (r) => r.board_latency_cycles, note: derived,
          footnote: 'Measured with the on-board bench; hollow markers are sequential widths not run on the board (⌈W/k⌉+1). Software: mean cycles per product.' }
      : { title: 'Latency at each design’s own Fmax', unit: 'ns per product · log scale', value: (r) => r.latency_ns,
          footnote: 'Combinational: one period 1/Fmax; sequential: ⌈W/k⌉ periods; software: cycles at the Nios’ 70.2 MHz (ANALYSIS_REPORT §3).' },
    board
      ? { title: 'Throughput on the board', unit: 'million products per second at 50 MHz · log scale', value: (r) => r.board_mops, note: derived,
          footnote: '50 MHz divided by the initiation interval measured on the board.' }
      : { title: 'Throughput at each design’s own Fmax', unit: 'million products per second · log scale', value: (r) => r.throughput_mops,
          footnote: 'Combinational: Fmax (a new product every cycle); sequential: Fmax / (⌈W/k⌉+1).' },
  ]
  const areaTime: MetricSpec = { title: 'Area × time', unit: 'LEs × latency in ns at own Fmax · lower is better · log scale', value: (r) => r.area_time_le_ns,
    footnote: 'Cost of one product in silicon-time: small-and-slow and big-and-fast designs meet here.' }

  return (
    <div className="space-y-5">
      {/* one filter row: scopes everything below */}
      <div className="sticky top-[6.6rem] z-20 -mx-1 flex items-center gap-x-5 rounded-xl border border-ink-600 bg-ink-950/90 px-3 py-2 backdrop-blur">
        <Seg label="Performance" value={view} onChange={setView} options={[['board', 'On the board · 50 MHz'], ['own', 'At own Fmax']]} />
        <Seg label="Width" value={String(width) as `${number}`} onChange={(v) => setWidth(Number(v))}
          options={widths.map((w) => [String(w) as `${number}`, `${w}`])} />
        <div className="flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto whitespace-nowrap pb-0.5 [scrollbar-width:thin]">
          <span className="text-[11px] text-zinc-500">Designs</span>
          {designs.map((d) => {
            const on = shown.has(d.key)
            return (
              <button key={d.key} aria-pressed={on} title={`${d.label}: ${d.principle}`}
                onClick={() => setShown((s) => { const n = new Set(s); if (n.has(d.key)) n.delete(d.key); else n.add(d.key); return n })}
                className={`flex shrink-0 items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] transition ${on ? 'border-ink-500 text-zinc-200' : 'border-ink-700 text-zinc-600 hover:text-zinc-400'}`}>
                <span className="inline-block h-0.5 w-3 rounded" style={{ background: on ? d.color : '#3f3f46', ...(d.key === 'sa_sw' ? { backgroundImage: 'none' } : {}) }} />
                {d.label.replace('Software: ', '')}
              </button>
            )
          })}
          <button onClick={() => setShown(new Set(DEFAULT_SHOWN))} className="text-[11px] text-zinc-600 hover:text-lab-300">reset</button>
        </div>
      </div>

      <KpiRow h={h} />

      <div className="grid gap-4 lg:grid-cols-2">
        {specs.map((s) => <WidthChart key={s.title} rows={rows} series={series} widths={widths} spec={s} />)}
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <ParetoChart rows={rows} width={width} view={view} labels={labels} />
        <SpeedupBars rows={rows} width={width} view={view} labels={labels} />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <WidthChart rows={rows} series={series} widths={widths} spec={areaTime} />
        <OptionsPanel groups={an.res!.data.options} colors={colors} />
      </div>

      <DelayPanel block={block.id} delay={an.res!.data.delay} labels={labels} colors={colors} />
    </div>
  )
}
