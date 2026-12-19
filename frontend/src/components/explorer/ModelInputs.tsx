import { analyseOperand } from '../../lib/operand'
import type { ModelIn } from '../../lib/modelInput'

/** Small operand/width/sign inputs for the step-through models (narrow widths keep the bits readable). */
export default function ModelInputs({ v, set, widths, kHint }: { v: ModelIn; set: (v: ModelIn) => void; widths: number[]; kHint?: number }) {
  const inp = 'w-28 rounded-md border border-ink-600 bg-ink-900 px-2 py-1 font-mono text-xs text-zinc-100 outline-none focus:border-lab-600'
  const sel = 'rounded-md border border-ink-600 bg-ink-900 px-1.5 py-1 text-xs text-zinc-200 outline-none focus:border-lab-600'
  const okA = analyseOperand(v.a).ok, okB = analyseOperand(v.b).ok
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-zinc-400">
      <label className="flex items-center gap-1.5">multiplicand A
        <input className={`${inp} ${okA ? '' : 'border-warn-400/70'}`} value={v.a} onChange={(e) => set({ ...v, a: e.target.value })} spellCheck={false} />
      </label>
      <label className="flex items-center gap-1.5">width
        <select className={sel} value={v.wm} onChange={(e) => set({ ...v, wm: Number(e.target.value) })}>{widths.map((w) => <option key={w}>{w}</option>)}</select>
      </label>
      <label className="flex items-center gap-1"><input type="checkbox" className="accent-lab-500" checked={v.ms} onChange={(e) => set({ ...v, ms: e.target.checked })} />signed</label>
      <span className="text-ink-500">|</span>
      <label className="flex items-center gap-1.5">multiplier B
        <input className={`${inp} ${okB ? '' : 'border-warn-400/70'}`} value={v.b} onChange={(e) => set({ ...v, b: e.target.value })} spellCheck={false} />
      </label>
      <label className="flex items-center gap-1.5">width
        <select className={sel} value={v.wq} onChange={(e) => set({ ...v, wq: Number(e.target.value) })}>
          {widths.filter((w) => !kHint || w % kHint === 0).map((w) => <option key={w}>{w}</option>)}
        </select>
      </label>
      <label className="flex items-center gap-1"><input type="checkbox" className="accent-lab-500" checked={v.qs} onChange={(e) => set({ ...v, qs: e.target.checked })} />signed</label>
    </div>
  )
}
