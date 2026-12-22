import { motion } from 'motion/react'
import { CheckCircle2, Dice5 } from 'lucide-react'
import { useMemo, useState } from 'react'
import { fusedRun, fusedTreeRows, matMul, systolicRun, type M } from '../../lib/matModels'
import Controls from './Controls'

const rand = (n: number, signed: boolean): M =>
  Array.from({ length: n }, () => Array.from({ length: n }, () => BigInt(Math.floor(Math.random() * 10) - (signed ? 5 : 0))))

function Inputs({ n, setN, signed, setSigned, onRandom }: { n: number; setN: (n: number) => void; signed: boolean; setSigned: (s: boolean) => void; onRandom: () => void }) {
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-zinc-400">
      <div className="flex items-center gap-1.5">N
        <div className="flex overflow-hidden rounded-md border border-ink-600">
          {[3, 4, 5].map((x) => (
            <button key={x} onClick={() => setN(x)} className={`px-2.5 py-1 ${n === x ? 'bg-lab-500 text-ink-950' : 'text-zinc-300 hover:text-zinc-100'}`}>{x}×{x}</button>
          ))}
        </div>
      </div>
      <label className="flex items-center gap-1"><input type="checkbox" className="accent-lab-500" checked={signed} onChange={(e) => setSigned(e.target.checked)} />signed elements</label>
      <button onClick={onRandom} className="flex items-center gap-1 rounded-md border border-ink-600 px-2 py-1 text-[11px] text-zinc-400 hover:border-lab-600 hover:text-lab-300">
        <Dice5 className="size-3.5" /> new matrices</button>
      <span className="text-zinc-600">small values keep the step view readable; the hardware runs 3×3, 5×5, 7×7 with 8/16-bit elements</span>
    </div>
  )
}

function Small({ m, label, hi }: { m: M; label: string; hi?: (i: number, j: number) => boolean }) {
  return (
    <div>
      <div className="mb-1 text-[11px] text-zinc-500">{label}</div>
      <div className="inline-grid gap-px rounded border border-ink-600 bg-ink-600" style={{ gridTemplateColumns: `repeat(${m.length}, minmax(0, auto))` }}>
        {m.map((r, i) => r.map((v, j) => (
          <span key={`${i}-${j}`} className={`min-w-7 px-1.5 py-0.5 text-right font-mono text-[11px] ${hi?.(i, j) ? 'bg-warn-400/20 text-warn-400' : 'bg-ink-900 text-zinc-300'}`}>{v.toString()}</span>
        )))}
      </div>
    </div>
  )
}

function Systolic({ a, b }: { a: M; b: M }) {
  const frames = useMemo(() => systolicRun(a, b), [a, b])
  const [pos, setPos] = useState(0)
  const [playing, setPlaying] = useState(false)
  const n = a.length
  const max = frames.length - 1
  const p = Math.min(pos, max)
  const f = frames[p]
  const t = f.t
  const exp = useMemo(() => matMul(a, b), [a, b])
  const done = p === max
  // operands at the array's edges this wavefront: A[i][k] enters row i at t = i + k, B[k][j] enters column j at t = j + k
  const edgeA = (i: number) => { const k = t - i; return k >= 0 && k < n ? a[i][k] : null }
  const edgeB = (j: number) => { const k = t - j; return k >= 0 && k < n ? b[k][j] : null }
  return (
    <div className="space-y-3">
      <Controls pos={p} max={max} playing={playing} setPos={setPos} setPlaying={setPlaying}
        label={<>{p === 0 ? 'before the first wavefront' : `wavefront ${t} of ${3 * n - 3}`} · {f.macs} PE{f.macs === 1 ? '' : 's'} busy · all {n * n} PEs work in parallel</>} />
      <div className="flex flex-wrap items-start gap-6">
        <div className="inline-grid gap-1" style={{ gridTemplateColumns: `auto repeat(${n}, minmax(0, auto))` }}>
          <span />
          {Array.from({ length: n }, (_, j) => (
            <span key={j} className="text-center font-mono text-[10px] text-[#7fb3f5]">{edgeB(j) != null ? `↓ ${edgeB(j)}` : ' '}</span>
          ))}
          {f.pe.map((row, i) => [
            <span key={`a${i}`} className="self-center pr-1 text-right font-mono text-[10px] text-[#f0a070]">{edgeA(i) != null ? `${edgeA(i)} →` : ' '}</span>,
            ...row.map((pe, j) => (
              <motion.div key={`${i}-${j}`} animate={{ backgroundColor: pe.k != null ? 'rgba(57,255,136,0.12)' : 'rgba(15,22,17,1)' }}
                className="w-20 rounded-md border border-ink-600 px-1.5 py-1 text-[10px]">
                <div className="flex justify-between text-zinc-500"><span>PE({i},{j})</span>{pe.k != null && <span className="text-warn-400">k={pe.k}</span>}</div>
                <div className="font-mono text-zinc-400">{pe.k != null ? `${pe.a}·${pe.b}` : '—'}</div>
                <div className={`font-mono ${done && pe.acc === exp[i][j] ? 'text-lab-300' : 'text-zinc-100'}`}>Σ {pe.acc.toString()}</div>
              </motion.div>
            )),
          ])}
        </div>
        <div className="max-w-sm space-y-2 text-[11px] leading-relaxed text-zinc-400">
          <p>Row i of A enters from the left <b className="text-zinc-200">i cycles late</b>, column j of B from the top <b className="text-zinc-200">j cycles late</b>
            (the skew), so A[i][k] and B[k][j] meet in PE(i, j) at wavefront i + j + k. Each PE owns one C[i][j]: one multiply-accumulate per cycle.</p>
          <p>Every operand is reused by N PEs as it travels; a new matrix pair can start every N cycles. In the RTL the input and output registers,
            the multiplier pipeline and the row select add cycles to the {3 * n - 2} wavefronts: the reports give L = 3N + 2.</p>
        </div>
      </div>
      {done && (
        <div className="flex items-center gap-2 rounded-lg bg-lab-500/10 px-3 py-2 text-sm text-lab-300">
          <CheckCircle2 className="size-4" /> All {n ** 3} multiply-accumulates done: every PE holds its element of C = A × B (checked against the triple loop)
        </div>
      )}
    </div>
  )
}

function Fused({ a, b }: { a: M; b: M }) {
  const frames = useMemo(() => fusedRun(a, b), [a, b])
  const [pos, setPos] = useState(0)
  const [playing, setPlaying] = useState(false)
  const n = a.length
  const max = frames.length
  const p = Math.min(pos, max)
  const f = p > 0 ? frames[p - 1] : null
  const c: M = a.map((r, i) => r.map((_, j) => (i * n + j < p ? frames[i * n + j].sum : 0n)))
  return (
    <div className="space-y-3">
      <Controls pos={p} max={max} playing={playing} setPos={setPos} setPlaying={setPlaying}
        label={<>{p === 0 ? 'operands loaded' : `element ${p} of ${n * n}: C[${f!.i}][${f!.j}]`} · one element of C per clock · a new matrix every N² = {n * n} cycles</>} />
      <div className="flex flex-wrap items-start gap-4">
        <Small m={a} label="A (row i rotates in)" hi={(i) => !!f && i === f.i} />
        <Small m={b} label="B (column j rotates in)" hi={(_, j) => !!f && j === f.j} />
        <Small m={c} label="C (filled element by element)" hi={(i, j) => !!f && i === f.i && j === f.j} />
      </div>
      {f && (
        <motion.div key={p} initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} className="rounded-md bg-ink-950/60 px-3 py-2 font-mono text-[11px]">
          <div className="text-zinc-400">C[{f.i}][{f.j}] = {f.products.map((_, k) => `A[${f.i}][${k}]·B[${k}][${f.j}]`).join(' + ')}</div>
          <div className="mt-1 text-zinc-300">= {f.products.map((x) => x.toString()).join(' + ')} = <b className="text-lab-300">{f.sum.toString()}</b></div>
          <div className="mt-1 font-sans text-zinc-500">
            In hardware the {n} products are never formed separately: their {fusedTreeRows(n, 8)} partial-product rows (8-bit elements) go into one
            Dadda tree with a single final adder, pipelined every P tree stages, so a new element enters every cycle.
          </div>
        </motion.div>
      )}
      {p === max && (
        <div className="flex items-center gap-2 rounded-lg bg-lab-500/10 px-3 py-2 text-sm text-lab-300">
          <CheckCircle2 className="size-4" /> C complete: {n * n} elements, {n ** 3} multiplications in {n * n} cycles (checked against the triple loop)
        </div>
      )}
    </div>
  )
}

/** Design Explorer model of a matrix multiplier: 'systolic' (design A) or 'fused' (design B). */
export default function MatrixStepper({ kind }: { kind: 'systolic' | 'fused' }) {
  const [n, setN] = useState(3)
  const [signed, setSigned] = useState(false)
  const [ab, setAb] = useState<{ a: M; b: M }>(() => ({ a: rand(3, false), b: rand(3, false) }))
  const regen = (nn = n, s = signed) => setAb({ a: rand(nn, s), b: rand(nn, s) })
  return (
    <div className="space-y-4">
      <Inputs n={n} setN={(x) => { setN(x); regen(x) }} signed={signed} setSigned={(s) => { setSigned(s); regen(n, s) }} onRandom={() => regen()} />
      {kind === 'systolic'
        ? <><div className="flex flex-wrap gap-4"><Small m={ab.a} label="A" /><Small m={ab.b} label="B" /></div><Systolic key={JSON.stringify(ab.a.map(String))} a={ab.a} b={ab.b} /></>
        : <Fused key={JSON.stringify(ab.a.map(String)) + JSON.stringify(ab.b.map(String))} a={ab.a} b={ab.b} />}
    </div>
  )
}
