import { AnimatePresence, motion } from 'motion/react'
import { Cpu, Loader2, Play, RotateCcw } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useJobs, isActive } from '../../lib/jobs'
import { useBoardPlan, useDesigns, type BoardResult } from '../../lib/live'
import ErrorCard from '../ErrorCard'
import JobCard from '../JobCard'
import BoardResultCard from './BoardResultCard'

/** Live product on the FPGA board (Step 5). Becomes part of the Live Lab in Step 10. */
export default function BoardRunPanel() {
  const designs = useDesigns().filter((d) => d.kind !== 'sw')
  const [design, setDesign] = useState('dad')
  const [a, setA] = useState('12345')
  const [b, setB] = useState('-678')
  const [burst, setBurst] = useState(true)
  const [reprogram, setReprogram] = useState(false)
  const [jobId, setJobId] = useState<string | null>(null)
  const [submitErr, setSubmitErr] = useState<{ message: string; hint?: string; code?: string } | null>(null)
  const { plan, error, loading } = useBoardPlan(design, a, b)
  const { jobs, submit } = useJobs()
  const job = useMemo(() => jobs.find((j) => j.id === jobId) ?? null, [jobs, jobId])
  const busy = !!job && isActive(job)
  const result = job?.state === 'done' ? (job.result as unknown as BoardResult) : null

  const run = async () => {
    setSubmitErr(null)
    try {
      const j = await submit('board.multiply', { design, a, b, burst, force_program: reprogram })
      setJobId(j.id)
    } catch (e) {
      setSubmitErr({ message: (e as Error).message })
    }
  }

  const input = 'w-full rounded-lg border border-ink-600 bg-ink-900 px-3 py-2 font-mono text-sm text-zinc-100 outline-none transition focus:border-lab-600 focus:ring-2 focus:ring-lab-500/20'

  return (
    <section className="w-full space-y-4">
      <div className="rounded-xl border border-ink-600 bg-ink-800/40 p-5">
        <div className="mb-4 flex items-center gap-2">
          <Cpu className="size-5 text-lab-500" />
          <h2 className="text-lg font-semibold text-zinc-100">Live product on the FPGA</h2>
          <span className="text-xs text-zinc-500">DE0-Nano · already-built bitstreams</span>
        </div>
        <div className="grid gap-3 md:grid-cols-[1.2fr_1fr_1fr]">
          <label className="text-xs text-zinc-400">Design
            <select value={design} onChange={(e) => setDesign(e.target.value)} className={`${input} mt-1 font-sans`}>
              {designs.map((d) => <option key={d.key} value={d.key}>{d.label}</option>)}
            </select>
          </label>
          <label className="text-xs text-zinc-400">A (decimal)
            <input value={a} onChange={(e) => setA(e.target.value)} className={`${input} mt-1`} inputMode="numeric" spellCheck={false} />
          </label>
          <label className="text-xs text-zinc-400">B (decimal)
            <input value={b} onChange={(e) => setB(e.target.value)} className={`${input} mt-1`} inputMode="numeric" spellCheck={false} />
          </label>
        </div>

        <div className="mt-3 min-h-[2.5rem]">
          <AnimatePresence mode="wait">
            {error ? (
              <motion.div key="err" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
                <ErrorCard title="Cannot run on the board" message={error.message} hint={error.hint} code={error.code} />
              </motion.div>
            ) : plan ? (
              <motion.div key={plan.build.name} initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}
                className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-zinc-400">
                <span>Will run on <span className="font-mono text-lab-300">{plan.build.name}.sof</span></span>
                <span>A {plan.build.range_a}</span><span>B {plan.build.range_b}</span>
                {plan.build.stored && <span className="text-zinc-500">stored run: L {plan.build.stored.latency_cycles} cyc, II {plan.build.stored.ii_cycles}</span>}
                {loading && <Loader2 className="size-3 animate-spin" />}
              </motion.div>
            ) : loading ? <Loader2 className="size-4 animate-spin text-zinc-500" /> : null}
          </AnimatePresence>
        </div>

        <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap gap-4 text-xs text-zinc-400">
            <label className="flex items-center gap-2"><input type="checkbox" checked={burst} onChange={(e) => setBurst(e.target.checked)} className="accent-lab-500" />
              Measure throughput (burst of 256 vectors)</label>
            <label className="flex items-center gap-2"><input type="checkbox" checked={reprogram} onChange={(e) => setReprogram(e.target.checked)} className="accent-lab-500" />
              <RotateCcw className="size-3" /> Always reprogram</label>
          </div>
          <motion.button whileTap={{ scale: 0.96 }} onClick={run} disabled={!plan || busy}
            className="flex items-center gap-2 rounded-lg bg-lab-500 px-4 py-2 text-sm font-semibold text-ink-950 shadow-[0_0_20px] shadow-lab-500/30 transition hover:bg-lab-400 disabled:cursor-not-allowed disabled:bg-ink-600 disabled:text-zinc-500 disabled:shadow-none">
            {busy ? <Loader2 className="size-4 animate-spin" /> : <Play className="size-4" />} {busy ? 'Running…' : 'Run on board'}
          </motion.button>
        </div>
        {submitErr && <div className="mt-3"><ErrorCard title="Could not start" message={submitErr.message} hint={submitErr.hint} /></div>}
      </div>

      {job && (job.state !== 'done' || !result) && <ul><JobCard job={job} /></ul>}
      {result && <BoardResultCard r={result} />}
    </section>
  )
}
