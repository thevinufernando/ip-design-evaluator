import { AnimatePresence, motion } from 'motion/react'
import { Ban, Check, ChevronDown, CircleDot, Clock, Cpu, Loader2, RotateCw, Settings2, Terminal, Waves, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { toErrorInfo } from '../lib/api'
import { useEnv } from '../lib/env'
import { useJobs, isActive, type Job, type JobStep } from '../lib/jobs'
import ErrorCard from './ErrorCard'

const STATE_STYLE: Record<Job['state'], string> = {
  queued: 'text-zinc-400 border-zinc-600',
  running: 'text-lab-400 border-lab-700',
  done: 'text-lab-500 border-lab-700/60',
  failed: 'text-err-400 border-err-400/50',
  cancelled: 'text-warn-400 border-warn-400/50',
}

function elapsed(j: Job, now: number) {
  if (!j.started) return ''
  const s = ((j.finished ?? now / 1000) - j.started)
  return s < 60 ? `${s.toFixed(1)} s` : `${Math.floor(s / 60)} min ${Math.round(s % 60)} s`
}

function StepDot({ s }: { s: JobStep }) {
  const base = 'flex size-5 items-center justify-center rounded-full border'
  if (s.state === 'done') return <span className={`${base} border-lab-600 bg-lab-600/20`}><Check className="size-3 text-lab-400" /></span>
  if (s.state === 'running') return (
    <span className={`${base} relative border-lab-500`}>
      <span className="absolute inset-0 animate-ping rounded-full bg-lab-500/30" />
      <CircleDot className="size-3 text-lab-400" />
    </span>
  )
  if (s.state === 'failed') return <span className={`${base} border-err-400 bg-err-400/20`}><X className="size-3 text-err-400" /></span>
  if (s.state === 'cancelled') return <span className={`${base} border-warn-400`}><Ban className="size-3 text-warn-400" /></span>
  return <span className={`${base} border-ink-500`} />
}

export default function JobCard({ job, defaultOpen = false, onRetried }: { job: Job; defaultOpen?: boolean; onRetried?: (id: string) => void }) {
  const { cancel, retry, logs, loadLogs } = useJobs()
  const { setEnvOpen } = useEnv()
  const [retryErr, setRetryErr] = useState<string | null>(null)
  const doRetry = async () => {
    setRetryErr(null)
    try {
      const j = await retry(job.id)
      onRetried?.(j.id)
    } catch (e) {
      setRetryErr(toErrorInfo(e).message)
    }
  }
  const [showLog, setShowLog] = useState(defaultOpen)
  const [now, setNow] = useState(() => Date.now())
  const logRef = useRef<HTMLPreElement>(null)
  const lines = logs[job.id]
  const active = isActive(job)

  useEffect(() => {
    if (!active) return
    const t = window.setInterval(() => setNow(Date.now()), 250)
    return () => window.clearInterval(t)
  }, [active])

  useEffect(() => {
    if (showLog && !lines && job.n_logs) loadLogs(job.id).catch(() => undefined)
  }, [showLog, lines, job.id, job.n_logs, loadLogs])

  useEffect(() => {
    const el = logRef.current
    if (el) el.scrollTop = el.scrollHeight
  }, [lines, showLog])

  return (
    <motion.li layout initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}
      className="rounded-lg border border-ink-600 bg-ink-800/70 p-3">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            {job.lane === 'board' ? <Cpu className="size-4 text-lab-500" /> : <Waves className="size-4 text-mint-400" />}
            <span className="truncate text-sm font-medium text-zinc-100">{job.title}</span>
          </div>
          <div className="mt-1 flex items-center gap-2 text-[11px] text-zinc-500">
            <span className={`rounded border px-1.5 py-px uppercase tracking-wide ${STATE_STYLE[job.state]}`}>
              {job.state === 'running' && <Loader2 className="-mt-px mr-1 inline size-3 animate-spin" />}
              {job.state}
            </span>
            {(job.result as { mock?: boolean } | null)?.mock
              ? <span className="rounded border border-warn-400/70 text-warn-400 px-1.5 py-px font-semibold">MOCK</span>
              : <span className="rounded border border-lab-700/60 px-1.5 py-px font-semibold text-lab-400">LIVE</span>}
            {job.started && <span className="flex items-center gap-1"><Clock className="size-3" />{elapsed(job, now)}</span>}
          </div>
        </div>
        {active && (
          <button onClick={() => cancel(job.id)} title="Cancel"
            className="flex items-center gap-1 rounded-md border border-ink-600 px-2 py-1 text-xs text-zinc-300 hover:border-err-400/60 hover:text-err-400">
            <Ban className="size-3.5" /> Cancel
          </button>
        )}
      </div>

      {/* progress */}
      <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-ink-700">
        <motion.div
          className={`h-full rounded-full ${job.state === 'failed' ? 'bg-err-400' : job.state === 'cancelled' ? 'bg-warn-400' : 'bg-gradient-to-r from-lab-700 via-lab-500 to-lab-300'}`}
          animate={{ width: `${Math.round((job.state === 'done' ? 1 : job.progress) * 100)}%` }}
          transition={{ ease: 'easeOut', duration: 0.3 }}
        />
      </div>
      <div className="mt-1 truncate text-xs text-zinc-400">{job.message}</div>

      {/* step timeline */}
      {job.steps.length > 0 && (
        <ol className="mt-3 flex flex-wrap items-center gap-x-1 gap-y-2">
          {job.steps.map((s, i) => (
            <li key={s.name + i} className="flex items-center gap-1">
              <StepDot s={s} />
              <span className={`text-[11px] ${s.state === 'running' ? 'text-lab-300' : s.state === 'pending' ? 'text-zinc-500' : 'text-zinc-300'}`}>{s.name}</span>
              {i < job.steps.length - 1 && <span className="mx-1 h-px w-4 bg-ink-500" />}
            </li>
          ))}
        </ol>
      )}

      {job.error && (
        <div className="mt-3">
          <ErrorCard error={job.error} actions={[
            { label: 'Retry', onClick: doRetry, icon: <RotateCw className="size-3.5" /> },
            ...(['board', 'tools', 'licence'].includes(job.error.category ?? '')
              ? [{ label: 'Open environment', onClick: () => setEnvOpen(true), icon: <Settings2 className="size-3.5" /> }] : []),
          ]} />
          {retryErr && <p className="mt-1 text-xs text-err-400">Retry not possible: {retryErr}</p>}
        </div>
      )}
      {job.state === 'cancelled' && (
        <button onClick={doRetry} className="mt-3 flex items-center gap-1.5 rounded-md border border-ink-600 px-2.5 py-1 text-xs text-zinc-300 hover:border-lab-600 hover:text-lab-300">
          <RotateCw className="size-3.5" /> Run again
        </button>
      )}

      <button onClick={() => setShowLog((v) => !v)}
        className="mt-3 flex items-center gap-1 text-[11px] text-zinc-500 hover:text-lab-400">
        <Terminal className="size-3.5" /> Log ({lines?.length ?? job.n_logs})
        <ChevronDown className={`size-3.5 transition ${showLog ? 'rotate-180' : ''}`} />
      </button>
      <AnimatePresence>
        {showLog && (
          <motion.pre ref={logRef} initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }}
            className="mt-2 max-h-48 overflow-auto rounded-md bg-ink-950 p-2 font-mono text-[11px] leading-relaxed text-lab-300/90">
            {(lines ?? []).join('\n') || '(no output)'}
          </motion.pre>
        )}
      </AnimatePresence>
    </motion.li>
  )
}
