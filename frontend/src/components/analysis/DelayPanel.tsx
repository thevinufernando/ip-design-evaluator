import { useMemo, useState } from 'react'
import { CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import type { DelayCurve, DelayRow } from '../../lib/analysis'
import { useStored } from '../../lib/useStored'
import ChartCard from './ChartCard'
import { CHART, full } from './theme'

const sign = (r: DelayRow) => `${r.a_signed ? 's' : 'u'}${r.b_signed ? 's' : 'u'}`
const keyOf = (r: DelayRow) => `${r.project}/${r.name}`   // probe names repeat across projects
const probeLabel = (r: DelayRow, label: string) => `${label} ${r.wa}×${r.wb} ${sign(r)}${r.suffix ? ` (${r.suffix})` : ''}`

/** Measured propagation delay vs the Timing Analyzer's prediction, and the settling curve of one probe. */
export default function DelayPanel({ block, delay, labels, colors }: {
  block: string; delay: DelayRow[]; labels: Record<string, string>; colors: Record<string, string>
}) {
  const [scope, setScope] = useState<'square' | 'all'>('square')
  const rows = delay.filter((r) => scope === 'all' || (r.wa === r.wb && !r.a_signed && !r.b_signed && !r.suffix))
    .sort((a, b) => a.wa * a.wb - b.wa * b.wb || (labels[a.design] ?? '').localeCompare(labels[b.design] ?? ''))
  const max = Math.max(...rows.map((r) => r.sta_slow_85c_window_ns)) * 1.08
  const x = (v: number) => `${(v / max) * 100}%`
  const def = delay.find((r) => r.name === 'probe_dad_64x64_uu') ?? delay[0]
  const [probe, setProbe] = useState(def ? keyOf(def) : undefined)
  const sel = delay.find((r) => keyOf(r) === probe)
  const pct = rows.map((r) => r.measured_vs_slow85_pct)

  return (
    <div className="grid gap-4 xl:grid-cols-2">
      <ChartCard title="Measured delay vs static timing analysis"
        subtitle="error-free capture window measured on the board (dot) vs the slow-corner STA prediction (ring), ns"
        table={{ columns: ['probe', 'measured ns', 'STA slow 85 °C ns', 'STA fast 0 °C ns', 'measured / STA %'],
          rows: rows.map((r) => [probeLabel(r, labels[r.design] ?? r.design), full(r.window_core_ns, 3), full(r.sta_slow_85c_window_ns, 3), full(r.sta_fast_0c_window_ns, 3), full(r.measured_vs_slow85_pct, 1)]) }}
        footnote={<>Measured = {pct.length ? `${Math.min(...pct).toFixed(0)}–${Math.max(...pct).toFixed(0)} %` : '—'} of the slow-corner STA value
          over these {rows.length} probes. STA is a worst-case bound (slow silicon, 85 °C), not a measurement. Grey tick: fast-corner STA (0 °C).</>}>
        <div className="mb-2 flex gap-1 text-[11px]">
          {(['square', 'all'] as const).map((s) => (
            <button key={s} onClick={() => setScope(s)} aria-pressed={scope === s}
              className={`rounded-md border px-2 py-0.5 ${scope === s ? 'border-lab-700 text-lab-300' : 'border-ink-600 text-zinc-500 hover:text-zinc-300'}`}>
              {s === 'square' ? 'W×W unsigned' : `all ${delay.length} probes`}
            </button>
          ))}
        </div>
        <ul className="max-h-96 space-y-1 overflow-y-auto pr-1">
          {rows.map((r) => (
            <li key={keyOf(r)} className="grid grid-cols-[9.5rem_1fr_3rem] items-center gap-2 text-[11px]"
              title={`${probeLabel(r, labels[r.design] ?? r.design)}: measured ${full(r.window_core_ns, 3)} ns, STA ${full(r.sta_slow_85c_window_ns, 3)} ns`}>
              <button onClick={() => setProbe(keyOf(r))} aria-pressed={probe === keyOf(r)} className={`flex min-w-0 items-center gap-1.5 text-left ${probe === keyOf(r) ? 'text-lab-300' : 'text-zinc-400 hover:text-zinc-200'}`}>
                <span className="size-2 shrink-0 rounded-full" style={{ background: colors[r.design] }} />
                <span className="truncate">{probeLabel(r, labels[r.design] ?? r.design)}</span>
              </button>
              <div className="relative h-4">
                <span className="absolute top-1/2 h-px -translate-y-1/2 bg-ink-500" style={{ left: x(r.window_core_ns), width: `calc(${x(r.sta_slow_85c_window_ns)} - ${x(r.window_core_ns)})` }} />
                <span className="absolute top-0.5 h-3 w-px bg-zinc-600" style={{ left: x(r.sta_fast_0c_window_ns) }} />
                <span className="absolute top-1/2 size-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2" style={{ left: x(r.sta_slow_85c_window_ns), borderColor: CHART.reference }} />
                <span className="absolute top-1/2 size-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full ring-2 ring-ink-900" style={{ left: x(r.window_core_ns), background: colors[r.design] }} />
              </div>
              <span className="text-right font-mono text-zinc-300">{full(r.measured_vs_slow85_pct, 0)}%</span>
            </li>
          ))}
        </ul>
      </ChartCard>
      {sel && <SettlingCurve block={block} row={sel} label={probeLabel(sel, labels[sel.design] ?? sel.design)} color={colors[sel.design] ?? CHART.accent} />}
    </div>
  )
}

function SettlingCurve({ block, row, label, color }: { block: string; row: DelayRow; label: string; color: string }) {
  const sta = row.sta_slow_85c_window_ns
  const { res, loading } = useStored<DelayCurve>(`/api/blocks/${block}/delay/${row.name}?project=${encodeURIComponent(row.project)}`)
  const c = res?.data
  const data = useMemo(() => (c?.fine ?? []).filter((p) => p.frac != null).map((p) => ({ ns: p.ns, pct: +(p.frac! * 100).toFixed(2) })), [c])
  const lo = data.length ? Math.max(0, Math.floor((data.find((d) => d.pct < 100)?.ns ?? data[0].ns) - 1)) : 0
  const hi = c ? Math.ceil(Math.max(c.window_core_ns, sta ?? 0) * 1.08 + 1) : 10
  const shown = data.filter((d) => d.ns >= lo && d.ns <= hi)
  return (
    <ChartCard title={`Settling curve · ${label}`}
      subtitle="share of results still wrong when captured this long after launch (fine sweep, 156 ps steps), %"
      table={c ? { columns: ['capture time ns', 'still wrong %'], rows: shown.filter((_, i) => i % 2 === 0).map((d) => [full(d.ns, 3), full(d.pct, 2)]) } : undefined}
      footnote={c && <>The design is error-free from {full(c.window_core_ns, 3)} ns (measured window); half of the results have settled by {full(c.window_50pct_ns, 3)} ns.
        Dashed lines: measured window and slow-corner STA ({full(sta, 3)} ns). Click a probe on the left to switch.</>}>
      <div className={`h-80 transition-opacity ${loading ? 'opacity-50' : ''}`}>
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={shown} margin={{ top: 12, right: 18, bottom: 6, left: 0 }}>
            <CartesianGrid stroke={CHART.grid} vertical={false} />
            <XAxis dataKey="ns" type="number" domain={[lo, hi]} tick={{ fill: CHART.textMuted, fontSize: 11 }} axisLine={{ stroke: CHART.grid }} tickLine={false}
              tickFormatter={(v) => `${v}`} label={{ value: 'capture time after launch (ns)', position: 'insideBottom', offset: -2, fill: CHART.textMuted, fontSize: 10 }} height={34} />
            <YAxis domain={[0, 100]} ticks={[0, 25, 50, 75, 100]} tick={{ fill: CHART.textMuted, fontSize: 11 }} axisLine={false} tickLine={false} width={36} unit="%" />
            {c && <ReferenceLine x={c.window_core_ns} stroke={CHART.reference} strokeDasharray="6 4" strokeWidth={1.5}
              label={{ value: `measured ${full(c.window_core_ns, 2)} ns`, position: 'insideTopRight', fill: CHART.textSecondary, fontSize: 10 }} />}
            {sta != null && <ReferenceLine x={sta} stroke={CHART.reference} strokeDasharray="6 4" strokeWidth={1.5}
              label={{ value: `STA ${full(sta, 2)} ns`, position: 'insideBottomRight', fill: CHART.textSecondary, fontSize: 10 }} />}
            <Tooltip cursor={{ stroke: CHART.axis }} content={({ active, payload }) => active && payload?.length ? (
              <div className="rounded-lg border border-ink-500 bg-ink-950/95 px-3 py-2 text-xs">
                <b className="font-mono text-zinc-100">{full(payload[0].value as number, 2)} %</b>
                <span className="text-zinc-400"> still wrong at {full((payload[0].payload as { ns: number }).ns, 3)} ns</span>
              </div>) : null} />
            <Line dataKey="pct" type="stepAfter" stroke={color} strokeWidth={2} dot={false} isAnimationActive animationDuration={600} />
          </LineChart>
        </ResponsiveContainer>
      </div>
    </ChartCard>
  )
}
