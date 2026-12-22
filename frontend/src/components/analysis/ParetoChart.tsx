import { CartesianGrid, ComposedChart, Line, ResponsiveContainer, Scatter, Tooltip, XAxis, YAxis } from 'recharts'
import type { PerfView, SummaryRow } from '../../lib/analysis'
import ChartCard from './ChartCard'
import { CHART, compact, full, logScale } from './theme'

interface Pt { design: string; label: string; color: string; le: number; lat: number; fmax: number | null; front: boolean; note: string | null; place: number; lx?: number; ly?: number }

/**
 * Area vs latency at one width. The Pareto front (no other design is both smaller and faster) is drawn
 * as a step line; designs on it are filled in their colour, dominated ones hollow grey. Every point is
 * named, so identity never rests on colour alone (scatter forms cap categorical colour at three).
 */
export default function ParetoChart({ rows, width, view, labels, at }: { rows: SummaryRow[]; width: number; view: PerfView; labels: Record<string, string>; at?: string }) {
  const where = at ?? `${width} bits`
  const lat = (r: SummaryRow) => (view === 'board' ? r.board_latency_cycles : r.latency_ns)
  const pts: Pt[] = rows
    .filter((r) => r.width === width && r.kind !== 'sw' && r.fit !== 0 && r.le && lat(r))
    .map((r) => ({
      design: r.design, label: labels[r.design] ?? r.label, color: r.color, le: r.le!, lat: lat(r)!, fmax: r.fmax_mhz, front: false, place: 0,
      note: view === 'board' && r.board_source === 'formula' ? 'derived latency' : null,
    }))
  const sorted = [...pts].sort((a, b) => a.le - b.le || a.lat - b.lat)
  let best = Infinity
  for (const p of sorted) if (p.lat < best) { p.front = true; best = p.lat }
  const front = sorted.filter((p) => p.front)
  const xs = logScale(pts.map((p) => p.le).flatMap((v) => [v / 1.6, v * 1.6]))
  const ys = logScale(pts.map((p) => p.lat).flatMap((v) => [v / 1.6, v * 1.6]))
  // Label placement on the approximate plot (≈ 520 × 260 px): each point takes the first of six positions
  // whose label box overlaps no label already placed and no other point.
  const PW = 520, PH = 260, CH = 6.1, LH = 12
  const px = (v: number) => (Math.log10(v / xs.domain[0]) / Math.log10(xs.domain[1] / xs.domain[0])) * PW
  const py = (v: number) => PH - (Math.log10(v / ys.domain[0]) / Math.log10(ys.domain[1] / ys.domain[0])) * PH
  const boxes: { x0: number; y0: number; x1: number; y1: number }[] = []
  const overlaps = (b: { x0: number; y0: number; x1: number; y1: number }) =>
    b.x0 < -2 || b.x1 > PW + 20 || b.y0 < 0 || b.y1 > PH          // keep labels inside the plot
    || boxes.some((o) => b.x0 < o.x1 && o.x0 < b.x1 && b.y0 < o.y1 && o.y0 < b.y1)
      || pts.some((q) => { const qx = px(q.le), qy = py(q.lat); return qx > b.x0 - 4 && qx < b.x1 + 4 && qy > b.y0 - 4 && qy < b.y1 + 4 })
  // clusters of >= 3 nearly coincident points: one stacked label column beside the group, with leader lines
  const done = new Set<Pt>()
  for (const p of sorted) {
    if (done.has(p)) continue
    const group = sorted.filter((q) => !done.has(q) && Math.hypot(px(q.le) - px(p.le), py(q.lat) - py(p.lat)) < 18)
    if (group.length < 3) continue
    const gx = Math.max(...group.map((q) => px(q.le))) + 26
    const gy = group.reduce((t, q) => t + py(q.lat), 0) / group.length
    const ordered = [...group].sort((a, b) => Number(b.front) - Number(a.front) || a.le - b.le)
    ordered.forEach((q, i) => {
      const ly = gy - ((ordered.length - 1) * LH) / 2 + i * LH
      q.place = 6
      q.lx = gx - px(q.le)
      q.ly = ly - py(q.lat)
      boxes.push({ x0: gx, y0: ly - LH / 2, x1: gx + q.label.length * CH, y1: ly + LH / 2 })
      done.add(q)
    })
  }
  for (const p of [...sorted].filter((q) => !done.has(q)).sort((a, b) => Number(b.front) - Number(a.front))) {   // front points choose first
    const x = px(p.le), y = py(p.lat), w = p.label.length * CH
    const cands = [[9, -14], [9, 4], [-9 - w, -14], [-9 - w, 4], [-w / 2, -22], [-w / 2, 10]]
    const k = cands.findIndex(([dx, dy]) => !overlaps({ x0: x + dx, y0: y + dy, x1: x + dx + w, y1: y + dy + LH }))
    p.place = k < 0 ? 0 : k
    const [dx, dy] = cands[p.place]
    boxes.push({ x0: x + dx, y0: y + dy, x1: x + dx + w, y1: y + dy + LH })
  }
  const unit = view === 'board' ? 'cycles at 50 MHz' : 'ns at each design’s own Fmax'

  return (
    <ChartCard title={`Area vs latency at ${where} (Pareto front)`} subtitle={`LEs × latency in ${unit} · log–log · lower-left is better`}
      table={{
        columns: ['design', 'LEs', `latency (${view === 'board' ? 'cycles' : 'ns'})`, 'Fmax (MHz)', 'on the front'],
        rows: sorted.map((p) => [p.label, full(p.le), `${full(p.lat)}${p.note ? ' *' : ''}`, full(p.fmax), p.front ? 'yes' : 'no']),
      }}
      footnote={<>Front: no other design at {where} is both smaller and faster. {view === 'board' && pts.some((p) => p.note) && 'Hollow-ring points marked * use the latency formula of the design (not run on the board at this width).'}</>}>
      <div className="h-80">
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart margin={{ top: 12, right: 24, bottom: 8, left: 4 }}>
            <CartesianGrid stroke={CHART.grid} />
            <XAxis dataKey="le" type="number" scale="log" domain={xs.domain} ticks={xs.ticks} allowDataOverflow tickFormatter={compact}
              tick={{ fill: CHART.textMuted, fontSize: 11 }} axisLine={{ stroke: CHART.grid }} tickLine={false}
              label={{ value: 'area (LEs)', position: 'insideBottom', offset: -4, fill: CHART.textMuted, fontSize: 10 }} height={36} />
            <YAxis dataKey="lat" type="number" scale="log" domain={ys.domain} ticks={ys.ticks} allowDataOverflow tickFormatter={compact}
              tick={{ fill: CHART.textMuted, fontSize: 11 }} axisLine={false} tickLine={false} width={48} />
            <Line data={front} dataKey="lat" type="stepAfter" stroke={CHART.accent} strokeOpacity={0.45} strokeWidth={2} dot={false} isAnimationActive={false} legendType="none" />
            <Tooltip content={<ParetoTip unit={unit} />} cursor={false} />
            <Scatter data={pts} isAnimationActive animationDuration={600}
              shape={(p: { cx?: number; cy?: number; payload?: Pt }) => {
                const pt = p.payload
                if (!pt || p.cx == null || p.cy == null) return <g />
                const c = pt.front ? pt.color : '#71717a'
                return (
                  <g>
                    <circle cx={p.cx} cy={p.cy} r={12} fill="transparent" />{/* hit area */}
                    <circle cx={p.cx} cy={p.cy} r={5} fill={pt.front && !pt.note ? c : CHART.surface} stroke={pt.front && !pt.note ? CHART.surface : c} strokeWidth={2} />
                    {pt.place === 6 && pt.lx != null && pt.ly != null ? (
                      <>
                        <line x1={p.cx} y1={p.cy} x2={p.cx + pt.lx - 3} y2={p.cy + pt.ly} stroke={CHART.axis} strokeWidth={1} />
                        <text x={p.cx + pt.lx} y={p.cy + pt.ly + 3.5} fill={pt.front ? CHART.text : CHART.textMuted} fontSize={10.5}>{pt.label}</text>
                      </>
                    ) : (() => {
                      // same six positions as the placement above: right-up, right-down, left-up, left-down, above, below
                      const [anchor, dx, dy] = ([['start', 9, -5], ['start', 9, 13], ['end', -9, -5], ['end', -9, 13], ['middle', 0, -13], ['middle', 0, 19]] as const)[pt.place]
                      return <text x={p.cx + dx} y={p.cy + dy} textAnchor={anchor} fill={pt.front ? CHART.text : CHART.textMuted} fontSize={10.5}>{pt.label}</text>
                    })()}
                  </g>
                )
              }} />
          </ComposedChart>
        </ResponsiveContainer>
      </div>
    </ChartCard>
  )
}

function ParetoTip({ active, payload, unit }: { active?: boolean; payload?: { payload: Pt }[]; unit: string }) {
  if (!active || !payload?.length) return null
  const p = payload[0].payload
  if (!p?.design) return null
  return (
    <div className="rounded-lg border border-ink-500 bg-ink-950/95 px-3 py-2 text-xs shadow-xl">
      <div className="flex items-center gap-2 text-zinc-200"><span className="size-2 rounded-full" style={{ background: p.color }} />{p.label}</div>
      <div className="mt-1 font-mono"><b className="text-zinc-100">{full(p.le)}</b> <span className="text-zinc-500">LEs</span></div>
      <div className="font-mono"><b className="text-zinc-100">{full(p.lat)}</b> <span className="text-zinc-500">{unit}</span></div>
      <div className="text-[10px] text-zinc-500">{p.front ? 'on the Pareto front' : 'dominated at this width'}{p.note ? ` · ${p.note}` : ''}</div>
    </div>
  )
}
