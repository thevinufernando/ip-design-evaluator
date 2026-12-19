import { AnimatePresence, motion } from 'motion/react'
import { CheckCircle2, XCircle } from 'lucide-react'
import { useMemo, useState } from 'react'
import { runRadix, runV1, type Cycle, type Run, type SubStep } from '../../lib/models'
import BitRow from './BitRow'
import Controls from './Controls'
import { modelOperands, type ModelIn } from '../../lib/modelInput'
import ModelInputs from './ModelInputs'

const hex = (v: bigint, w: number) => '0x' + v.toString(16).toUpperCase().padStart(Math.ceil(w / 4), '0')

function OpLine({ s, j, w, k, v1 }: { s: SubStep; j: number; w: number; k: number; v1: boolean }) {
  const what = v1 ? 'multiplier[0]' : k === 1 ? 'lo[0]' : `lo[${j}]`
  const opText = s.op === 'skip' ? `${v1 ? 'product' : 'hi'} + 0` : s.op === 'add' ? `${v1 ? 'product' : 'hi'} + M` : `${v1 ? 'product' : 'hi'} − M  (multiplier MSB is negative)`
  return (
    <motion.div initial={{ opacity: 0, x: -6 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: j * 0.12 }}
      className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-md bg-ink-950/60 px-2.5 py-1.5 font-mono text-[11px]">
      <span className="text-zinc-500">{k > 1 && !v1 ? `step ${j}:` : ''} {what} = <b className={s.bit ? 'text-warn-400' : 'text-zinc-400'}>{s.bit}</b></span>
      <span className={s.op === 'skip' ? 'text-zinc-500' : s.op === 'sub' ? 'text-err-400' : 'text-lab-300'}>{opText}</span>
      <span className="text-zinc-400">{hex(s.a, w)} {s.op === 'skip' ? '+ 0' : `+ ${hex(s.b, w)}`} = <b className="text-zinc-100">{hex(s.sum, w)}</b></span>
      {!v1 && <span className="text-zinc-600">→ t[0] = {(s.sum & 1n).toString()} enters lo, hi = t ≫ 1</span>}
    </motion.div>
  )
}

/**
 * v1 / v2 / radix-2^k stepper. `unrolled` shows the same v2 steps as one combinational chain of
 * adder stages (the RSHIFT array form of the combinational shift-and-add).
 */
export default function SeqStepper({ variant, k = 1, unrolled = false }: { variant: 'v1' | 'v2' | 'radix'; k?: number; unrolled?: boolean }) {
  const [v, setV] = useState<ModelIn>({ a: '181', b: '-99', wm: 8, wq: 8, ms: false, qs: true })
  const [pos, setPos] = useState(0)
  const [playing, setPlaying] = useState(false)
  const ops = modelOperands(v)
  const run: Run | null = useMemo(() => {
    const o = modelOperands(v)
    if ('error' in o) return null
    try {
      return variant === 'v1' ? runV1(o.m, o.q, v.wm, v.wq, v.ms, v.qs) : runRadix(o.m, o.q, v.wm, v.wq, v.ms, v.qs, variant === 'v2' ? 1 : k)
    } catch {
      return null
    }
  }, [v, variant, k])
  const max = run ? run.cycles.length - 1 : 0
  const p = Math.min(pos, max)
  const cyc: Cycle | null = run ? run.cycles[p] : null
  const update = (n: ModelIn) => { setV(n); setPos(0); setPlaying(false) }

  return (
    <div className="space-y-4">
      <ModelInputs v={v} set={update} widths={[4, 8, 16]} kHint={variant === 'radix' ? k : undefined} />
      {'error' in ops && <p className="text-xs text-warn-400">{ops.error}</p>}
      {run && cyc && (
        <>
          <Controls pos={p} max={max} playing={playing} setPos={setPos} setPlaying={setPlaying}
            label={unrolled
              ? <>stage {p} of {max} · a chain of {max} adder stages, settled in one clock in hardware</>
              : <>cycle {p} of {max} · {p === 0 ? 'accepting edge: operands loaded' : cyc.label} · latency = {max} iterations + 1 load = {max + 1} cycles</>} />

          {unrolled ? (
            <div className="space-y-1">
              {run.cycles.slice(1).map((c, i) => (
                <motion.div key={i} animate={{ opacity: i < p ? 1 : 0.25 }} className="flex items-center gap-3">
                  <span className="w-28 shrink-0 text-right text-[11px] text-zinc-500">stage {i} · b[{i}]={c.steps[0].bit}{c.steps[0].op === 'sub' ? ' (−)' : ''}</span>
                  <BitRow value={c.steps[0].sum} width={run.wm + 1} size="sm" tone={() => (i < p ? (c.steps[0].op === 'skip' ? 'dim' : 'sum') : 'dim')} />
                  <span className="font-mono text-[11px] text-zinc-500">→ product bit {i} = {(c.steps[0].sum & 1n).toString()}</span>
                </motion.div>
              ))}
            </div>
          ) : variant === 'v1' ? (
            <div className="space-y-2">
              <BitRow label="multiplicand (≪ 1)" value={cyc.regs[0].value} width={cyc.regs[0].width} tone={() => 'plain'} />
              <BitRow label="multiplier (≫ 1)" value={cyc.regs[1].value} width={cyc.regs[1].width}
                tone={(i) => (i === 0 && p < max ? 'focus' : i < run.wq - p ? 'mult' : 'dim')} />
              <BitRow label="product" value={cyc.regs[2].value} width={cyc.regs[2].width} tone={() => 'prod'}
                sub={`${run.wm + run.wq}-bit adder every cycle`} />
            </div>
          ) : (
            <div className="space-y-2">
              <BitRow label="multiplicand M" value={cyc.regs[0].value} width={run.wm} tone={() => 'plain'} sub="fixed" />
              <div className="flex items-center gap-3">
                <div className="w-28 shrink-0 text-right text-[11px] text-zinc-400">{'{hi | lo}'} ≫ {run.k}</div>
                <div className="flex items-center gap-2">
                  <BitRow value={cyc.regs[1].value} width={run.wm} size="md" tone={() => 'prod'} />
                  <span className="text-ink-500">|</span>
                  <BitRow value={cyc.regs[2].value} width={run.wq} size="md"
                    tone={(i) => {
                      const remaining = run.wq - cyc.retired            // low bits still holding multiplier bits
                      if (i < remaining) return p < max && i < run.k ? 'focus' : 'mult'
                      return 'prod'
                    }} />
                </div>
              </div>
              <div className="flex gap-4 pl-[7.75rem] text-[10px] text-zinc-500">
                <span><span className="mr-1 inline-block size-2 rounded-sm bg-[#338ced]/60" />multiplier bits still to use</span>
                <span><span className="mr-1 inline-block size-2 rounded-sm bg-lab-500/40" />product bits</span>
                <span><span className="mr-1 inline-block size-2 rounded-sm bg-warn-400/50" />examined next</span>
              </div>
            </div>
          )}

          {!unrolled && (
            <AnimatePresence mode="wait">
              <motion.div key={p} className="space-y-1.5">
                {p === 0
                  ? <div className="rounded-md bg-ink-950/60 px-2.5 py-1.5 text-[11px] text-zinc-400">
                      Accepting edge: {variant === 'v1' ? 'multiplicand (sign-extended), multiplier and product = 0 are loaded' : 'M is loaded, hi = 0, lo = the multiplier'}. Press ▶ to run the iterations.
                    </div>
                  : cyc.steps.map((s, j) => <OpLine key={j} s={s} j={j} w={cyc.addWidth} k={run.k} v1={variant === 'v1'} />)}
              </motion.div>
            </AnimatePresence>
          )}

          {p === max && (
            <motion.div initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }}
              className={`flex flex-wrap items-center gap-2 rounded-lg px-3 py-2 text-sm ${run.value === run.expected ? 'bg-lab-500/10 text-lab-300' : 'bg-err-400/10 text-err-400'}`}>
              {run.value === run.expected ? <CheckCircle2 className="size-4" /> : <XCircle className="size-4" />}
              product {hex(run.product, run.wm + run.wq)} = <b className="font-mono">{run.value.toString()}</b>
              <span className="text-zinc-400">({run.value === run.expected ? 'equals' : 'differs from'} {run.expected.toString()} = A × B)</span>
            </motion.div>
          )}
        </>
      )}
    </div>
  )
}
