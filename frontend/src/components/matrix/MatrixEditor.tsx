import { Dice5, Eraser, Grid3x3, Square } from 'lucide-react'
import { cellError, emptyGrid, identity, randomGrid, resize, SIZES, ELEMENT_WIDTHS, type Grid, type MatInput } from '../../lib/matrix'

export interface CellIssue { matrix: string; row: number; col: number; message: string }

/** One matrix as a grid of inputs; cells with a client or server error are outlined and titled. */
function GridInput({ name, g, onChange, issues }: { name: 'A' | 'B'; g: Grid; onChange: (g: Grid) => void; issues: CellIssue[] }) {
  const n = g.length
  const w = n <= 3 ? 'w-20' : n <= 5 ? 'w-16' : 'w-14'
  return (
    <div>
      <div className="mb-1 text-xs text-zinc-400">Matrix {name}</div>
      <div className="inline-grid gap-1" style={{ gridTemplateColumns: `repeat(${n}, minmax(0, auto))` }} role="grid" aria-label={`matrix ${name}`}>
        {g.map((row, i) => row.map((v, j) => {
          const err = cellError(v) ?? issues.find((c) => c.matrix === name && c.row === i && c.col === j)?.message ?? null
          return (
            <input key={`${i}-${j}`} value={v} aria-label={`${name}[${i + 1},${j + 1}]`} title={err ?? `${name}[${i + 1},${j + 1}]`} spellCheck={false}
              onChange={(e) => onChange(g.map((r, x) => r.map((c, y) => (x === i && y === j ? e.target.value : c))))}
              className={`${w} rounded-md border bg-ink-900 px-1.5 py-1 text-right font-mono text-xs text-zinc-100 outline-none transition focus:ring-2 ${err ? 'border-warn-400/80 focus:ring-warn-400/20' : 'border-ink-600 focus:border-lab-600 focus:ring-lab-500/20'}`} />
          )
        }))}
      </div>
    </div>
  )
}

/** N, element width, signedness and the two input matrices, with quick fills. */
export default function MatrixEditor({ v, set, issues = [] }: { v: MatInput; set: (v: MatInput) => void; issues?: CellIssue[] }) {
  const sel = 'rounded-md border border-ink-600 bg-ink-900 px-2 py-1 text-xs text-zinc-200 outline-none focus:border-lab-600'
  const btn = 'flex items-center gap-1 rounded-md border border-ink-600 px-2 py-1 text-[11px] text-zinc-400 transition hover:border-lab-600 hover:text-lab-300'
  const fillW = v.width ?? 8
  const fillSigned = v.signed ?? false
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-zinc-400">
        <div className="flex items-center gap-1.5">Size
          <div className="flex overflow-hidden rounded-md border border-ink-600" role="radiogroup" aria-label="matrix size">
            {SIZES.map((n) => (
              <button key={n} role="radio" aria-checked={v.n === n} onClick={() => set({ ...v, n, a: resize(v.a, n), b: resize(v.b, n) })}
                className={`px-2.5 py-1 ${v.n === n ? 'bg-lab-500 text-ink-950' : 'text-zinc-300 hover:text-zinc-100'}`}>{n}×{n}</button>
            ))}
          </div>
        </div>
        <label className="flex items-center gap-1.5">Element width
          <select className={sel} value={v.width ?? ''} onChange={(e) => set({ ...v, width: e.target.value ? Number(e.target.value) : null })}>
            <option value="">auto</option>
            {ELEMENT_WIDTHS.map((w) => <option key={w} value={w}>{w}-bit</option>)}
          </select>
        </label>
        <label className="flex items-center gap-1.5">Elements
          <select className={sel} value={v.signed == null ? '' : v.signed ? 's' : 'u'}
            onChange={(e) => set({ ...v, signed: e.target.value === '' ? null : e.target.value === 's' })}>
            <option value="">auto (signed if any is negative)</option>
            <option value="u">unsigned</option>
            <option value="s">signed</option>
          </select>
        </label>
        <span className="ml-auto flex flex-wrap gap-1.5">
          <button className={btn} onClick={() => set({ ...v, a: randomGrid(v.n, fillW, fillSigned), b: randomGrid(v.n, fillW, fillSigned) })}>
            <Dice5 className="size-3.5" /> random {fillW}-bit{fillSigned ? ' signed' : ''}</button>
          <button className={btn} onClick={() => set({ ...v, b: identity(v.n) })}><Square className="size-3.5" /> B = I</button>
          <button className={btn} onClick={() => set({ ...v, a: emptyGrid(v.n, '1'), b: emptyGrid(v.n, '1') })}><Grid3x3 className="size-3.5" /> all ones</button>
          <button className={btn} onClick={() => set({ ...v, a: emptyGrid(v.n), b: emptyGrid(v.n) })}><Eraser className="size-3.5" /> clear</button>
        </span>
      </div>
      <div className="flex flex-wrap items-center gap-4 overflow-x-auto">
        <GridInput name="A" g={v.a} onChange={(a) => set({ ...v, a })} issues={issues} />
        <span className="pt-5 text-xl text-zinc-500">×</span>
        <GridInput name="B" g={v.b} onChange={(b) => set({ ...v, b })} issues={issues} />
      </div>
      <CellNotes v={v} />
    </div>
  )
}

/** Client-side cell problems in words (outlined cells alone do not say what is wrong). */
function CellNotes({ v }: { v: MatInput }) {
  const bad = (['A', 'B'] as const).flatMap((name) => (name === 'A' ? v.a : v.b).flatMap((row, i) => row.flatMap((c, j) => {
    const e = cellError(c)
    return e ? [`${name}[${i + 1},${j + 1}]: ${e}`] : []
  })))
  if (!bad.length) return null
  return (
    <p className="text-xs text-warn-400" role="alert">
      {bad.slice(0, 4).join(' · ')}{bad.length > 4 ? ` · and ${bad.length - 4} more` : ''}: every element must be a whole number
    </p>
  )
}
