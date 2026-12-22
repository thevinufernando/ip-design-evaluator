import { motion } from 'motion/react'
import { useMemo, useState } from 'react'
import type { Analysis, PerfView, SummaryRow } from '../../lib/analysis'
import { blockOp } from '../../lib/blockOps'
import type { Block } from '../../lib/blocks'
import type { Design } from '../../lib/live'
import { useStored } from '../../lib/useStored'
import ErrorCard from '../ErrorCard'
import BlockStatusPanel from '../shell/BlockStatusPanel'
import DelayPanel from './DelayPanel'
import KpiRow, { MatrixKpis, type MatrixHeadline } from './KpiRow'
import OptionsPanel from './OptionsPanel'
import ParetoChart from './ParetoChart'
import SpeedupBars from './SpeedupBars'
import WidthChart, { type MetricSpec, type Series } from './WidthChart'

/** Multiplier fallback; each block's representative designs come from the registry (default_shown). */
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
  const [widthPick, setWidth] = useState<number | null>(null)
  const [ew, setEw] = useState(8)                                      // matrix: element width shown
  const [picked, setShown] = useState<Set<string> | null>(null)          // null = the block's default set
  const defaults = an.res?.data.default_shown ?? DEFAULT_SHOWN
  const shown = picked ?? new Set(defaults)
  const op = blockOp(block.id)
  const met = an.res?.data.metrics
  const num = (r: SummaryRow, k: string | undefined) => (k && typeof r[k] === 'number' ? (r[k] as number) : null)

  const matrix = an.res?.data.axis === 'n'
  // Matrix block: the x axis is the matrix size N at one element width (unsigned, as the block's analysis report
  // compares); speed-ups over the optimised C are derived here from the stored cycles (software ÷ hardware).
  const rows = useMemo(() => {
    const raw = sum.res?.data ?? []
    if (!matrix) return raw
    const sel = raw.filter((r) => r.width === ew && !r.signed)
    const sw = (n: number) => sel.find((x) => x.design === 'mm_sw' && x.n === n)
    return sel.map((r) => {
      const s = sw(r.n as number)
      return { ...r, width: r.n as number, elem_width: r.width,
        speedup_vs_c_board: r.kind !== 'sw' && s?.board_latency_cycles && r.board_latency_cycles ? s.board_latency_cycles / r.board_latency_cycles : null,
        speedup_vs_c_time: r.kind !== 'sw' && s?.latency_ns && r.latency_ns ? s.latency_ns / r.latency_ns : null }
    })
  }, [sum.res, matrix, ew])
  const designs = des.res?.data ?? []
  const widths = useMemo(() => [...new Set(rows.map((r) => r.width))].sort((a, b) => a - b), [rows])
  const width = widthPick != null && widths.includes(widthPick) ? widthPick : widths.includes(32) ? 32 : widths[widths.length - 1]
  const xAxis = matrix ? { label: `matrix size N (N × N × ${ew}-bit elements, unsigned)`, fmt: (n: number) => `${n}×${n}` } : undefined
  const at = matrix ? `${width}×${width}×${ew}` : undefined
  const colors = Object.fromEntries(designs.map((d) => [d.key, d.color]))
  const labels = Object.fromEntries(designs.map((d) => [d.key, d.label]))
  // coloured series in palette-slot order (the order validated on the dark surface), then the neutral ones
  const series: Series[] = designs.filter((d) => shown.has(d.key))
    .sort((x, y) => (x.slot ?? 99) - (y.slot ?? 99))
    .map((d) => ({ key: d.key, label: d.label, color: d.color, dashed: d.key === op.hand }))
  const h = an.res?.data.headline

  if (!active) return <BlockStatusPanel block={block} />
  if (sum.error || an.error) return <ErrorCard error={sum.error ?? an.error} />
  if (!rows.length || !h) return <div className="h-96 animate-pulse rounded-xl bg-ink-800/40" />

  const derived = (r: SummaryRow) => (view === 'board' && r.board_source === 'formula' ? 'derived from the latency formula, not run on the board' : null)
  const ops = met?.ops ?? 'products', one = met?.op ?? 'product'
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
      ? { title: 'Latency on the board', unit: `clock cycles at 50 MHz, ${matrix ? 'first k-slice in to last row of C' : 'operand capture to result'} · log scale`, value: (r) => r.board_latency_cycles, note: derived,
          footnote: `Measured with the on-board bench; hollow markers are widths not run on the board (latency formula of the design). Software: mean cycles per ${one}.` }
      : { title: 'Latency at each design’s own Fmax', unit: `ns per ${one} · log scale`, value: (r) => r.latency_ns,
          footnote: 'Combinational: one period 1/Fmax; clocked designs: their latency in periods; software: cycles at the Nios’ 70.2 MHz (ANALYSIS_REPORT §3).' },
    board
      ? { title: 'Throughput on the board', unit: `million ${ops} per second at 50 MHz · log scale`, value: (r) => num(r, met?.board_throughput ?? 'board_mops'), note: derived,
          footnote: matrix ? '50 MHz divided by the matrix interval measured on the board (a new matrix every II cycles).' : '50 MHz divided by the initiation interval measured on the board.' }
      : { title: 'Throughput at each design’s own Fmax', unit: `million ${ops} per second · log scale`, value: (r) => num(r, met?.throughput ?? 'throughput_mops'),
          footnote: matrix ? 'Fmax divided by the matrix interval (systolic array: N cycles; fused engine: N² cycles).' : `Combinational and pipelined: Fmax (a new ${one} every cycle); sequential: Fmax / initiation interval.` },
  ]
  const areaTime: MetricSpec = { title: 'Area × time', unit: 'LEs × latency in ns at own Fmax · lower is better · log scale', value: (r) => r.area_time_le_ns,
    footnote: `Cost of one ${one} in silicon-time: small-and-slow and big-and-fast designs meet here.` }

  return (
    <div className="space-y-5">
      {/* one filter row: scopes everything below */}
      <div className="sticky top-[6.6rem] z-20 -mx-1 flex items-center gap-x-5 rounded-xl border border-ink-600 bg-ink-950/90 px-3 py-2 backdrop-blur">
        <Seg label="Performance" value={view} onChange={setView} options={[['board', 'On the board · 50 MHz'], ['own', 'At own Fmax']]} />
        <Seg label={matrix ? 'Size' : 'Width'} value={String(width) as `${number}`} onChange={(v) => setWidth(Number(v))}
          options={widths.map((w) => [String(w) as `${number}`, matrix ? `${w}×${w}` : `${w}`])} />
        {matrix && <Seg label="Elements" value={String(ew) as `${number}`} onChange={(v) => setEw(Number(v))}
          options={[['8', '8-bit'], ['16', '16-bit']]} />}
        <div className="flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto whitespace-nowrap pb-0.5 [scrollbar-width:thin]">
          <span className="text-[11px] text-zinc-500">Designs</span>
          {designs.map((d) => {
            const on = shown.has(d.key)
            return (
              <button key={d.key} aria-pressed={on} title={`${d.label}: ${d.principle}`}
                onClick={() => setShown(() => { const n = new Set(shown); if (n.has(d.key)) n.delete(d.key); else n.add(d.key); return n })}
                className={`flex shrink-0 items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] transition ${on ? 'border-ink-500 text-zinc-200' : 'border-ink-700 text-zinc-600 hover:text-zinc-400'}`}>
                <span className="inline-block h-0.5 w-3 rounded" style={{ background: on ? d.color : '#3f3f46' }} />
                {d.label.replace('Software: ', '')}
              </button>
            )
          })}
          <button onClick={() => setShown(null)} className="text-[11px] text-zinc-600 hover:text-lab-300">reset</button>
        </div>
      </div>

      {matrix ? <MatrixKpis h={h as unknown as MatrixHeadline} /> : <KpiRow h={h} op={op} />}

      <div className="grid gap-4 lg:grid-cols-2">
        {specs.map((s) => <WidthChart key={s.title} rows={rows} series={series} widths={widths} spec={s} x={xAxis} />)}
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <ParetoChart rows={rows} width={width} view={view} labels={labels} at={at} />
        <SpeedupBars rows={rows} width={width} view={view} labels={labels} unit={one} at={at} derived={matrix}
          compiler={matrix ? 'optimised C' : op.id === 'divider' ? 'compiler / %' : 'compiler *'} swKey={matrix ? 'mm_sw' : 'c_sw'} />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <WidthChart rows={rows} series={series} widths={widths} spec={areaTime} x={xAxis} />
        <OptionsPanel groups={an.res!.data.options} colors={colors} matrix={matrix} />
      </div>

      {an.res!.data.delay.length > 0 && <DelayPanel block={block.id} delay={an.res!.data.delay} labels={labels} colors={colors} />}
    </div>
  )
}
