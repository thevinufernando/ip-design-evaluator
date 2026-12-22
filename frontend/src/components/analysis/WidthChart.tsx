import { CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import type { SummaryRow } from '../../lib/analysis'
import ChartCard from './ChartCard'
import { CHART, compact, full, logScale } from './theme'

export interface Series { key: string; label: string; color: string; dashed?: boolean }

export interface MetricSpec {
  title: string
  unit: string
  value: (r: SummaryRow) => number | null
  /** why a point is not a plain measurement (hollow marker + tooltip note), or null */
  note?: (r: SummaryRow) => string | null
  reference?: { value: number; label: string }
  footnote?: React.ReactNode
}

interface Datum { width: number; [k: string]: number | string | null }

/** One metric vs operand width, one line per design (log y). Hollow markers = derived / estimated values. */
/** The x axis: operand width in bits (default) or, for the matrix block, matrix size N at one element width. */
export interface XAxisSpec { label: string; fmt: (x: number) => string }
const BITS: XAxisSpec = { label: 'operand width (bits)', fmt: (w) => `${w}-bit` }

export default function WidthChart({ rows, series, widths, spec, x = BITS }: { rows: SummaryRow[]; series: Series[]; widths: number[]; spec: MetricSpec; x?: XAxisSpec }) {
  const data: Datum[] = widths.map((w) => {
    const d: Datum = { width: w }
    for (const s of series) {
      const r = rows.find((x) => x.design === s.key && x.width === w)
      const v = r ? spec.value(r) : null
      d[s.key] = v != null && v > 0 ? v : null
      d[`${s.key}__note`] = r && spec.note ? spec.note(r) : null
    }
    return d
  })
  const vals = data.flatMap((d) => series.map((s) => d[s.key] as number | null)).filter((v): v is number => v != null)
  if (spec.reference) vals.push(spec.reference.value)
  const { domain, ticks } = logScale(vals)

  const table = {
    columns: ['design', ...widths.map((w) => x.fmt(w))],
    rows: series.map((s) => [s.label, ...widths.map((w) => {
      const d = data.find((x) => x.width === w)!
      const v = d[s.key] as number | null
      const n = d[`${s.key}__note`]
      return v == null ? null : `${full(v)}${n ? ' *' : ''}`
    })]),
  }

  return (
    <ChartCard title={spec.title} subtitle={spec.unit} table={table} footnote={spec.footnote}>
      <div className="h-64">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={data} margin={{ top: 8, right: 16, bottom: 4, left: 4 }}>
            <CartesianGrid stroke={CHART.grid} vertical={false} />
            <XAxis dataKey="width" type="category" tick={{ fill: CHART.textMuted, fontSize: 11 }} axisLine={{ stroke: CHART.grid }}
              tickLine={false} tickFormatter={(w) => `${w}`} label={{ value: x.label, position: 'insideBottom', offset: -2, fill: CHART.textMuted, fontSize: 10 }} height={34} />
            <YAxis scale="log" domain={domain} ticks={ticks} allowDataOverflow tick={{ fill: CHART.textMuted, fontSize: 11 }}
              axisLine={false} tickLine={false} tickFormatter={compact} width={48} />
            {spec.reference && (
              <ReferenceLine y={spec.reference.value} stroke={CHART.reference} strokeDasharray="6 4" strokeWidth={1.5}
                label={{ value: spec.reference.label, position: 'insideTopRight', fill: CHART.textSecondary, fontSize: 10 }} />
            )}
            <Tooltip content={<WidthTooltip series={series} unit={spec.unit} fmt={x.fmt} />} cursor={{ stroke: CHART.axis, strokeWidth: 1 }} />
            {series.map((s) => (
              <Line key={s.key} dataKey={s.key} name={s.label} stroke={s.color} strokeWidth={2} strokeDasharray={s.dashed ? '5 4' : undefined}
                connectNulls={false} isAnimationActive animationDuration={700} strokeLinecap="round" strokeLinejoin="round"
                dot={(p: { cx?: number; cy?: number; payload?: Datum; index?: number }) => {
                  const v = p.payload?.[s.key]
                  if (v == null || p.cx == null || p.cy == null) return <g key={`${s.key}-${p.index}`} />
                  const hollow = !!p.payload?.[`${s.key}__note`]
                  return <circle key={`${s.key}-${p.index}`} cx={p.cx} cy={p.cy} r={4} fill={hollow ? CHART.surface : s.color} stroke={hollow ? s.color : CHART.surface} strokeWidth={2} />
                }}
                activeDot={{ r: 5, stroke: CHART.surface, strokeWidth: 2 }} />
            ))}
          </LineChart>
        </ResponsiveContainer>
      </div>
    </ChartCard>
  )
}

function WidthTooltip({ active, payload, label, series, unit, fmt }: {
  active?: boolean; payload?: { dataKey: string; value: number; payload: Datum }[]; label?: number; series: Series[]; unit: string; fmt: (x: number) => string
}) {
  if (!active || !payload?.length) return null
  const d = payload[0].payload
  const rows = series.map((s) => ({ s, v: d[s.key] as number | null, note: d[`${s.key}__note`] as string | null }))
    .filter((x) => x.v != null).sort((a, b) => (b.v ?? 0) - (a.v ?? 0))
  return (
    <div className="rounded-lg border border-ink-500 bg-ink-950/95 px-3 py-2 text-xs shadow-xl">
      <div className="mb-1 text-[11px] text-zinc-400">{label != null ? fmt(label) : ''} · {unit}</div>
      {rows.map(({ s, v, note }) => (
        <div key={s.key} className="flex items-center gap-2 py-0.5">
          <span className="h-0.5 w-3 rounded" style={{ background: s.color }} />
          <span className="font-mono font-semibold text-zinc-100">{full(v)}</span>
          <span className="text-zinc-400">{s.label}</span>
          {note && <span className="text-[10px] text-warn-400">({note})</span>}
        </div>
      ))}
    </div>
  )
}
