import { ArrowDown, ArrowUp, Minus } from 'lucide-react'
import { useState } from 'react'
import type { OptionGroup } from '../../lib/analysis'
import ChartCard from './ChartCard'
import { full } from './theme'

/** Change from option A to option B: fewer LEs and more MHz are improvements (icon + sign, never colour alone). */
function Delta({ v, betterWhenLower }: { v: number | null; betterWhenLower: boolean }) {
  if (v == null) return <span className="text-zinc-600">—</span>
  if (Math.abs(v) < 0.05) return <span className="flex items-center justify-end gap-0.5 text-zinc-500"><Minus className="size-3" />0 %</span>
  const better = betterWhenLower ? v < 0 : v > 0
  const Icon = v > 0 ? ArrowUp : ArrowDown
  return (
    <span className={`flex items-center justify-end gap-0.5 whitespace-nowrap ${better ? 'text-lab-400' : 'text-warn-400'}`} title={better ? 'better' : 'worse'}>
      <Icon className="size-3" />{v > 0 ? '+' : ''}{full(v, 1)} %
    </span>
  )
}

/** Effect of one design option at a time, from the Quartus sweeps (pairs that differ in that option only). */
export default function OptionsPanel({ groups, colors, matrix = false }: { groups: OptionGroup[]; colors: Record<string, string>; matrix?: boolean }) {
  // matrix sweeps: wa = element width W, wb = matrix size N
  const cfg = (p: { wa: number; wb: number }) => (matrix ? `${p.wb}×${p.wb}×${p.wa}` : `${p.wa}×${p.wb}`)
  const [key, setKey] = useState(groups[0]?.key)
  const g = groups.find((x) => x.key === key) ?? groups[0]
  if (!g) return null
  return (
    <ChartCard title="Design options" subtitle={`${g.title}: change from “${g.a_label}” to “${g.b_label}”, post-fit LEs and slow-corner Fmax (Quartus sweeps)`}
      table={{ columns: ['design', 'operands', `${g.a_label} LEs`, `${g.b_label} LEs`, 'LEs Δ %', `${g.a_label} MHz`, `${g.b_label} MHz`, 'Fmax Δ %'],
        rows: g.pairs.map((p) => [p.label, `${cfg(p)}${p.signed ? ' signed' : ''}`, full(p.a.le), full(p.b.le), full(p.le_change_pct, 1), full(p.a.fmax_mhz), full(p.b.fmax_mhz), full(p.fmax_change_pct, 1)]) }}
      footnote="Each row compares two compiled configurations that differ only in this option; ▲/▼ mark the direction, the colour says whether it is better (fewer LEs, higher Fmax).">
      <div className="mb-3 flex flex-wrap gap-1 text-[11px]">
        {groups.map((x) => (
          <button key={x.key} onClick={() => setKey(x.key)} aria-pressed={x.key === g.key}
            className={`rounded-md border px-2 py-0.5 ${x.key === g.key ? 'border-lab-700 text-lab-300' : 'border-ink-600 text-zinc-500 hover:text-zinc-300'}`}>
            {x.title.split(':')[0].split('(')[0].trim()}
          </button>
        ))}
      </div>
      <div className="max-h-80 overflow-auto">
        <table className="w-full text-left text-xs">
          <thead className="sticky top-0 bg-ink-900 text-[10px] uppercase tracking-wider text-zinc-500">
            <tr>
              <th className="py-1.5 font-medium">design</th><th className="font-medium">operands</th>
              <th className="text-right font-medium">LEs {g.a_label} → {g.b_label}</th><th className="w-20 text-right font-medium">Δ</th>
              <th className="text-right font-medium">Fmax MHz</th><th className="w-20 text-right font-medium">Δ</th>
            </tr>
          </thead>
          <tbody className="font-mono tabular-nums">
            {g.pairs.map((p, i) => (
              <tr key={i} className="border-t border-ink-700/70">
                <td className="py-1.5 font-sans text-zinc-300"><span className="mr-1.5 inline-block size-2 rounded-full" style={{ background: colors[p.design] }} />{p.label}</td>
                <td className="whitespace-nowrap text-zinc-400">{cfg(p)}{p.signed ? ' s' : ''}</td>
                <td className="whitespace-nowrap text-right text-zinc-200">{full(p.a.le)} → {full(p.b.le)}{!p.b.fit && <span className="text-warn-400" title="does not fit: synthesis estimate"> *</span>}</td>
                <td><Delta v={p.le_change_pct} betterWhenLower /></td>
                <td className="whitespace-nowrap pl-3 text-right text-zinc-200">{full(p.a.fmax_mhz)} → {full(p.b.fmax_mhz)}</td>
                <td><Delta v={p.fmax_change_pct} betterWhenLower={false} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </ChartCard>
  )
}
