import { AnimatePresence, motion } from 'motion/react'
import {
  AlertTriangle, CheckCircle2, CircleDashed, Cpu, FolderGit2, Loader2, MemoryStick, RefreshCw, Waves, X, XCircle,
} from 'lucide-react'
import type { CheckState, EnvCheck } from '../lib/api'
import { useEnv } from '../lib/env'

const DOT: Record<CheckState, string> = {
  ok: 'bg-lab-500 shadow-[0_0_10px_2px] shadow-lab-500/60',
  warn: 'bg-warn-400 shadow-[0_0_10px_2px] shadow-warn-400/50',
  error: 'bg-err-400 shadow-[0_0_10px_2px] shadow-err-400/50',
  checking: 'bg-mint-400 animate-pulse',
  unknown: 'bg-zinc-600',
  blocked: 'bg-transparent ring-2 ring-inset ring-warn-400/80',
}

function StateIcon({ state }: { state: CheckState }) {
  const cls = 'size-4 shrink-0'
  if (state === 'ok') return <CheckCircle2 className={`${cls} text-lab-500`} />
  if (state === 'warn') return <AlertTriangle className={`${cls} text-warn-400`} />
  if (state === 'error') return <XCircle className={`${cls} text-err-400`} />
  if (state === 'checking') return <Loader2 className={`${cls} animate-spin text-mint-400`} />
  if (state === 'blocked') return <CircleDashed className={`${cls} text-warn-400`} />
  return <CircleDashed className={`${cls} text-zinc-500`} />
}

function Light({ label, icon, state, title, compact, onClick }: {
  label: string; icon: React.ReactNode; state: CheckState; title: string; compact: boolean; onClick: () => void
}) {
  return (
    <button
      onClick={onClick}
      title={title}
      className="group flex items-center gap-2 rounded-full border border-ink-600 bg-ink-800/80 px-3 py-1.5 text-xs text-zinc-300 transition hover:border-lab-700 hover:text-lab-300"
    >
      <span className="text-zinc-400 group-hover:text-lab-400">{icon}</span>
      {!compact && <span>{label}</span>}
      <span className={`size-2 rounded-full ${DOT[state]}`} />
    </button>
  )
}

const GROUPS: [string, string][] = [
  ['source', 'Design project'], ['board', 'Board'], ['quartus', 'Quartus'], ['questa', 'Questa'], ['nios', 'Nios V'],
]

/**
 * Header status lights + the Environment panel. The panel is positioned against the header's inner
 * container (the nearest positioned ancestor), right-aligned, so it always stays inside the page area,
 * which App shifts left of the docked activity drawer.
 */
export default function StatusLights({ open, onOpenChange, compact }: {
  open: boolean; onOpenChange: (open: boolean) => void; compact: boolean
}) {
  const { status, error, recheck, rechecking } = useEnv()
  const setOpen = onOpenChange
  const caps = error ? undefined : status?.capabilities          // stale while the backend is down: show offline
  const offline: CheckState = error ? 'unknown' : 'checking'   // backend down: state unknown (the banner says why)
  const tip = (c?: { reasons: string[]; state: CheckState }) =>
    !c ? (error ?? 'connecting…') : c.reasons.length ? c.reasons.join('\n') : c.state === 'ok' ? 'ready' : c.state

  return (
    <>
      <div className="flex items-center gap-2" data-ui="status-lights">
        <Light label="Project" icon={<FolderGit2 className="size-3.5" />} state={caps?.source.state ?? offline}
          title={caps?.source.state === 'ok' ? (status?.checks.find((c) => c.id === 'source')?.detail ?? 'ready') : tip(caps?.source)} compact={compact} onClick={() => setOpen(!open)} />
        <Light label="Simulator" icon={<Waves className="size-3.5" />} state={caps?.simulate.state ?? offline}
          title={tip(caps?.simulate)} compact={compact} onClick={() => setOpen(!open)} />
        <Light label="Board" icon={<Cpu className="size-3.5" />} state={caps?.board.state ?? offline}
          title={tip(caps?.board)} compact={compact} onClick={() => setOpen(!open)} />
        <Light label="Nios V" icon={<MemoryStick className="size-3.5" />} state={caps?.nios.state ?? offline}
          title={tip(caps?.nios)} compact={compact} onClick={() => setOpen(!open)} />
      </div>

      <AnimatePresence>
        {open && (
          <motion.div
            initial={{ opacity: 0, y: -8, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -8, scale: 0.98 }}
            transition={{ duration: 0.18 }}
            data-ui="env-panel"
            className="absolute right-6 top-full z-50 mt-2 w-[min(34rem,calc(100%-3rem))] rounded-xl border border-ink-600 bg-ink-900/95 p-4 shadow-2xl shadow-black backdrop-blur"
          >
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-sm font-semibold text-lab-400">Environment</h2>
              <div className="flex items-center gap-2">
                <button onClick={recheck} disabled={rechecking}
                  className="flex items-center gap-1.5 rounded-md border border-ink-600 px-2 py-1 text-xs text-zinc-300 hover:border-lab-700 hover:text-lab-300 disabled:opacity-50">
                  <RefreshCw className={`size-3.5 ${rechecking ? 'animate-spin' : ''}`} /> Re-check
                </button>
                <button onClick={() => setOpen(false)} className="rounded-md p-1 text-zinc-400 hover:text-zinc-100" aria-label="Close">
                  <X className="size-4" />
                </button>
              </div>
            </div>
            {error && <p className="mb-3 rounded-md bg-err-400/10 px-3 py-2 text-xs text-err-400">Backend unreachable: {error}</p>}
            <div className="max-h-[65vh] space-y-3 overflow-y-auto pr-1">
              {GROUPS.map(([g, title]) => {
                const items = status?.checks.filter((c) => c.group === g) ?? []
                if (!items.length) return null
                return (
                  <section key={g}>
                    <h3 className="mb-1 text-[11px] font-medium uppercase tracking-wider text-zinc-500">{title}</h3>
                    <ul className="space-y-1">{items.map((c) => <CheckRow key={c.id} c={c} />)}</ul>
                  </section>
                )
              })}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  )
}

function CheckRow({ c }: { c: EnvCheck }) {
  return (
    <li className="rounded-md bg-ink-800/70 px-3 py-2">
      <div className="flex items-start gap-2">
        <StateIcon state={c.state} />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-baseline justify-between gap-x-3">
            <span className="text-sm text-zinc-200">{c.label}</span>
            <span className="font-mono text-[11px] text-zinc-400">{c.detail}</span>
          </div>
          {c.hint && <p className="mt-1 text-xs text-warn-400/90">↳ {c.hint}</p>}
        </div>
      </div>
    </li>
  )
}
