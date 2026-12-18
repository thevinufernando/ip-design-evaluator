/** Chart chrome for the dark surface (series colours come from the designs: validated dark steps). */
export const CHART = {
  surface: '#0b110c',
  grid: '#1a251d',
  axis: '#5f6b62',
  text: '#e4e4e7',
  textSecondary: '#a1a1aa',
  textMuted: '#71717a',
  reference: '#a1a1aa',
  accent: '#39ff88',
} as const

/** Compact axis label: 1,000 / 10K / 1.2M; small values keep decimals. */
export function compact(v: number): string {
  if (v >= 1e6) return `${+(v / 1e6).toFixed(1)}M`
  if (v >= 1e4) return `${+(v / 1e3).toFixed(0)}K`
  if (v >= 100) return Math.round(v).toLocaleString()
  if (v >= 10) return `${+v.toFixed(1)}`
  return `${+v.toPrecision(2)}`
}

export function full(v: number | null | undefined, digits = 2): string {
  if (v == null) return '—'
  if (Number.isInteger(v)) return v.toLocaleString()
  return v.toLocaleString(undefined, { maximumFractionDigits: Math.abs(v) >= 100 ? 0 : digits })
}

/** Log-axis domain and ticks (1-2-5 per decade when the range is short). */
export function logScale(values: number[]): { domain: [number, number]; ticks: number[] } {
  const v = values.filter((x) => x > 0)
  if (!v.length) return { domain: [1, 10], ticks: [1, 10] }
  const lo = Math.pow(10, Math.floor(Math.log10(Math.min(...v))))
  const hi = Math.pow(10, Math.ceil(Math.log10(Math.max(...v))))
  const decades = Math.log10(hi / lo)
  const ticks: number[] = []
  for (let d = lo; d <= hi * 1.0001; d *= 10) {
    for (const m of decades <= 2 ? [1, 2, 5] : [1]) if (d * m <= hi * 1.0001) ticks.push(d * m)
  }
  return { domain: [lo, hi], ticks }
}
