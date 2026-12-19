import { motion } from 'motion/react'
import { useState } from 'react'
import { useStored } from '../../lib/useStored'
import Controls from './Controls'

interface Stage { heights: number[]; fa: number[]; ha: number[] }
interface Schedule { wm: number; wq: number; tree: 'wallace' | 'dadda'; stages: Stage[]; stats: { stages: number; fa: number; ha: number; max_h: number; cpa_bits: number }; source: string }

const FA = '#d28e05'    // full adder group
const HA = '#338ced'    // half adder group

function Dots({ s, stage, last, size }: { s: Schedule; stage: Stage; last: boolean; size: number }) {
  const pw = stage.heights.length
  const maxH = Math.max(...s.stages[0].heights)
  const gap = 2
  const cell = size + gap
  const W = pw * cell
  const H = maxH * cell
  return (
    <svg viewBox={`0 0 ${W} ${H + 14}`} className="w-full" style={{ maxHeight: 340 }} role="img"
      aria-label={`${s.tree} stage: column heights ${stage.heights.slice().reverse().join(' ')}`}>
      {stage.heights.map((h, c) => {
        const x = (pw - 1 - c) * cell          // MSB on the left
        const nFa = last ? 0 : stage.fa[c], nHa = last ? 0 : stage.ha[c]
        return (
          <g key={c}>
            {Array.from({ length: h }, (_, i) => {
              const y = H - (i + 1) * cell
              const inFa = i < nFa * 3
              const inHa = !inFa && i < nFa * 3 + nHa * 2
              return (
                <motion.circle key={`${c}-${i}`} cx={x + size / 2} cy={y + size / 2} r={size / 2 - 0.5}
                  initial={{ opacity: 0, scale: 0.4 }} animate={{ opacity: 1, scale: 1 }} transition={{ duration: 0.25, delay: (c % 8) * 0.01 }}
                  fill={inFa ? FA : inHa ? HA : '#a1a1aa'} fillOpacity={inFa || inHa ? 0.9 : 0.55} />
              )
            })}
            {!last && Array.from({ length: nFa }, (_, g) => (
              <rect key={`f${g}`} x={x - 1} y={H - (g * 3 + 3) * cell - 1} width={size + 2} height={3 * cell} rx={3} fill="none" stroke={FA} strokeWidth={1} />
            ))}
            {!last && Array.from({ length: nHa }, (_, g) => (
              <rect key={`h${g}`} x={x - 1} y={H - (nFa * 3 + g * 2 + 2) * cell - 1} width={size + 2} height={2 * cell} rx={3} fill="none" stroke={HA} strokeWidth={1} />
            ))}
            {(c % 8 === 0) && <text x={x + size / 2} y={H + 11} textAnchor="middle" fill="#71717a" fontSize={9}>{c}</text>}
          </g>
        )
      })}
    </svg>
  )
}

function TreeOne({ tree, w, signed, pos, size }: { tree: 'wallace' | 'dadda'; w: number; signed: boolean; pos: number; size: number }) {
  const { res } = useStored<Schedule>(`/api/tree-schedule?w=${w}&tree=${tree}&signed=${signed}`)
  const s = res?.data
  if (!s) return <div className="h-48 animate-pulse rounded-lg bg-ink-800/40" />
  const p = Math.min(pos, s.stages.length - 1)
  const stage = s.stages[p]
  const last = p === s.stages.length - 1
  const fa = stage.fa.reduce((a, b) => a + b, 0), ha = stage.ha.reduce((a, b) => a + b, 0)
  return (
    <div className="rounded-lg border border-ink-600 bg-ink-950/50 p-3">
      <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2 text-xs">
        <span className="font-medium text-zinc-200">{tree === 'wallace' ? 'Wallace (greedy)' : 'Dadda (lazy)'}</span>
        <span className="font-mono text-zinc-400">
          {last ? `after ${s.stats.stages} stages: ≤ 2 dots per column → ${s.stats.cpa_bits}-bit final adder`
            : `stage ${p + 1}/${s.stats.stages}: ${fa} FA, ${ha} HA · tallest column ${Math.max(...stage.heights)}`}
        </span>
      </div>
      <Dots s={s} stage={stage} last={last} size={size} />
      <div className="mt-1 text-[10.5px] text-zinc-500">
        total {s.stats.fa.toLocaleString()} full adders, {s.stats.ha.toLocaleString()} half adders, {s.stats.stages} stages · column index under the dots (0 = LSB)
      </div>
    </div>
  )
}

/** Wallace / Dadda reduction, stage by stage, from the design project's tree_schedule.py model. */
export default function TreeDiagram({ focus }: { focus: 'wallace' | 'dadda' }) {
  const [w, setW] = useState(8)
  const [signed, setSigned] = useState(false)
  const [both, setBoth] = useState(true)
  const [pos, setPos] = useState(0)
  const [playing, setPlaying] = useState(false)
  const { res } = useStored<Schedule>(`/api/tree-schedule?w=${w}&tree=${focus}&signed=${signed}`)
  const max = res ? res.data.stages.length - 1 : 0
  const size = w <= 8 ? 14 : w <= 16 ? 9 : 5
  const sel = 'rounded-md border border-ink-600 bg-ink-900 px-1.5 py-1 text-xs text-zinc-200 outline-none'
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-zinc-400">
        <label className="flex items-center gap-1.5">operands
          <select className={sel} value={w} onChange={(e) => { setW(Number(e.target.value)); setPos(0); setPlaying(false) }}>
            {[4, 8, 16, 32].map((x) => <option key={x} value={x}>{x}×{x}</option>)}
          </select>
        </label>
        <label className="flex items-center gap-1"><input type="checkbox" className="accent-lab-500" checked={signed} onChange={(e) => { setSigned(e.target.checked); setPos(0) }} />signed (Baugh-Wooley constant)</label>
        <label className="flex items-center gap-1"><input type="checkbox" className="accent-lab-500" checked={both} onChange={(e) => setBoth(e.target.checked)} />compare Wallace and Dadda</label>
        <span className="flex items-center gap-3 text-[10.5px]">
          <span><span className="mr-1 inline-block size-2 rounded-full" style={{ background: FA }} />full adder: 3 dots → sum here + carry left</span>
          <span><span className="mr-1 inline-block size-2 rounded-full" style={{ background: HA }} />half adder: 2 dots → sum + carry</span>
        </span>
      </div>
      <Controls pos={Math.min(pos, max)} max={max} playing={playing} setPos={setPos} setPlaying={setPlaying}
        label={pos === 0 ? 'partial products: dot m_i·q_j in column i + j' : pos >= max ? 'two rows left for the final adder' : `after stage ${pos}`} />
      <div className={`grid gap-3 ${both ? 'xl:grid-cols-2' : ''}`}>
        {(both ? (['wallace', 'dadda'] as const) : [focus]).map((t) => <TreeOne key={t} tree={t} w={w} signed={signed} pos={pos} size={size} />)}
      </div>
      {res && <p className="text-[10.5px] text-zinc-600">Schedule computed by the design project’s {res.data.source} (the same tables the RTL computes at elaboration).</p>}
    </div>
  )
}
