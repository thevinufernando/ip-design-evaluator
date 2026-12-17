import { AnimatePresence, motion } from 'motion/react'
import { FlaskConical, ListChecks, Trash2, X } from 'lucide-react'
import { useState } from 'react'
import { isActive, useJobs } from '../lib/jobs'
import ErrorCard from './ErrorCard'
import JobCard from './JobCard'

/** Header button + slide-in drawer listing every live job (running, queued, finished). */
export default function ActivityPanel() {
  const { jobs, conn, submit } = useJobs()
  const [open, setOpen] = useState(false)
  const [hidden, setHidden] = useState<Set<string>>(new Set())
  const [err, setErr] = useState<string | null>(null)
  const running = jobs.filter(isActive).length
  const shown = jobs.filter((j) => !hidden.has(j.id))

  const selftest = async (lane: 'sim' | 'board', fail = false) => {
    setErr(null)
    try {
      await submit(`selftest.${lane}`, { delay: 0.4, ...(fail ? { fail_at: 'measure' } : {}) })
    } catch (e) {
      setErr((e as Error).message)
    }
  }

  return (
    <>
      <button onClick={() => setOpen(true)} title="Live jobs"
        className="relative flex items-center gap-2 rounded-full border border-ink-600 bg-ink-800/80 px-3 py-1.5 text-xs text-zinc-300 transition hover:border-lab-700 hover:text-lab-300">
        <ListChecks className="size-3.5" />
        <span className="hidden sm:inline">Activity</span>
        {running > 0 && (
          <span className="relative flex size-4 items-center justify-center rounded-full bg-lab-500 text-[10px] font-bold text-ink-950">
            <span className="absolute inset-0 animate-ping rounded-full bg-lab-500/50" />{running}
          </span>
        )}
        <span title={`event stream ${conn}`}
          className={`size-1.5 rounded-full ${conn === 'open' ? 'bg-lab-500' : conn === 'connecting' ? 'animate-pulse bg-mint-400' : 'bg-err-400'}`} />
      </button>

      <AnimatePresence>
        {open && (
          <>
            <motion.div className="fixed inset-0 z-40 bg-black/50" onClick={() => setOpen(false)}
              initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} />
            <motion.aside
              className="fixed right-0 top-0 z-50 flex h-full w-[min(100vw,28rem)] flex-col border-l border-ink-600 bg-ink-900"
              initial={{ x: '100%' }} animate={{ x: 0 }} exit={{ x: '100%' }} transition={{ type: 'spring', damping: 30, stiffness: 300 }}
            >
              <div className="flex items-center justify-between border-b border-ink-700 px-4 py-3">
                <div>
                  <h2 className="text-sm font-semibold text-lab-400">Live activity</h2>
                  <p className="text-[11px] text-zinc-500">
                    {conn === 'open' ? 'Connected to live events' : conn === 'connecting' ? 'Connecting…' : 'Disconnected, retrying…'}
                  </p>
                </div>
                <div className="flex items-center gap-1">
                  <button onClick={() => setHidden(new Set(jobs.filter((j) => !isActive(j)).map((j) => j.id)))}
                    title="Clear finished" className="rounded-md p-1.5 text-zinc-400 hover:text-zinc-100"><Trash2 className="size-4" /></button>
                  <button onClick={() => setOpen(false)} className="rounded-md p-1.5 text-zinc-400 hover:text-zinc-100" aria-label="Close"><X className="size-4" /></button>
                </div>
              </div>
              <ul className="flex-1 space-y-3 overflow-y-auto p-4">
                {shown.length === 0 && <li className="py-10 text-center text-sm text-zinc-500">No live jobs yet.</li>}
                {shown.map((j) => <JobCard key={j.id} job={j} />)}
              </ul>
              <div className="space-y-2 border-t border-ink-700 p-4">
                {err && <ErrorCard title="Could not start" message={err} />}
                <div className="flex items-center gap-2 text-[11px] text-zinc-500">
                  <FlaskConical className="size-3.5" /> Engine self-test (no hardware):
                </div>
                <div className="flex flex-wrap gap-2">
                  {(['sim', 'board'] as const).map((lane) => (
                    <button key={lane} onClick={() => selftest(lane)}
                      className="rounded-md border border-ink-600 px-2.5 py-1 text-xs text-zinc-300 hover:border-lab-700 hover:text-lab-300">{lane} lane</button>
                  ))}
                  <button onClick={() => selftest('sim', true)}
                    className="rounded-md border border-ink-600 px-2.5 py-1 text-xs text-zinc-300 hover:border-err-400/60 hover:text-err-400">failing job</button>
                </div>
              </div>
            </motion.aside>
          </>
        )}
      </AnimatePresence>
    </>
  )
}
