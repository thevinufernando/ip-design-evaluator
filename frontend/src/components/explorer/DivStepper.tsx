import { AnimatePresence, motion } from 'motion/react'
import { CheckCircle2, Info, XCircle } from 'lucide-react'
import { useMemo, useState } from 'react'
import { runArray, runMdiv, runNonRestoring, runRestoring, type DivRun, type DivStep, type MdivRun } from '../../lib/divModels'
import { analyseOperand } from '../../lib/operand'
import BitRow from './BitRow'
import Controls from './Controls'

export type DivVariant = 'restoring' | 'nonrestoring' | 'radix' | 'comb' | 'pipe' | 'mdiv'

interface DivIn { a: string; b: string; wn: number; wd: number; signed: boolean }

const hex = (v: bigint, w: number) => '0x' + BigInt.asUintN(w, v).toString(16).toUpperCase().padStart(Math.ceil(w / 4), '0')

function parse(v: DivIn): { n: bigint; d: bigint } | { error: string } {
  const a = analyseOperand(v.a), b = analyseOperand(v.b)
  if (!a.ok || a.value == null) return { error: `Dividend: ${a.error ?? 'enter a whole number'}` }
  if (!b.ok || b.value == null) return { error: `Divisor: ${b.error ?? 'enter a whole number'}` }
  const fit = (x: bigint, w: number) => (v.signed ? x >= -(1n << BigInt(w - 1)) && x < 1n << BigInt(w - 1) : x >= 0n && x < 1n << BigInt(w))
  if (!fit(a.value, v.wn)) return { error: `Dividend ${a.value} does not fit ${v.wn} bits ${v.signed ? 'signed' : 'unsigned'}` }
  if (!fit(b.value, v.wd)) return { error: `Divisor ${b.value} does not fit ${v.wd} bits ${v.signed ? 'signed' : 'unsigned'}` }
  return { n: BigInt.asUintN(v.wn, a.value), d: BigInt.asUintN(v.wd, b.value) }
}

function Inputs({ v, set }: { v: DivIn; set: (v: DivIn) => void }) {
  const inp = 'w-28 rounded-md border border-ink-600 bg-ink-900 px-2 py-1 font-mono text-xs text-zinc-100 outline-none focus:border-lab-600'
  const sel = 'rounded-md border border-ink-600 bg-ink-900 px-1.5 py-1 text-xs text-zinc-200 outline-none focus:border-lab-600'
  const widths = [4, 8, 12, 16]
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-zinc-400">
      <label className="flex items-center gap-1.5">dividend N
        <input className={`${inp} ${analyseOperand(v.a).ok ? '' : 'border-warn-400/70'}`} value={v.a} onChange={(e) => set({ ...v, a: e.target.value })} spellCheck={false} />
      </label>
      <label className="flex items-center gap-1.5">WN
        <select className={sel} value={v.wn} onChange={(e) => set({ ...v, wn: Number(e.target.value) })}>{widths.map((w) => <option key={w}>{w}</option>)}</select>
      </label>
      <span className="text-ink-500">|</span>
      <label className="flex items-center gap-1.5">divisor D
        <input className={`${inp} ${analyseOperand(v.b).ok ? '' : 'border-warn-400/70'}`} value={v.b} onChange={(e) => set({ ...v, b: e.target.value })} spellCheck={false} />
      </label>
      <label className="flex items-center gap-1.5">WD
        <select className={sel} value={v.wd} onChange={(e) => set({ ...v, wd: Number(e.target.value) })}>{widths.map((w) => <option key={w}>{w}</option>)}</select>
      </label>
      <label className="flex items-center gap-1" title="One SIGNED parameter for both operands (sign-magnitude around the unsigned core)">
        <input type="checkbox" className="accent-lab-500" checked={v.signed} onChange={(e) => set({ ...v, signed: e.target.checked })} />signed</label>
    </div>
  )
}

function StepLine({ s, j, wd, nonRestoring }: { s: DivStep; j: number; wd: number; nonRestoring: boolean }) {
  return (
    <motion.div initial={{ opacity: 0, x: -6 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: j * 0.12 }}
      className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-md bg-ink-950/60 px-2.5 py-1.5 font-mono text-[11px]">
      <span className="text-zinc-500">x = 2·R + n[{s.row}] = <b className="text-zinc-200">{s.x.toString()}</b></span>
      <span className={s.op === 'add' ? 'text-mint-400' : 'text-lab-300'}>
        {nonRestoring ? (s.op === 'sub' ? 'R ≥ 0 → x − D' : 'R < 0 → x + D') : 'trial x − D'} = {s.res.toString()}
      </span>
      {nonRestoring
        ? <span className="text-zinc-400">q bit = <b className={s.qbit ? 'text-warn-400' : 'text-zinc-400'}>{s.qbit}</b> (new R {s.res >= 0n ? '≥' : '<'} 0)</span>
        : <span className="text-zinc-400">{s.restored ? 'negative: restore, R = x' : 'fits: R = x − D'} · q bit = <b className={s.qbit ? 'text-warn-400' : 'text-zinc-400'}>{s.qbit}</b></span>}
      <span className="text-zinc-600">R = {s.rem.toString()}{s.width ? ` · ${s.width}-bit subtractor` : ''}</span>
      {wd < 0 && <span />}
    </motion.div>
  )
}

function ResultLine({ run }: { run: { q: bigint; r: bigint; expected: { q: bigint; r: bigint }; special: string | null; wn: number; wd: number } }) {
  const ok = run.q === run.expected.q && run.r === run.expected.r
  return (
    <div className="space-y-1.5">
      <motion.div initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }}
        className={`flex flex-wrap items-center gap-2 rounded-lg px-3 py-2 text-sm ${ok ? 'bg-lab-500/10 text-lab-300' : 'bg-err-400/10 text-err-400'}`}>
        {ok ? <CheckCircle2 className="size-4" /> : <XCircle className="size-4" />}
        q = <b className="font-mono">{run.q.toString()}</b> <span className="font-mono text-xs text-zinc-500">{hex(run.q, run.wn)}</span>,
        r = <b className="font-mono">{run.r.toString()}</b> <span className="font-mono text-xs text-zinc-500">{hex(run.r, run.wd)}</span>
        <span className="text-zinc-400">({ok ? 'equals' : 'differs from'} the RISC-V result {run.expected.q.toString()} r {run.expected.r.toString()})</span>
      </motion.div>
      {run.special && <div className="flex items-center gap-1.5 text-xs text-warn-400"><Info className="size-3.5" />{run.special}</div>}
    </div>
  )
}

function SignNote({ run }: { run: DivRun | MdivRun }) {
  if (!run.signed) return null
  const r = run as DivRun
  if (r.nMag === undefined) return null
  return (
    <p className="text-[11px] text-zinc-500">Signed: the core divides the magnitudes |N| = {r.nMag.toString()} and |D| = {r.dMag.toString()};
      the quotient is negated {r.nNeg !== r.dNeg ? '(signs differ)' : '(not needed: same signs)'} and the remainder takes the dividend's sign.</p>
  )
}

/** Sequential (restoring / non-restoring / radix): the R and Q registers cycle by cycle. */
function Sequential({ run, nonRestoring }: { run: DivRun; nonRestoring: boolean }) {
  const [pos, setPos] = useState(0)
  const [playing, setPlaying] = useState(false)
  const max = run.cycles.length - 1
  const p = Math.min(pos, max)
  const c = run.cycles[p]
  const qW = Math.ceil(run.wn / run.k) * run.k
  return (
    <>
      <Controls pos={p} max={max} playing={playing} setPos={setPos} setPlaying={setPlaying}
        label={<>cycle {p} of {max} · {p === 0 ? 'accepting edge: Q = dividend, R = 0' : c.label} · latency {run.latency} cycles</>} />
      <div className="space-y-2">
        <BitRow label="divisor D" value={run.dMag} width={run.wd} tone={() => 'plain'} sub="fixed" />
        <BitRow label={`R${nonRestoring ? ' (two’s compl.)' : ''}`} value={BigInt.asUintN(run.remW, c.rem)} width={run.remW}
          tone={(i) => (nonRestoring && i === run.remW - 1 ? (c.rem < 0n ? 'focus' : 'dim') : 'prod')}
          sub={<>= {c.rem.toString()}{nonRestoring && c.rem < 0n ? ' (negative: next step adds D)' : ''}</>} />
        <BitRow label="Q (≪ per cycle)" value={c.q} width={qW}
          tone={(i) => (i < c.retired ? 'sum' : p < max && i >= qW - run.k && !c.fix ? 'focus' : 'mult')} />
        <div className="flex gap-4 pl-[7.75rem] text-[10px] text-zinc-500">
          <span><span className="mr-1 inline-block size-2 rounded-sm bg-[#338ced]/60" />dividend bits still to bring down</span>
          <span><span className="mr-1 inline-block size-2 rounded-sm bg-lab-500/40" />quotient bits</span>
          <span><span className="mr-1 inline-block size-2 rounded-sm bg-warn-400/50" />brought down next</span>
        </div>
      </div>
      <AnimatePresence mode="wait">
        <motion.div key={p} className="space-y-1.5">
          {p === 0
            ? <div className="rounded-md bg-ink-950/60 px-2.5 py-1.5 text-[11px] text-zinc-400">Accepting edge: Q holds the dividend, R = 0. Each cycle the top bit of Q moves into R and a quotient bit enters at the bottom. Press ▶.</div>
            : c.fix
              ? <div className="rounded-md bg-ink-950/60 px-2.5 py-1.5 font-mono text-[11px] text-zinc-300">
                  correction cycle: R = {c.fix.before.toString()} {c.fix.before < 0n ? `< 0 → R + D = ${c.fix.after.toString()}` : '≥ 0 → unchanged'}</div>
              : c.steps.map((s, j) => <StepLine key={j} s={s} j={j} wd={run.wd} nonRestoring={nonRestoring} />)}
        </motion.div>
      </AnimatePresence>
      {p === max && <ResultLine run={run} />}
    </>
  )
}

/** Combinational array (all rows in one clock) or pipelined array (a register every k rows). */
function ArrayView({ run, pipe }: { run: DivRun; pipe: boolean }) {
  const [pos, setPos] = useState(0)
  const [playing, setPlaying] = useState(false)
  const rows = run.cycles.slice(1).map((c) => c.steps[0])
  const k = run.k
  const stages = pipe ? Math.ceil(run.wn / k) : 0
  const max = rows.length
  const p = Math.min(pos, max)
  return (
    <>
      <Controls pos={p} max={max} playing={playing} setPos={setPos} setPlaying={setPlaying}
        label={pipe
          ? <>row {p} of {max} · {stages} row stages + operand and result stages: latency {run.latency} cycles, a new division every cycle</>
          : <>row {p} of {max} · a chain of {max} subtract-or-keep rows, settled in one clock in hardware</>} />
      <div className="space-y-1">
        {rows.map((s, i) => (
          <div key={i}>
            {pipe && i > 0 && i % k === 0 && (
              <div className="my-1 flex items-center gap-2 pl-[7.75rem] text-[10px] text-mint-400"><span className="h-px w-16 bg-mint-400/50" />pipeline register (stage {i / k})</div>
            )}
            <motion.div animate={{ opacity: i < p ? 1 : 0.25 }} className="flex items-center gap-3">
              <span className="w-28 shrink-0 text-right text-[11px] text-zinc-500">row {i} · n[{s.row}]{s.width && !pipe ? ` · ${s.width} b` : ''}</span>
              <BitRow value={s.rem} width={run.wd} size="sm" tone={() => (i < p ? (s.restored ? 'dim' : 'sum') : 'dim')} />
              <span className="font-mono text-[11px] text-zinc-500">{s.restored ? 'keep x' : 'x − D'} → q[{s.row}] = <span className={s.qbit ? 'text-warn-400' : ''}>{s.qbit}</span></span>
            </motion.div>
          </div>
        ))}
      </div>
      {pipe && <PipelineTable stages={stages} />}
      {p === max && <ResultLine run={run} />}
    </>
  )
}

/** Four divisions entering on consecutive clocks: each moves one stage per cycle (II = 1). */
function PipelineTable({ stages }: { stages: number }) {
  const names = ['operands', ...Array.from({ length: stages }, (_, i) => `rows ${i + 1}`), 'result']
  const n = 4
  const cols = names.length + n - 1
  const tint = ['bg-[#338ced]/40', 'bg-[#e76624]/40', 'bg-[#00a888]/40', 'bg-[#d28e05]/40']
  return (
    <div className="mt-2 overflow-x-auto">
      <div className="mb-1 text-[11px] text-zinc-400">Four divisions in flight: one result per clock after the first {names.length} cycles</div>
      <table className="border-separate border-spacing-[2px] text-[10px]">
        <tbody>
          {names.map((st, si) => (
            <tr key={st}>
              <td className="pr-2 text-right text-zinc-500">{st}</td>
              {Array.from({ length: cols }, (_, c) => {
                const div = c - si
                return <td key={c} className={`h-4 w-6 rounded-sm text-center text-zinc-100 ${div >= 0 && div < n ? tint[div] : 'bg-ink-800/60'}`}>{div >= 0 && div < n ? `#${div + 1}` : ''}</td>
              })}
            </tr>
          ))}
          <tr><td className="pr-2 text-right text-zinc-600">clock</td>{Array.from({ length: cols }, (_, c) => <td key={c} className="text-center text-zinc-600">{c + 1}</td>)}</tr>
        </tbody>
      </table>
    </div>
  )
}

function MdivView({ run }: { run: MdivRun }) {
  const [pos, setPos] = useState(0)
  const [playing, setPlaying] = useState(false)
  const max = run.steps.length - 1
  const p = Math.min(pos, max)
  return (
    <>
      <Controls pos={p} max={max} playing={playing} setPos={setPos} setPlaying={setPlaying}
        label={<>step {p + 1} of {max + 1} · {run.iters} iteration{run.iters !== 1 ? 's' : ''} for {run.wn} quotient bits · {run.products} multiplications · latency depends on the data</>} />
      <ol className="space-y-1.5">
        {run.steps.map((s, i) => (
          <motion.li key={i} animate={{ opacity: i <= p ? 1 : 0.25 }}
            className={`flex flex-wrap items-baseline gap-x-3 gap-y-0.5 rounded-md px-2.5 py-1.5 text-[11px] ${i === p ? 'bg-lab-500/10 ring-1 ring-lab-700/50' : 'bg-ink-950/60'}`}>
            <span className="w-20 shrink-0 font-medium text-zinc-200">{s.label}</span>
            <span className="text-zinc-400">{s.detail}</span>
            {s.value != null && <span className="font-mono text-zinc-300">{s.frac != null ? `≈ ${s.frac.toPrecision(8)}` : `= ${s.value.toString()}`}</span>}
          </motion.li>
        ))}
      </ol>
      {p === max && <ResultLine run={run} />}
    </>
  )
}

/** Step-through models of the dividers (Design Explorer, divider block). */
export default function DivStepper({ variant, k = 1, trimmed = true, algo = 'nr' }: { variant: DivVariant; k?: number; trimmed?: boolean; algo?: 'nr' | 'gs' }) {
  // multiplicative: 16-bit operands, so at least one refinement step shows (8-bit quotients come straight from the table)
  const [v, setV] = useState<DivIn>(variant === 'mdiv' ? { a: '50000', b: '123', wn: 16, wd: 16, signed: false } : { a: '200', b: '13', wn: 8, wd: 8, signed: false })
  const [rev, setRev] = useState(0)
  const ops = parse(v)
  const run = useMemo(() => {
    const o = parse(v)
    if ('error' in o) return null
    switch (variant) {
      case 'restoring': return runRestoring(o.n, o.d, v.wn, v.wd, v.signed)
      case 'nonrestoring': return runNonRestoring(o.n, o.d, v.wn, v.wd, v.signed, 1)
      case 'radix': return runNonRestoring(o.n, o.d, v.wn, v.wd, v.signed, k)
      case 'comb': return runArray(o.n, o.d, v.wn, v.wd, v.signed, { trimmed })
      case 'pipe': return runArray(o.n, o.d, v.wn, v.wd, v.signed, { k })
      default: return runMdiv(o.n, o.d, v.wn, v.wd, v.signed, algo)
    }
  }, [v, variant, k, trimmed, algo])
  const update = (n: DivIn) => { setV(n); setRev((r) => r + 1) }
  return (
    <div className="space-y-4">
      <Inputs v={v} set={update} />
      {'error' in ops && <p className="text-xs text-warn-400">{ops.error}</p>}
      {run && (
        <div key={rev} className="space-y-4">
          <SignNote run={run} />
          {variant === 'mdiv'
            ? <MdivView run={run as MdivRun} />
            : variant === 'comb' || variant === 'pipe'
              ? <ArrayView run={run as DivRun} pipe={variant === 'pipe'} />
              : <Sequential run={run as DivRun} nonRestoring={variant !== 'restoring'} />}
        </div>
      )}
    </div>
  )
}
