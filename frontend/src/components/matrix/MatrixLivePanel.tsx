import { AnimatePresence, motion } from 'motion/react'
import { Cpu, Loader2, MemoryStick, Play, RefreshCw, RotateCcw, Settings2, Waves } from 'lucide-react'
import { useMemo, useState } from 'react'
import { toErrorInfo, type ErrorInfo } from '../../lib/api'
import { liveTarget } from '../../lib/blockOps'
import { useEnv, useTargetReadiness, type Target } from '../../lib/env'
import { isActive, useJobs } from '../../lib/jobs'
import { usePlan, useDesigns } from '../../lib/live'
import { gridOk, initialMatrices, matBody, type MatBoardPlan, type MatBoardResult, type MatInput, type MatNiosPlan, type MatNiosResult, type MatSimPlan, type MatSimResult } from '../../lib/matrix'
import ErrorCard from '../ErrorCard'
import JobCard from '../JobCard'
import RunAnimation from '../live/RunAnimation'
import MatrixEditor, { type CellIssue } from './MatrixEditor'
import { MatBoardCard, MatNiosCard, MatSimCard } from './MatrixResultCards'

/** One live matrix product C = A × B on the FPGA board, in Questa or on the Nios V. */
export default function MatrixLivePanel() {
  const designs = useDesigns('matrix').filter((d) => d.kind !== 'sw')
  const [target, setTarget] = useState<Target>('board')
  const [design, setDesign] = useState('sa')
  const [v, setV] = useState<MatInput>(initialMatrices)
  const [burst, setBurst] = useState(true)
  const [reprogram, setReprogram] = useState(false)
  const [trace, setTrace] = useState(true)

  const ready = gridOk(v.a) && gridOk(v.b)
  const body = ready ? { ...matBody(v), ...(target !== 'nios' ? { design } : {}) } : null
  const bp = usePlan<MatBoardPlan>('/api/live/matrix/board/plan', target === 'board' ? body : null)
  const sp = usePlan<MatSimPlan>('/api/live/matrix/sim/plan', target === 'sim' ? body : null)
  const np = usePlan<MatNiosPlan>('/api/live/matrix/nios/plan', target === 'nios' ? body : null)
  const { plan, error, loading } = target === 'board' ? bp : target === 'sim' ? sp : np
  const issues = ((error as { data?: { cells?: CellIssue[] } } | null)?.data?.cells) ?? []

  const [jobId, setJobId] = useState<string | null>(null)
  const [submitErr, setSubmitErr] = useState<ErrorInfo | null>(null)
  const { cap, ready: targetReady } = useTargetReadiness(target)
  const { setEnvOpen, recheck, rechecking } = useEnv()
  const capCode = !cap ? 'internal' : target === 'sim'
    ? (cap.reasons.some((r) => /licen/i.test(r)) ? 'questa_license' : 'tool_missing')
    : cap.reasons.some((r) => /not detected/i.test(r)) ? 'no_cable' : cap.reasons.some((r) => /in use/i.test(r)) ? 'cable_busy' : 'board_error'
  const { jobs, submit } = useJobs()
  const job = useMemo(() => jobs.find((j) => j.id === jobId) ?? null, [jobs, jobId])
  const busy = !!job && isActive(job)

  const run = async () => {
    setSubmitErr(null)
    try {
      const j = target === 'board'
        ? await submit('board.matmul', { ...body, burst, force_program: reprogram })
        : target === 'sim' ? await submit('sim.matmul', { ...body, trace }) : await submit('nios.matmul', { ...body, force_program: reprogram })
      setJobId(j.id)
    } catch (e) {
      setSubmitErr(toErrorInfo(e))
    }
  }

  const input = 'w-full rounded-lg border border-ink-600 bg-ink-900 px-3 py-2 text-sm text-zinc-100 outline-none transition focus:border-lab-600 focus:ring-2 focus:ring-lab-500/20'
  return (
    <section className="w-full space-y-4">
      <div className="rounded-xl border border-ink-600 bg-ink-800/40 p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            {target === 'board' ? <Cpu className="size-5 text-lab-500" /> : target === 'sim' ? <Waves className="size-5 text-mint-400" /> : <MemoryStick className="size-5 text-moss-400" />}
            <h2 className="text-lg font-semibold text-zinc-100">Live matrix product</h2>
            <span className="text-xs text-zinc-500">{target === 'board' ? 'DE0-Nano · already-built bitstreams' : target === 'sim' ? 'Questa · design-project RTL, VeriLab testbench' : 'Nios V/m soft CPU · design-project routines, no multiply instruction'}</span>
          </div>
          <div className="relative flex rounded-lg border border-ink-600 bg-ink-900 p-0.5 text-xs">
            {([['board', 'FPGA board', Cpu], ['sim', 'Simulator', Waves], ['nios', 'Nios V', MemoryStick]] as const).map(([k, lbl, Icon]) => (
              <button key={k} onClick={() => setTarget(k)}
                className={`relative z-10 flex items-center gap-1.5 rounded-md px-3 py-1.5 transition ${target === k ? 'text-ink-950' : 'text-zinc-400 hover:text-zinc-200'}`}>
                {target === k && <motion.span layoutId="mat-target-pill" className="absolute inset-0 -z-10 rounded-md bg-lab-500" transition={{ type: 'spring', damping: 30, stiffness: 400 }} />}
                <Icon className="size-3.5" /> {lbl}
              </button>
            ))}
          </div>
        </div>

        <div className="mb-3 max-w-sm">
          {target === 'nios' ? (
            <div className="text-xs text-zinc-400">Routines
              <div className={`${input} mt-1 text-zinc-400`}>optimised C and the straightforward i-j-k loop</div>
            </div>
          ) : (
            <label className="text-xs text-zinc-400">Design
              <select value={design} onChange={(e) => setDesign(e.target.value)} className={`${input} mt-1`}>
                {designs.map((x) => <option key={x.key} value={x.key}>{x.label}</option>)}
              </select>
            </label>
          )}
        </div>
        <MatrixEditor v={v} set={setV} issues={issues} />

        <div className="mt-3 min-h-[2.5rem]">
          <AnimatePresence mode="wait">
            {error ? (
              <motion.div key="err" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}><ErrorCard error={error} /></motion.div>
            ) : plan && target === 'board' ? (
              <motion.div key="b" initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-zinc-400">
                <span>Will run on <span className="font-mono text-lab-300">{(plan as MatBoardPlan).build.name}.sof</span> ({(plan as MatBoardPlan).w}-bit {(plan as MatBoardPlan).signed ? 'signed' : 'unsigned'} elements, {(plan as MatBoardPlan).cw}-bit results)</span>
                {(plan as MatBoardPlan).build.stored && <span className="text-zinc-500">stored run: L {(plan as MatBoardPlan).build.stored!.latency_cycles} cyc, matrix interval {(plan as MatBoardPlan).build.stored!.ii_cycles}</span>}
              </motion.div>
            ) : plan && target === 'sim' ? (
              <motion.div key="s" initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-zinc-400">
                <span>Will simulate <span className="font-mono text-mint-400">{(plan as MatSimPlan).module}</span> with {Object.entries((plan as MatSimPlan).generics).map(([k, x]) => `${k}=${x}`).join(' ')}</span>
                {(plan as MatSimPlan).expected_cycles != null && <span className="text-zinc-500">stored latency {(plan as MatSimPlan).expected_cycles} cycles</span>}
              </motion.div>
            ) : plan && target === 'nios' ? (
              <motion.div key="n" initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-zinc-400">
                <span>Will run <span className="font-mono text-moss-400">{(plan as MatNiosPlan).routines.map((x) => x + '()').join(' & ')}</span> on the Nios V/m</span>
                {(plan as MatNiosPlan).routines.map((x) => (plan as MatNiosPlan).stored[x] && (
                  <span key={x} className="text-zinc-500">stored {x}: {(plan as MatNiosPlan).stored[x].net_min.toLocaleString()}–{(plan as MatNiosPlan).stored[x].net_max.toLocaleString()} cycles</span>
                ))}
              </motion.div>
            ) : loading ? <Loader2 className="size-4 animate-spin text-zinc-500" /> : null}
          </AnimatePresence>
        </div>

        <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap gap-4 text-xs text-zinc-400">
            {target === 'board' && <label className="flex items-center gap-2"><input type="checkbox" checked={burst} onChange={(e) => setBurst(e.target.checked)} className="accent-lab-500" />
              Measure throughput (matrices back to back)</label>}
            {target === 'sim' && <label className="flex items-center gap-2"><input type="checkbox" checked={trace} onChange={(e) => setTrace(e.target.checked)} className="accent-lab-500" />
              Record waveform</label>}
            {target !== 'sim' && <label className="flex items-center gap-2"><input type="checkbox" checked={reprogram} onChange={(e) => setReprogram(e.target.checked)} className="accent-lab-500" />
              <RotateCcw className="size-3" /> Always reprogram</label>}
            {target === 'nios' && <span className="text-zinc-600">first run builds VeriLab's matrix program (≈40 s), later runs ≈10 s</span>}
          </div>
          <motion.button whileTap={{ scale: 0.96 }} onClick={run} disabled={!plan || busy || !targetReady}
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
      {job?.state === 'done' && liveTarget(job.kind) === 'board' && <MatBoardCard r={job.result as unknown as MatBoardResult} />}
      {job?.state === 'done' && liveTarget(job.kind) === 'sim' && <MatSimCard r={job.result as unknown as MatSimResult} />}
      {job?.state === 'done' && liveTarget(job.kind) === 'nios' && <MatNiosCard r={job.result as unknown as MatNiosResult} />}
    </section>
  )
}
