import { AnimatePresence, motion } from 'motion/react'
import { ChevronUp, FlaskConical, ListChecks, Trash2, X } from 'lucide-react'
import { useState } from 'react'
import { createPortal } from 'react-dom'
import { isActive, useJobs } from '../lib/jobs'
import { DRAWER_SPRING, DRAWER_W } from '../lib/layout'
import ErrorCard from './ErrorCard'
import JobCard from './JobCard'

/** Header button that opens the activity drawer; shows the number of running jobs. */
export function ActivityButton({ open, compact, onClick }: { open: boolean; compact: boolean; onClick: () => void }) {
  const { jobs, conn } = useJobs()
  const running = jobs.filter(isActive).length
  return (
    <button onClick={onClick} title="Live jobs" aria-expanded={open} data-ui="activity-button"
      className={`relative flex items-center gap-2 rounded-full border bg-ink-800/80 px-3 py-1.5 text-xs transition hover:border-lab-700 hover:text-lab-300 ${open ? 'border-lab-700 text-lab-300' : 'border-ink-600 text-zinc-300'}`}>
      <ListChecks className="size-3.5" />
      {!compact && <span>Activity</span>}
      {running > 0 && (
        <span className="relative flex size-4 items-center justify-center rounded-full bg-lab-500 text-[10px] font-bold text-ink-950">
          <span className="absolute inset-0 animate-ping rounded-full bg-lab-500/50" />{running}
        </span>
      )}
      <span title={`event stream ${conn}`}
        className={`size-1.5 rounded-full ${conn === 'open' ? 'bg-lab-500' : conn === 'connecting' ? 'animate-pulse bg-mint-400' : 'bg-err-400'}`} />
    </button>
  )
}

/**
 * The live-activity drawer, rendered into <body> through a portal (inside the header it would be
 * clipped: the header's backdrop-filter makes it the containing block of fixed children).
 * Docked (wide screens): no backdrop, the page is shifted left by App. Otherwise: overlay + backdrop.
 */
export function ActivityDrawer({ open, docked, onClose }: { open: boolean; docked: boolean; onClose: () => void }) {
  const { jobs, conn, submit } = useJobs()
  const [hidden, setHidden] = useState<Set<string>>(new Set())
  const [testsOpen, setTestsOpen] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const shown = jobs.filter((j) => !hidden.has(j.id))

  const selftest = async (lane: 'sim' | 'board', fail = false) => {
    setErr(null)
    try {
      await submit(`selftest.${lane}`, { delay: 0.4, ...(fail ? { fail_at: 'measure' } : {}) })
    } catch (e) {
      setErr((e as Error).message)
    }
  }

  return createPortal(
    <AnimatePresence>
      {open && !docked && (
        <motion.div key="backdrop" className="fixed inset-0 z-40 bg-black/50" onClick={onClose}
          initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} />
      )}
      {open && (
        <motion.aside
          key="drawer"
          role="complementary"
          aria-label="Live activity"
          style={{ width: docked ? DRAWER_W : `min(100vw, ${DRAWER_W}px)` }}
          className="fixed inset-y-0 right-0 z-50 flex flex-col border-l border-ink-600 bg-ink-900 shadow-2xl shadow-black"
          initial={{ x: '100%' }} animate={{ x: 0 }} exit={{ x: '100%' }} transition={DRAWER_SPRING}
        >
          <div className="flex h-[57px] shrink-0 items-center justify-between border-b border-ink-700 px-4">   {/* = page header: h-14 + 1px border */}
            <div>
              <h2 className="text-sm font-semibold text-lab-400">Live activity</h2>
              <p className="text-[11px] text-zinc-500">
                {conn === 'open' ? 'Connected to live events' : conn === 'connecting' ? 'Connecting…' : 'Disconnected, retrying…'}
              </p>
            </div>
            <div className="flex items-center gap-1">
              <button onClick={() => setHidden(new Set(jobs.filter((j) => !isActive(j)).map((j) => j.id)))}
                title="Clear finished jobs" className="rounded-md p-1.5 text-zinc-400 hover:text-zinc-100"><Trash2 className="size-4" /></button>
              <button onClick={onClose} title="Close (Esc)" className="rounded-md p-1.5 text-zinc-400 hover:text-zinc-100" aria-label="Close">
                <X className="size-4" />
              </button>
            </div>
          </div>

          <ul className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4">
            {shown.length === 0 && <li className="py-10 text-center text-sm text-zinc-500">No live jobs yet.</li>}
            {shown.map((j) => <JobCard key={j.id} job={j} />)}
          </ul>

          <div className="shrink-0 border-t border-ink-700 px-4 py-2">
            <button onClick={() => setTestsOpen((v) => !v)} aria-expanded={testsOpen}
              className="flex w-full items-center justify-between py-1 text-[11px] text-zinc-500 hover:text-lab-400">
              <span className="flex items-center gap-1.5"><FlaskConical className="size-3.5" /> Engine self-test (no hardware)</span>
              <ChevronUp className={`size-3.5 transition ${testsOpen ? '' : 'rotate-180'}`} />
            </button>
            <AnimatePresence initial={false}>
              {testsOpen && (
                <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }}
                  className="overflow-hidden">
                  <div className="space-y-2 pb-1 pt-1.5">
                    {err && <ErrorCard title="Could not start" message={err} />}
                    <div className="flex flex-wrap gap-2">
                      {(['sim', 'board'] as const).map((lane) => (
                        <button key={lane} onClick={() => selftest(lane)}
                          className="rounded-md border border-ink-600 px-2.5 py-1 text-xs text-zinc-300 hover:border-lab-700 hover:text-lab-300">{lane} lane</button>
                      ))}
                      <button onClick={() => selftest('sim', true)}
                        className="rounded-md border border-ink-600 px-2.5 py-1 text-xs text-zinc-300 hover:border-err-400/60 hover:text-err-400">failing job</button>
                    </div>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </motion.aside>
      )}
    </AnimatePresence>,
    document.body,
  )
}
