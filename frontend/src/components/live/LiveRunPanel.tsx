import { AnimatePresence, motion } from 'motion/react'
import { Cpu, Loader2, MemoryStick, Play, RefreshCw, RotateCcw, Settings2, Waves } from 'lucide-react'
import { useMemo, useState } from 'react'
import { toErrorInfo, type ErrorInfo } from '../../lib/api'
import { blockOp, jobKind, liveTarget } from '../../lib/blockOps'
import { useEnv, useTargetReadiness, type Target } from '../../lib/env'
import { isActive, useJobs } from '../../lib/jobs'
import { usePlan, useDesigns, type BoardPlan, type BoardResult, type NiosPlan, type NiosResult, type SimPlan, type SimResult } from '../../lib/live'
import ErrorCard from '../ErrorCard'
import JobCard from '../JobCard'
import BoardResultCard from './BoardResultCard'
import NiosResultCard from './NiosResultCard'
import OperandInput from './OperandInput'
import RunAnimation from './RunAnimation'
import SimResultCard from './SimResultCard'
import { analyseOperand } from '../../lib/operand'

const WIDTHS = [8, 16, 32, 64, 128]

/** One live operation (product, or quotient + remainder) on the FPGA board, in Questa or on the Nios V. */
export default function LiveRunPanel({ block = 'multiplier' }: { block?: string }) {
  const op = blockOp(block)
  const div = op.id === 'divider'
  const designs = useDesigns(block).filter((d) => d.kind !== 'sw')
  const [target, setTarget] = useState<Target>('board')
  const [design, setDesign] = useState(op.defaults.design)
  const [a, setA] = useState(op.defaults.a)
  const [b, setB] = useState(op.defaults.b)
  const [signed, setSigned] = useState(false)                 // divider simulation: force SIGNED = 1
  // board options
  const [burst, setBurst] = useState(true)
  const [reprogram, setReprogram] = useState(false)
  // simulation options
  const [wa, setWa] = useState<number | ''>('')
  const [wb, setWb] = useState<number | ''>('')
  const [trace, setTrace] = useState(true)
  const [noSwap, setNoSwap] = useState(false)

  const d = designs.find((x) => x.key === design)
  const hasSwap = !!d?.sim?.params && 'AUTO_SWAP' in d.sim.params
  // only well-formed operands go to the server (the field itself explains what is wrong)
  const ready = !!design && analyseOperand(a).ok && analyseOperand(b).ok
  const boardBody = ready && target === 'board' ? { block, design, a, b } : null
  const simBody = ready && target === 'sim'
    ? { block, design, a, b, ...(wa ? { wa } : {}), ...(wb ? { wb } : {}), ...(hasSwap && noSwap ? { options: { AUTO_SWAP: 0 } } : {}),
        ...(div && signed ? { signed: true } : {}) }
    : null
  const niosBody = analyseOperand(a).ok && analyseOperand(b).ok && target === 'nios' ? { block, a, b } : null
  const bp = usePlan<BoardPlan>('/api/live/board/plan', boardBody)
  const sp = usePlan<SimPlan>('/api/live/sim/plan', simBody)
  const np = usePlan<NiosPlan>('/api/live/nios/plan', niosBody)
  const { plan, error, loading } = target === 'board' ? bp : target === 'sim' ? sp : np

  const [jobId, setJobId] = useState<string | null>(null)
  const [submitErr, setSubmitErr] = useState<ErrorInfo | null>(null)
  const { cap, ready: targetReady } = useTargetReadiness(target)
  const { setEnvOpen, recheck, rechecking } = useEnv()
  const capCode = !cap ? 'internal' : target === 'sim'
    ? (cap.reasons.some((r) => /licen/i.test(r)) ? 'questa_license' : 'tool_missing')
    : cap.reasons.some((r) => /not detected/i.test(r)) ? 'no_cable'
      : cap.reasons.some((r) => /in use/i.test(r)) ? 'cable_busy' : 'board_error'
  const { jobs, submit } = useJobs()
  const job = useMemo(() => jobs.find((j) => j.id === jobId) ?? null, [jobs, jobId])
  const busy = !!job && isActive(job)

  const run = async () => {
    setSubmitErr(null)
    try {
      const j = target === 'board'
        ? await submit(jobKind('board', block), { design, a, b, burst, force_program: reprogram })
        : target === 'sim'
          ? await submit(jobKind('sim', block), { ...simBody, trace })
          : await submit(jobKind('nios', block), { a, b, force_program: reprogram })
      setJobId(j.id)
    } catch (e) {
      setSubmitErr(toErrorInfo(e))
    }
  }

  const input = 'w-full rounded-lg border border-ink-600 bg-ink-900 px-3 py-2 font-mono text-sm text-zinc-100 outline-none transition focus:border-lab-600 focus:ring-2 focus:ring-lab-500/20'
  const small = 'rounded-md border border-ink-600 bg-ink-900 px-2 py-1 text-xs text-zinc-200 outline-none focus:border-lab-600'

  return (
    <section className="w-full space-y-4">
      <div className="rounded-xl border border-ink-600 bg-ink-800/40 p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            {target === 'board' ? <Cpu className="size-5 text-lab-500" /> : target === 'sim' ? <Waves className="size-5 text-mint-400" /> : <MemoryStick className="size-5 text-moss-400" />}
            <h2 className="text-lg font-semibold text-zinc-100">Live {op.op}</h2>
            <span className="text-xs text-zinc-500">{target === 'board' ? 'DE0-Nano · already-built bitstreams' : target === 'sim' ? 'Questa · design-project RTL, VeriLab testbench' : `Nios V/m soft CPU · design-project routines, no ${op.noInstr} instruction`}</span>
          </div>
          <div className="relative flex rounded-lg border border-ink-600 bg-ink-900 p-0.5 text-xs">
            {([['board', 'FPGA board', Cpu], ['sim', 'Simulator', Waves], ['nios', 'Nios V', MemoryStick]] as const).map(([k, lbl, Icon]) => (
              <button key={k} onClick={() => setTarget(k)}
                className={`relative z-10 flex items-center gap-1.5 rounded-md px-3 py-1.5 transition ${target === k ? 'text-ink-950' : 'text-zinc-400 hover:text-zinc-200'}`}>
                {target === k && <motion.span layoutId="target-pill" className="absolute inset-0 -z-10 rounded-md bg-lab-500" transition={{ type: 'spring', damping: 30, stiffness: 400 }} />}
                <Icon className="size-3.5" /> {lbl}
              </button>
            ))}
          </div>
        </div>

        <div className="grid gap-3 md:grid-cols-[1.2fr_1fr_1fr]">
          {target === 'nios' ? (
            <div className="text-xs text-zinc-400">Routines
              <div className={`${input} mt-1 font-sans text-zinc-400`}>{op.swRoutines}</div>
            </div>
          ) : (
            <label className="text-xs text-zinc-400">Design
              <select value={design} onChange={(e) => setDesign(e.target.value)} className={`${input} mt-1 font-sans`}>
                {designs.map((x) => <option key={x.key} value={x.key}>{x.label}</option>)}
              </select>
            </label>
          )}
          <OperandInput label={`${op.names[0]} (decimal)`} value={a} onChange={setA} />
          <OperandInput label={`${op.names[1]} (decimal)`} value={b} onChange={setB} />
        </div>

        <div className="mt-3 min-h-[2.5rem]">
          <AnimatePresence mode="wait">
            {error ? (
              <motion.div key="err" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
                <ErrorCard error={error} />
              </motion.div>
            ) : plan && target === 'board' ? (
              <motion.div key={'b' + (plan as BoardPlan).build.name} initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}
                className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-zinc-400">
                <span>Will run on <span className="font-mono text-lab-300">{(plan as BoardPlan).build.name}.sof</span></span>
                <span>{op.short[0]} {(plan as BoardPlan).build.range_a}</span><span>{op.short[1]} {(plan as BoardPlan).build.range_b}</span>
                {(plan as BoardPlan).special && <span className="text-warn-400">{(plan as BoardPlan).special}</span>}
                {(plan as BoardPlan).build.stored && <span className="text-zinc-500">stored run: L {(plan as BoardPlan).build.stored!.latency_cycles} cyc, II {(plan as BoardPlan).build.stored!.ii_cycles}</span>}
              </motion.div>
            ) : plan && target === 'sim' ? (
              <motion.div key={'s' + (plan as SimPlan).wa + 'x' + (plan as SimPlan).wb} initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}
                className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-zinc-400">
                <span>Will simulate <span className="font-mono text-mint-400">{(plan as SimPlan).module}</span> as {(plan as SimPlan).wa}{div ? ' / ' : '×'}{(plan as SimPlan).wb}
                  {' '}({div ? ((plan as SimPlan).a_signed ? 'signed' : 'unsigned')
                    : `A ${(plan as SimPlan).a_signed ? 'signed' : 'unsigned'}, B ${(plan as SimPlan).b_signed ? 'signed' : 'unsigned'}`})</span>
                {(plan as SimPlan).expected_cycles != null && <span className="text-zinc-500">expected latency {(plan as SimPlan).expected_cycles} cycles</span>}
                {(plan as SimPlan).expected_cycles == null && (plan as SimPlan).kind === 'mdiv' && <span className="text-zinc-500">latency depends on the data (correction steps)</span>}
                {(plan as SimPlan).special && <span className="text-warn-400">{(plan as SimPlan).special}</span>}
              </motion.div>
            ) : plan && target === 'nios' ? (
              <motion.div key={'n' + (plan as NiosPlan).routines.join()} initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}
                className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-zinc-400">
                <span>Will run <span className="font-mono text-moss-400">{(plan as NiosPlan).routines.map((n) => n + '()').join(' & ')}</span> on the Nios V/m
                  ({(plan as NiosPlan).width}-bit {(plan as NiosPlan).signed ? 'signed' : 'unsigned'})</span>
                {(plan as NiosPlan).special && <span className="text-warn-400">{(plan as NiosPlan).special}</span>}
                {(plan as NiosPlan).routines.map((n) => (plan as NiosPlan).stored[n] && (
                  <span key={n} className="text-zinc-500">stored {n}: {(plan as NiosPlan).stored[n].net_min}–{(plan as NiosPlan).stored[n].net_max} cycles</span>
                ))}
              </motion.div>
            ) : loading ? <Loader2 className="size-4 animate-spin text-zinc-500" /> : null}
          </AnimatePresence>
        </div>

        <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
          {target === 'nios' ? (
            <div className="flex flex-wrap gap-4 text-xs text-zinc-400">
              <label className="flex items-center gap-2"><input type="checkbox" checked={reprogram} onChange={(e) => setReprogram(e.target.checked)} className="accent-lab-500" />
                <RotateCcw className="size-3" /> Always reprogram</label>
              <span className="text-zinc-600">first run builds VeriLab's Nios program (≈30 s), later runs ≈10 s</span>
            </div>
          ) : target === 'board' ? (
            <div className="flex flex-wrap gap-4 text-xs text-zinc-400">
              <label className="flex items-center gap-2"><input type="checkbox" checked={burst} onChange={(e) => setBurst(e.target.checked)} className="accent-lab-500" />
                Measure throughput (burst of 256 vectors)</label>
              <label className="flex items-center gap-2"><input type="checkbox" checked={reprogram} onChange={(e) => setReprogram(e.target.checked)} className="accent-lab-500" />
                <RotateCcw className="size-3" /> Always reprogram</label>
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-4 text-xs text-zinc-400">
              {([[`${op.names[0]} width`, wa, setWa], [`${op.names[1]} width`, wb, setWb]] as const).map(([lbl, v, set]) => (
                <label key={lbl} className="flex items-center gap-2">{lbl}
                  <select value={v} onChange={(e) => set(e.target.value ? Number(e.target.value) : '')} className={small}>
                    <option value="">auto</option>
                    {WIDTHS.filter((w) => w <= (d?.sim?.max_width ?? 128)).map((w) => <option key={w} value={w}>{w}</option>)}
                  </select>
                </label>
              ))}
              {div && (
                <label className="flex items-center gap-2" title="One SIGNED parameter for both operands; on automatically for a negative operand">
                  <input type="checkbox" checked={signed} onChange={(e) => setSigned(e.target.checked)} className="accent-lab-500" /> Signed</label>
              )}
              {hasSwap && (
                <label className="flex items-center gap-2"><input type="checkbox" checked={noSwap} onChange={(e) => setNoSwap(e.target.checked)} className="accent-lab-500" />
                  No operand swap</label>
              )}
              <label className="flex items-center gap-2"><input type="checkbox" checked={trace} onChange={(e) => setTrace(e.target.checked)} className="accent-lab-500" />
                Record waveform</label>
            </div>
          )}
          <motion.button whileTap={{ scale: 0.96 }} onClick={run} disabled={!plan || busy || !targetReady}
            title={!targetReady ? 'The environment is not ready for this target' : undefined}
            className="flex items-center gap-2 rounded-lg bg-lab-500 px-4 py-2 text-sm font-semibold text-ink-950 shadow-[0_0_20px] shadow-lab-500/30 transition hover:bg-lab-400 disabled:cursor-not-allowed disabled:bg-ink-600 disabled:text-zinc-500 disabled:shadow-none">
            {busy ? <Loader2 className="size-4 animate-spin" /> : <Play className="size-4" />}
            {busy ? 'Running…' : target === 'board' ? 'Run on board' : target === 'sim' ? 'Simulate' : 'Run on Nios V'}
          </motion.button>
        </div>
        {!targetReady && cap && (
          <div className="mt-3">
            <ErrorCard code={capCode} title={`${cap.name}: not ready`} message={cap.reasons.join(' · ')} actions={[
              { label: 'Open environment', onClick: () => setEnvOpen(true), icon: <Settings2 className="size-3.5" /> },
              { label: rechecking ? 'Checking…' : 'Re-check', onClick: () => { void recheck() }, icon: <RefreshCw className={`size-3.5 ${rechecking ? 'animate-spin' : ''}`} /> },
            ]} />
          </div>
        )}
        {submitErr && <div className="mt-3"><ErrorCard error={submitErr} /></div>}
      </div>

      {job && isActive(job) && <RunAnimation job={job} />}
      {job && job.state !== 'done' && <ul><JobCard job={job} onRetried={setJobId} /></ul>}
      {job?.state === 'done' && liveTarget(job.kind) === 'board' && <BoardResultCard r={job.result as unknown as BoardResult} />}
      {job?.state === 'done' && liveTarget(job.kind) === 'sim' && <SimResultCard r={job.result as unknown as SimResult} />}
      {job?.state === 'done' && liveTarget(job.kind) === 'nios' && <NiosResultCard r={job.result as unknown as NiosResult} />}
    </section>
  )
}
