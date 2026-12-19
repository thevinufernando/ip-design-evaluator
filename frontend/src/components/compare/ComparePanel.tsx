import { motion } from 'motion/react'
import { Ban, Cpu, Flag, Loader2, MemoryStick, Waves } from 'lucide-react'
import { useMemo, useState } from 'react'
import { toErrorInfo, type ErrorInfo } from '../../lib/api'
import { blockOp } from '../../lib/blockOps'
import { useEnv } from '../../lib/env'
import { isActive, useJobs } from '../../lib/jobs'
import { useDesigns, usePlan } from '../../lib/live'
import { analyseOperand } from '../../lib/operand'
import { estimateSeconds, type RacePlan, type RaceTarget } from '../../lib/race'
import ErrorCard from '../ErrorCard'
import OperandInput from '../live/OperandInput'
import RaceView from './RaceView'

const TARGETS: { id: RaceTarget; label: string; icon: typeof Cpu; cap: 'board' | 'simulate' | 'nios'; hint: string }[] = [
  { id: 'board', label: 'FPGA board', icon: Cpu, cap: 'board', hint: 'measured latency of each design on the DE0-Nano' },
  { id: 'sim', label: 'Simulator', icon: Waves, cap: 'simulate', hint: 'Questa check of every design (runs alongside the board)' },
  { id: 'nios', label: 'Nios V', icon: MemoryStick, cap: 'nios', hint: 'software: compiler * and hand-written shift-and-add' },
]

/** Compare: the same operands on several designs and targets at once, shown as a race. */
export default function ComparePanel({ block = 'multiplier' }: { block?: string }) {
  const op = blockOp(block)
  const designs = useDesigns(block).filter((d) => d.kind !== 'sw')
  const [a, setA] = useState(op.defaults.a)
  const [b, setB] = useState(op.defaults.b)
  const [picked, setPicked] = useState<Set<string> | null>(op.raceDefault ? new Set(op.raceDefault) : null)   // null = all hardware designs
  const [targets, setTargets] = useState<Set<RaceTarget>>(new Set(['board', 'nios']))
  const [race, setRace] = useState<{ plan: RacePlan; ids: Record<string, string> } | null>(null)
  const [err, setErr] = useState<ErrorInfo | null>(null)
  const { jobs, submit, cancel } = useJobs()
  const { status } = useEnv()

  const sel = picked ?? new Set(designs.map((d) => d.key))
  const ok = analyseOperand(a).ok && analyseOperand(b).ok
  const body = ok && (sel.size || targets.has('nios')) && targets.size
    ? { block, a, b, designs: [...sel], targets: [...targets] } : null
  const { plan, error, loading } = usePlan<RacePlan>('/api/live/race/plan', body)
  const raceJobs = useMemo(() => (race ? Object.values(race.ids).map((id) => jobs.find((j) => j.id === id)).filter(Boolean) : []), [race, jobs])
  const running = raceJobs.some((j) => j && isActive(j))

  const toggle = <T,>(set: Set<T>, v: T) => { const n = new Set(set); if (n.has(v)) n.delete(v); else n.add(v); return n }
  const capState = (t: (typeof TARGETS)[number]) => status?.capabilities[t.cap]?.state

  const start = async () => {
    if (!plan) return
    setErr(null)
    // show the new race at once (lanes 'queued'), filling in job ids as each submit returns
    const ids: Record<string, string> = {}
    setRace({ plan, ids: {} })
    const add = (key: string, id: string) => { ids[key] = id; setRace({ plan, ids: { ...ids } }) }
    const kind = (t: RaceTarget) => plan.jobs?.[t] ?? `${t}.${op.verb}`
    try {
      for (const lane of plan.lanes) {                       // board lane: one design after the other
        if (lane.targets.board?.ok) add(`${lane.design}:board`, (await submit(kind('board'), { design: lane.design, a, b, burst: false })).id)
      }
      if (plan.nios?.ok) add('nios', (await submit(kind('nios'), { a, b })).id)
      for (const lane of plan.lanes) {                       // simulator lane runs in parallel with the board
        if (lane.targets.sim?.ok) add(`${lane.design}:sim`, (await submit(kind('sim'), { design: lane.design, a, b, trace: false })).id)
      }
    } catch (e) {
      setErr(toErrorInfo(e))
    }
  }
  const stopAll = () => raceJobs.forEach((j) => j && isActive(j) && cancel(j.id))

  const blocked = plan?.lanes.filter((l) => Object.values(l.targets).some((t) => t && !t.ok)) ?? []
  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-ink-600 bg-ink-800/40 p-5">
        <div className="grid gap-3 md:grid-cols-2">
          <OperandInput label={`${op.names[0]} (decimal)`} value={a} onChange={setA} />
          <OperandInput label={`${op.names[1]} (decimal)`} value={b} onChange={setB} />
        </div>

        <div className="mt-4">
          <div className="mb-2 flex items-center justify-between text-xs text-zinc-400">
            <span>Designs</span>
            <span className="flex gap-2">
              <button className="text-zinc-500 hover:text-lab-300" onClick={() => setPicked(null)}>all</button>
              {Object.entries(op.kindLabel).map(([k, lbl]) => (
                <button key={k} className="text-zinc-500 hover:text-lab-300" onClick={() => setPicked(new Set(designs.filter((d) => d.kind === k).map((d) => d.key)))}>{lbl}</button>
              ))}
              <button className="text-zinc-500 hover:text-lab-300" onClick={() => setPicked(new Set())}>none</button>
            </span>
          </div>
          <div className="flex flex-wrap gap-2">
            {designs.map((d) => {
              const on = sel.has(d.key)
              return (
                <motion.button key={d.key} whileTap={{ scale: 0.95 }} onClick={() => setPicked(toggle(sel, d.key))} aria-pressed={on}
                  className={`flex items-center gap-2 rounded-full border px-3 py-1 text-xs transition ${on ? 'border-lab-600 bg-lab-500/10 text-zinc-100' : 'border-ink-600 text-zinc-500 hover:text-zinc-300'}`}>
                  <span className="size-2 rounded-full transition" style={{ background: on ? d.color : '#3f3f46' }} />{d.label}
                </motion.button>
              )
            })}
          </div>
        </div>

        <div className="mt-4 flex flex-wrap items-end justify-between gap-3">
          <div>
            <div className="mb-2 text-xs text-zinc-400">Targets</div>
            <div className="flex flex-wrap gap-2">
              {TARGETS.map((t) => {
                if (t.id === 'nios') t = { ...t, hint: `software: ${op.swRoutines}` }
                const on = targets.has(t.id)
                const cs = capState(t)
                const Icon = t.icon
                return (
                  <button key={t.id} onClick={() => setTargets(toggle(targets, t.id))} aria-pressed={on} title={t.hint}
                    className={`flex items-center gap-2 rounded-lg border px-3 py-1.5 text-xs transition ${on ? 'border-lab-600 bg-lab-500/10 text-zinc-100' : 'border-ink-600 text-zinc-500 hover:text-zinc-300'}`}>
                    <Icon className="size-3.5" />{t.label}
                    <span title={cs ?? 'unknown'} className={`size-1.5 rounded-full ${cs === 'ok' || cs === 'warn' ? 'bg-lab-500' : cs === 'blocked' ? 'ring-1 ring-warn-400' : cs === 'error' ? 'bg-err-400' : 'bg-zinc-600'}`} />
                  </button>
                )
              })}
              <button onClick={() => setTargets(new Set(['board', 'sim', 'nios']))} className="rounded-lg border border-ink-600 px-3 py-1.5 text-xs text-zinc-500 hover:text-zinc-300">all</button>
            </div>
          </div>
          <div className="flex items-center gap-3">
            {plan && !running && <span className="text-[11px] text-zinc-500">≈ {Math.max(5, Math.round(estimateSeconds(plan) / 5) * 5)} s</span>}
            {running ? (
              <motion.button whileTap={{ scale: 0.96 }} onClick={stopAll}
                className="flex items-center gap-2 rounded-lg border border-err-400/60 px-4 py-2 text-sm text-err-400 hover:bg-err-400/10">
                <Ban className="size-4" /> Stop race
              </motion.button>
            ) : (
              <motion.button whileTap={{ scale: 0.96 }} onClick={start} disabled={!plan || loading}
                className="flex items-center gap-2 rounded-lg bg-lab-500 px-4 py-2 text-sm font-semibold text-ink-950 shadow-[0_0_20px] shadow-lab-500/30 transition hover:bg-lab-400 disabled:cursor-not-allowed disabled:bg-ink-600 disabled:text-zinc-500 disabled:shadow-none">
                {loading ? <Loader2 className="size-4 animate-spin" /> : <Flag className="size-4" />} Start race
              </motion.button>
            )}
          </div>
        </div>

        {error && <div className="mt-3"><ErrorCard error={error} /></div>}
        {err && <div className="mt-3"><ErrorCard error={err} /></div>}
        {plan && blocked.length > 0 && (
          <div className="mt-3 rounded-lg border border-warn-400/30 bg-warn-400/5 px-3 py-2 text-xs text-zinc-400">
            <span className="text-warn-400">Not live for these operands:</span>{' '}
            {blocked.map((l) => {
              const t = Object.entries(l.targets).find(([, v]) => v && !v.ok)
              return <span key={l.design} className="mr-3" title={t?.[1]?.error?.message}>{l.label} ({t?.[0]}: {t?.[1]?.error?.title})</span>
            })}
            <span className="text-zinc-600">: shown with their stored value.</span>
          </div>
        )}
      </div>

      {race && <RaceView plan={race.plan} ids={race.ids} jobs={jobs} />}
    </div>
  )
}
