import { AnimatePresence, motion } from 'motion/react'
import { CheckCircle2, Clock, Loader2, RotateCcw, Trophy, XCircle } from 'lucide-react'
import { useMemo, useState } from 'react'
import type { Job } from '../../lib/jobs'
import type { BoardResult, NiosResult, SimResult } from '../../lib/live'
import { blockOp } from '../../lib/blockOps'
import type { RaceLane, RacePlan } from '../../lib/race'
import CountUp from './CountUp'

/** One lane of the race after its jobs reported back. */
interface LaneState {
  lane: RaceLane
  value: number | null              // cycles at 50 MHz shown on the bar
  source: 'live-board' | 'live-sim' | 'live-nios' | 'stored' | null
  note: string                      // where the value comes from
  pending: boolean
  running: boolean                  // at least one of its jobs is executing (not just queued)
  failed: string | null
  board?: { job: Job | null; result: BoardResult | null }
  sim?: { job: Job | null; result: SimResult | null }
  correct: boolean | null
  mock?: boolean                   // the value comes from an emulated board / Nios run
}

const MEDAL = ['text-[#f5c542]', 'text-zinc-300', 'text-[#cd8a4a]']

function fmtTime(cycles: number, mhz: number): string {
  const ns = (cycles * 1000) / mhz
  return ns < 1000 ? `${ns.toLocaleString(undefined, { maximumFractionDigits: 0 })} ns` : `${(ns / 1000).toLocaleString(undefined, { maximumFractionDigits: 1 })} µs`
}

/** 'W×W' for scalar blocks, 'N×N×W' for matrices. */
const cfg = (l: { width: number; n?: number }) => (l.n ? `${l.n}×${l.n}×${l.width}` : `${l.width}×${l.width}`)

function laneState(lane: RaceLane, ids: Record<string, string>, byId: Map<string, Job>): LaneState {
  const get = (t: string) => (ids[`${lane.design}:${t}`] ? byId.get(ids[`${lane.design}:${t}`]) ?? null : null)
  const st: LaneState = { lane, value: null, source: null, note: '', pending: false, running: false, failed: null, correct: null }
  if (lane.kind === 'sw') {
    const job = ids.nios ? byId.get(ids.nios) ?? null : null
    if (!job || job.state === 'queued' || job.state === 'running') return { ...st, pending: true, running: job?.state === 'running' }
    if (job.state !== 'done') return { ...st, failed: job.error?.title ?? job.state }
    const r = (job.result as unknown as NiosResult).routines.find((x) => x.name === lane.routine)
    if (!r) return { ...st, failed: 'no result' }
    return { ...st, value: r.net_cycles[0], source: 'live-nios', note: `${r.name}() on the Nios V/m`, correct: r.match, mock: !!(job.result as { mock?: boolean }).mock }
  }
  const bj = get('board')
  const sj = get('sim')
  st.board = lane.targets.board ? { job: bj, result: bj?.state === 'done' ? (bj.result as unknown as BoardResult) : null } : undefined
  st.sim = lane.targets.sim ? { job: sj, result: sj?.state === 'done' ? (sj.result as unknown as SimResult) : null } : undefined
  const active = [bj, sj].some((j) => j && (j.state === 'queued' || j.state === 'running'))
  const checks = [st.board?.result?.all_correct, st.sim?.result?.match].filter((x) => x !== undefined) as boolean[]
  st.correct = checks.length ? checks.every(Boolean) : null
  // the board was asked for but cannot give a value: no build fits, or its run failed / was cancelled
  const boardBlocked = !!lane.targets.board && (!lane.targets.board.ok || bj?.state === 'failed' || bj?.state === 'cancelled')
  if (st.board?.result) {
    const b = st.board.result
    st.value = b.latency_cycles
    st.source = 'live-board'
    st.mock = !!(b as { mock?: boolean }).mock
    st.note = `${b.build.name}${!lane.n && (b.build.wa !== lane.width || b.build.wb !== lane.width) ? ` (${b.build.wa}×${b.build.wb} build)` : ''}`
  } else if ((!lane.targets.board || boardBlocked) && st.sim?.result?.latency_cycles != null) {
    st.value = st.sim.result.latency_cycles                          // sequential: clock cycles counted in the simulation
    st.source = 'live-sim'
    st.note = `cycles in the RTL simulation (${cfg(lane)})`
  } else if (lane.stored?.board_latency_cycles != null) {
    // No live cycle count for this lane. Show the stored board latency at the operand width, marked STORED:
    //  - the board cannot run it for these operands (no build fits) or its board run failed, or
    //  - only the simulator ran a combinational design: zero-delay RTL has no clock, so no cycles to count
    const combSimOnly = !lane.targets.board && lane.kind === 'comb' && !!lane.targets.sim
    if (boardBlocked || (combSimOnly && (st.sim?.result || (sj && sj.state !== 'queued' && sj.state !== 'running')))) {
      st.value = lane.stored.board_latency_cycles
      st.source = 'stored'
      const how = lane.stored.board_source === 'formula' ? 'derived from the latency formula' : 'measured on the board'
      st.note = combSimOnly
        ? `combinational: no clock in the RTL simulation · stored ${cfg(lane)} latency, ${how}`
        : `stored ${cfg(lane)} latency, ${how}`
    }
  }
  if (bj && bj.state === 'failed') st.failed = bj.error?.title ?? 'failed'
  const notYetSubmitted = (!!lane.targets.board?.ok && !ids[`${lane.design}:board`]) || (!!lane.targets.sim?.ok && !ids[`${lane.design}:sim`])
  st.pending = active || notYetSubmitted
  st.running = [bj, sj].some((j) => j?.state === 'running')
  return st
}

export default function RaceView({ plan, ids, jobs }: { plan: RacePlan; ids: Record<string, string>; jobs: Job[] }) {
  const [replay, setReplay] = useState(0)
  const byId = useMemo(() => new Map(jobs.map((j) => [j.id, j])), [jobs])
  const states = plan.lanes.map((l) => laneState(l, ids, byId))
  const values = states.map((s) => s.value).filter((v): v is number => v != null && v > 0)
  const max = Math.max(10, ...values) * 1.15
  const pos = (v: number) => Math.max(0.02, Math.log10(Math.max(1, v)) / Math.log10(max))
  const expected = plan.lanes.reduce((n, l) => n + (l.kind === 'sw' ? 0 : (l.targets.board?.ok ? 1 : 0) + (l.targets.sim?.ok ? 1 : 0)), 0)
    + (plan.lanes.some((l) => l.kind === 'sw') ? 1 : 0)
  const submitted = Object.keys(ids).length
  const allDone = submitted >= expected && states.every((s) => !s.pending)
  const sorted = allDone ? [...states].sort((x, y) => (x.value ?? Infinity) - (y.value ?? Infinity)) : states
  const ranked = sorted.filter((s) => s.value != null)
  const rankOf = (s: LaneState) => (ranked.includes(s) ? ranked.filter((o) => (o.value ?? 0) < (s.value ?? 0)).length : -1)
  const mhz = plan.clock_mhz
  const hwBest = ranked.find((s) => s.lane.kind !== 'sw')
  const hwWinners = hwBest ? ranked.filter((s) => s.lane.kind !== 'sw' && s.value === hwBest.value) : []
  const swBest = ranked.find((s) => s.lane.kind === 'sw')
  const ticks = [1, 10, 100, 1000, 10000, 100000].filter((t) => t <= max)
  const op = blockOp(plan.block)

  return (
    <div className="rounded-xl border border-ink-600 bg-ink-900/50 p-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-xs text-zinc-400">
        <span>
          Latency of <span className="font-mono text-zinc-200">{plan.n ? `A × B (${plan.n}×${plan.n} matrices)` : `${plan.a} ${plan.symbol ?? op.symbol} ${plan.b}`}</span> in clock cycles at {mhz} MHz
          <span className="text-zinc-600"> · log scale · {plan.width}-bit {plan.n ? 'elements' : ''} {plan.signed ? 'signed' : 'unsigned'}</span>
        </span>
        <button onClick={() => setReplay((r) => r + 1)} disabled={!allDone}
          className="flex items-center gap-1.5 rounded-md border border-ink-600 px-2 py-1 text-zinc-300 hover:border-lab-600 hover:text-lab-300 disabled:opacity-40">
          <RotateCcw className="size-3.5" /> Replay race
        </button>
      </div>

      <div className="grid grid-cols-[2rem_minmax(9rem,13rem)_1fr_minmax(10rem,15rem)] items-center gap-x-3 text-[10px] uppercase tracking-wider text-zinc-600">
        <span /><span>design</span>
        <div className="relative h-4">
          {ticks.map((t) => (
            <span key={t} className="absolute -translate-x-1/2 font-mono normal-case" style={{ left: `${pos(t) * 100}%` }}>{t.toLocaleString()}</span>
          ))}
        </div>
        <span>checks · source</span>
      </div>

      <motion.ul layout className="mt-1 space-y-1.5">
        <AnimatePresence initial={false}>
          {sorted.map((s) => {
            const rank = rankOf(s)
            const x = s.value != null ? pos(s.value) : 0
            const stored = s.lane.stored?.board_latency_cycles
            return (
              <motion.li layout key={`${s.lane.design}:${s.lane.routine ?? ''}`} transition={{ type: 'spring', damping: 30, stiffness: 300 }}
                className="grid grid-cols-[2rem_minmax(9rem,13rem)_1fr_minmax(10rem,15rem)] items-center gap-x-3 rounded-lg bg-ink-800/40 px-1 py-1.5">
                <span className="flex justify-center">
                  {allDone && rank >= 0 && rank < 3 ? <Trophy className={`size-4 ${MEDAL[rank]}`} />
                    : allDone && rank >= 0 ? <span className="font-mono text-xs text-zinc-500">{rank + 1}</span> : null}
                </span>
                <span className="flex min-w-0 items-center gap-2 text-sm text-zinc-200" title={s.lane.label}>
                  <span className="size-2.5 shrink-0 rounded-full" style={{ background: s.lane.kind === 'sw' ? '#d4d4d8' : s.lane.color }} />
                  <span className="truncate">{s.lane.label}</span>
                </span>
                <div className="relative h-7 rounded-md bg-ink-950/70">
                  {stored != null && s.source !== 'stored' && (
                    <span title={`stored at ${cfg(s.lane)}: ${stored} cycles (${s.lane.stored?.board_source === 'formula' ? 'derived' : 'measured'})`}
                      className="absolute inset-y-0.5 w-0.5 rounded bg-zinc-400/70" style={{ left: `${pos(stored) * 100}%` }} />
                  )}
                  {s.value != null && (
                    <motion.div key={replay}
                      className={`absolute inset-y-1 left-0 rounded ${s.source === 'stored' ? 'border border-dashed' : ''}`}
                      style={s.source === 'stored'
                        ? { borderColor: `${s.lane.color}cc`, background: `repeating-linear-gradient(135deg, ${s.lane.color}26 0 6px, transparent 6px 12px)` }
                        : { background: `linear-gradient(90deg, ${s.lane.kind === 'sw' ? '#52525b' : s.lane.color}55, ${s.lane.kind === 'sw' ? '#d4d4d8' : s.lane.color})` }}
                      initial={{ width: 0 }} animate={{ width: `${x * 100}%` }}
                      transition={{ duration: 0.35 + 1.8 * x, ease: 'easeOut' }} />
                  )}
                  <div className="absolute inset-0 flex items-center px-2 font-mono text-xs">   {/* status text; the value label is positioned after the bar */}
                    {s.pending && s.value == null && (s.running
                      ? <span className="flex items-center gap-1.5 text-lab-300"><Loader2 className="size-3.5 animate-spin" /> running…</span>
                      : <span className="flex items-center gap-1.5 text-zinc-600"><Clock className="size-3.5" /> queued</span>)}
                    {!s.pending && s.failed && s.value == null && <span className="text-err-400">{s.failed}</span>}
                    {s.value != null && (
                      <motion.span key={`t${replay}`} initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.15 }}
                        className="absolute top-1/2 -translate-y-1/2 whitespace-nowrap rounded bg-ink-950/80 px-1.5 text-zinc-100"
                        style={{ left: `calc(${Math.min(x, 0.7) * 100}% + 0.4rem)` }}>
                        <CountUp key={replay} value={s.value} duration={0.35 + 1.8 * x} /> cyc
                        <span className="text-zinc-500"> · {fmtTime(s.value, mhz)}</span>
                      </motion.span>
                    )}
                  </div>
                </div>
                <span className="flex min-w-0 items-center gap-1.5 text-[11px]" title={s.note}>
                  {s.correct === true && <CheckCircle2 className="size-3.5 shrink-0 text-lab-400" />}
                  {s.correct === false && <XCircle className="size-3.5 shrink-0 text-err-400" />}
                  {s.source === 'stored'
                    ? <span className="rounded border border-zinc-600 px-1 text-[9px] font-semibold text-zinc-400">STORED</span>
                    : s.source && (s.mock ? <span className="rounded border border-warn-400/70 text-warn-400 px-1 text-[9px] font-semibold" title="emulated (mock-board mode)">MOCK</span>
                      : <span className="rounded border border-lab-700/60 px-1 text-[9px] font-semibold text-lab-400">LIVE</span>)}
                  <span className="truncate text-zinc-500">{s.note}</span>
                  {s.sim?.result && (
                    <span className="shrink-0 text-mint-400" title={`Questa at ${cfg(s.lane)}: ${op.result} correct${s.sim.result.latency_cycles != null ? `, ${s.sim.result.latency_cycles} cycles` : ''}`}>
                      sim ✓{s.sim.result.latency_cycles != null && s.source === 'live-board' && s.sim.result.latency_cycles !== s.value ? ` ${s.sim.result.latency_cycles} cyc` : ''}
                    </span>
                  )}
                  {s.sim?.job && s.sim.job.state === 'failed' && <span className="shrink-0 text-err-400" title={s.sim.job.error?.message}>sim ✗</span>}
                </span>
              </motion.li>
            )
          })}
        </AnimatePresence>
      </motion.ul>

      {allDone && hwBest && (
        <motion.div initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 1.2 }}
          className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-1 rounded-lg border border-lab-700/40 bg-lab-500/5 px-3 py-2 text-sm text-zinc-300">
          <span className="flex items-center gap-1.5"><Trophy className={`size-4 ${MEDAL[0]}`} /> Fastest:{' '}
            <b className="text-lab-300">{hwWinners.map((w) => w.lane.label + (w.source === 'stored' ? ' (stored)' : '')).join(', ')}</b>
            {' '}· {hwBest.value} cycles ({fmtTime(hwBest.value!, mhz)})</span>
          {swBest && <span className="flex items-center gap-1.5"><Clock className="size-4 text-zinc-400" />
            {swBest.lane.label}: {swBest.value!.toLocaleString()} cycles → hardware is <b className="text-lab-300">{Math.round(swBest.value! / hwBest.value!).toLocaleString()}×</b> faster</span>}
        </motion.div>
      )}
      <p className="mt-3 text-[11px] text-zinc-600">
        {plan.n ? <>Bars: live latency on the board (first k-slice in → last row of C) or net cycles on the Nios V (software). The grey tick is the
        stored value at {plan.n}×{plan.n}×{plan.width}; a dashed bar is a design that cannot run live for these matrices, shown with its stored value;
        designs without a board build (pipeline-depth variants) race on the simulator's cycle count.</> : <>
        Bars: live latency on the board (hardware) or net cycles on the Nios V (software). The grey tick is the stored value at
        {' '}{plan.width} bits; a dashed bar is a design that cannot run live for these operands, shown with its stored value.
        Without the board, a combinational design has no clock in the RTL simulation: its lane shows the stored board latency
        (STORED) and “sim ✓” confirms the simulated {op.result}. A sequential design measured on a wider board build needs more cycles than at {plan.width} bits: its
        {' '}{plan.width}×{plan.width} cycle count from the simulator is shown next to it (“sim ✓ N cyc”).</>}
      </p>
    </div>
  )
}
