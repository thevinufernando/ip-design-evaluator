import { motion } from 'motion/react'
import { BadgeCheck, CheckCircle2, Cpu, History, MemoryStick, XCircle } from 'lucide-react'
import { useState } from 'react'
import { blockOp, expectedText } from '../../lib/blockOps'
import { fmt, groupDigits, type NiosResult, type NiosRoutineResult } from '../../lib/live'
import CountUp from '../compare/CountUp'
import { OperandBlock, RadixToggle, type Radix } from './parts'

/** Where the live count sits in the stored min..max range of the routine (48 stored vectors). */
function RangeBar({ r }: { r: NiosRoutineResult }) {
  const s = r.stored
  if (!s) return null
  const lo = Math.min(s.net_min, r.net_min)
  const hi = Math.max(s.net_max, r.net_max)
  const pos = (v: number) => `${hi === lo ? 50 : ((v - lo) / (hi - lo)) * 100}%`
  return (
    <div className="mt-3">
      <div className="relative h-2 rounded-full bg-ink-700">
        <div className="absolute inset-y-0 rounded-full bg-lab-700/40" style={{ left: pos(s.net_min), right: `calc(100% - ${pos(s.net_max)})` }} />
        <div className="absolute -top-0.5 h-3 w-px bg-zinc-400" style={{ left: pos(s.net_mean) }} title={`stored mean ${s.net_mean}`} />
        <motion.div className="absolute -top-1 size-4 -translate-x-1/2 rounded-full border-2 border-ink-900 bg-lab-400 shadow-[0_0_10px] shadow-lab-400/70"
          initial={{ left: pos(s.net_mean), opacity: 0 }} animate={{ left: pos(r.net_cycles[0]), opacity: 1 }} transition={{ duration: 0.6, ease: 'easeOut' }} />
      </div>
      <div className="mt-1.5 flex justify-between font-mono text-[10px] text-zinc-500">
        <span>stored min {fmt(s.net_min)}</span><span>mean {fmt(s.net_mean, 1)}</span><span>max {fmt(s.net_max)}</span>
      </div>
    </div>
  )
}

function RoutineCard({ r, primary, hwCycles }: { r: NiosRoutineResult; primary: boolean; hwCycles: number | null }) {
  const net = r.net_cycles[0]
  return (
    <div className={`rounded-lg border p-4 ${primary ? 'border-lab-700/60 bg-ink-900/70' : 'border-ink-600 bg-ink-900/50'}`}>
      <div className="flex items-center justify-between gap-2">
        <div>
          <div className="text-sm font-medium text-zinc-100">{r.label}</div>
          <div className="font-mono text-[11px] text-zinc-500">{r.name}(){primary && ' · primary reference'}</div>
        </div>
        {r.match ? <CheckCircle2 className="size-4 text-lab-400" /> : <XCircle className="size-4 text-err-400" />}
      </div>
      <div className="mt-3 flex items-baseline gap-2">
        <CountUp value={net} duration={1.2} className="font-mono text-3xl text-lab-300" />
        <span className="text-xs text-zinc-500">cycles · {fmt(r.time_us, 2)} µs at 50 MHz</span>
      </div>
      <div className="mt-1 text-[11px] text-zinc-500">
        {r.deterministic ? `${r.net_cycles.length}/${r.net_cycles.length} timed calls identical` : `range ${r.net_min}–${r.net_max} over ${r.net_cycles.length} calls`}
        {hwCycles != null && <> · <span className="text-warn-400">{fmt(net / hwCycles, 0)}×</span> the fastest hardware</>}
      </div>
      <RangeBar r={r} />
      {r.stored_same_vector && (
        <div className={`mt-3 flex items-center gap-1.5 rounded-md px-2 py-1 text-[11px] ${r.stored_same_vector.equal ? 'bg-lab-500/10 text-lab-300' : 'bg-warn-400/10 text-warn-400'}`}>
          <History className="size-3.5" />
          Same operands in the stored baseline ({r.stored_same_vector.kind} #{r.stored_same_vector.idx}): {r.stored_same_vector.net_cycles.toLocaleString()} cycles
          {r.stored_same_vector.equal ? ' · identical' : ' · differs'}
        </div>
      )}
    </div>
  )
}

export default function NiosResultCard({ r }: { r: NiosResult }) {
  const [radix, setRadix] = useState<Radix>('dec')
  const hw = r.hardware_reference
  const [primary, second] = r.routines
  const op = blockOp(r.block)
  return (
    <motion.div initial={{ opacity: 0, y: 10, scale: 0.99 }} animate={{ opacity: 1, y: 0, scale: 1 }} transition={{ duration: 0.3 }}
      className="rounded-xl border border-ink-600 bg-ink-800/60 p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <MemoryStick className="size-4 text-moss-400" />
          <span className="font-medium text-zinc-100">Nios V/m software</span>
          <span className={`rounded border px-1.5 py-px text-[10px] font-semibold ${r.mock ? 'border-warn-400/70 text-warn-400' : 'border-moss-400/60 text-moss-400'}`} title={r.mock ? 'Emulated run (mock-board mode): exact result, stored cycles' : undefined}>{r.mock ? 'MOCK · NIOS V' : 'LIVE · NIOS V'}</span>
          <span className="font-mono text-[11px] text-zinc-500">{r.width}-bit {r.signed ? 'signed' : 'unsigned'} · RV32I, no {op.noInstr} instruction · {fmt(r.clk_mhz, 0)} MHz</span>
        </div>
        <RadixToggle radix={radix} onChange={setRadix} />
      </div>

      <OperandBlock a={r.operands.a} b={r.operands.b} result={primary} op={op} radix={radix} special={r.special} source={r.mock ? 'emulated (mock board, stored cycles)' : 'computed by the Nios V and read from its RAM'} />

      <div className={`mt-4 flex items-center gap-2 rounded-lg px-3 py-2 text-sm ${r.all_correct ? 'bg-lab-500/10 text-lab-300' : 'bg-err-400/10 text-err-400'}`}>
        {r.all_correct ? <CheckCircle2 className="size-4" /> : <XCircle className="size-4" />}
        {r.all_correct ? `Both routines match the exact ${op.result} computed by Python`
          : `MISMATCH: expected ${expectedText(r.expected, groupDigits)}`}
      </div>

      <div className="mt-4 grid gap-3 md:grid-cols-2">
        <RoutineCard r={primary} primary hwCycles={hw?.board_latency_cycles ?? null} />
        {second && <RoutineCard r={second} primary={false} hwCycles={hw?.board_latency_cycles ?? null} />}
      </div>

      {hw && (
        <div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-zinc-400">
          <Cpu className="size-3.5 text-lab-500" />
          Fastest hardware measured at {hw.width} bits (stored): <span className="text-zinc-200">{hw.label}</span>
          <span className="font-mono text-lab-300">· {hw.board_latency_cycles} cycles</span> on the board
          {hw.board_source === 'formula' && <span className="rounded border border-warn-400/50 px-1 text-[10px] text-warn-400">derived from the latency formula, not run on the board</span>}
        </div>
      )}

      <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-zinc-500">
        <span>calibration (call + counter overhead): {r.calibration.median} cycles{r.calibration.stored != null && ` (stored ${r.calibration.stored})`}, subtracted</span>
        {r.program.identical_to_baseline && <span className="flex items-center gap-1 text-lab-400/80"><BadgeCheck className="size-3" />routines identical to the baseline build</span>}
        <span>{r.timing.programmed ? `programmed in ${fmt(r.timing.program_s)} s` : 'Nios system already loaded'}</span>
        <span>{r.timing.build_cached ? 'program up to date' : `program built in ${fmt(r.timing.build_s, 1)} s`}</span>
        {r.timing.gdb_s != null && <span>debugger session {fmt(r.timing.gdb_s, 1)} s</span>}
      </div>
    </motion.div>
  )
}
