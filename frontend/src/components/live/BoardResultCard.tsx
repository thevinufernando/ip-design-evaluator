import { motion } from 'motion/react'
import { CheckCircle2, Cpu, Gauge, History, Timer, XCircle, Zap } from 'lucide-react'
import { useState } from 'react'
import { blockOp, expectedText } from '../../lib/blockOps'
import { fmt, groupDigits, type BoardResult } from '../../lib/live'
import CountUp from '../compare/CountUp'
import { OperandBlock, RadixToggle, Tile, type Radix } from './parts'

export default function BoardResultCard({ r }: { r: BoardResult }) {
  const [radix, setRadix] = useState<Radix>('dec')
  const b = r.build
  const sign = (s: boolean) => (s ? 'signed' : 'unsigned')
  const op = blockOp(r.block)
  return (
    <motion.div initial={{ opacity: 0, y: 10, scale: 0.99 }} animate={{ opacity: 1, y: 0, scale: 1 }} transition={{ duration: 0.3 }}
      className="rounded-xl border border-ink-600 bg-ink-800/60 p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="size-2.5 rounded-full" style={{ background: r.color }} />
          <span className="font-medium text-zinc-100">{r.label}</span>
          <span className={`rounded border px-1.5 py-px text-[10px] font-semibold ${r.mock ? 'border-warn-400/70 text-warn-400' : 'border-lab-700/60 text-lab-400'}`} title={r.mock ? 'Emulated run (mock-board mode): exact result, stored timing' : undefined}>{r.mock ? 'MOCK · BOARD' : 'LIVE · BOARD'}</span>
          <span className="font-mono text-[11px] text-zinc-500">{b.name}.sof · {b.wa}{op.id === 'divider' ? ' / ' : '×'}{b.wb} · {op.sharedSign ? sign(b.a_signed) : `A ${sign(b.a_signed)}, B ${sign(b.b_signed)}`}</span>
        </div>
        <RadixToggle radix={radix} onChange={setRadix} />
      </div>

      <OperandBlock a={r.operands.a} b={r.operands.b} result={r} op={op} radix={radix} special={r.special} source={r.mock ? 'emulated (mock board, stored timing)' : 'read back from the FPGA'} />

      <div className={`mt-4 flex items-center gap-2 rounded-lg px-3 py-2 text-sm ${r.all_correct ? 'bg-lab-500/10 text-lab-300' : 'bg-err-400/10 text-err-400'}`}>
        {r.all_correct ? <CheckCircle2 className="size-4" /> : <XCircle className="size-4" />}
        {r.match ? `Matches the exact ${op.result} computed by Python` : `MISMATCH: expected ${expectedText(r.expected, groupDigits)}`}
        {r.burst && <span className="text-zinc-400">· burst: {r.burst.checked - r.burst.errors}/{r.burst.checked} vectors correct</span>}
        {(r.status_flags.timeout || r.status_flags.spurious) && <span className="text-err-400">· bench flags: {r.status_flags.timeout ? 'timeout ' : ''}{r.status_flags.spurious ? 'spurious' : ''}</span>}
      </div>

      <div className="mt-4 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Tile icon={<Timer className="size-3.5" />} label="Latency" value={<><CountUp value={r.latency_cycles} duration={0.6} /> cyc</>}
          sub={`${fmt(r.latency_ns, 0)} ns at ${fmt(r.clk_mhz, 0)} MHz`} />
        <Tile icon={<Gauge className="size-3.5" />} label="Initiation interval" value={r.burst?.ii_cycles != null ? `${fmt(r.burst.ii_cycles)} cyc` : '—'}
          sub={r.burst ? `${r.burst.n} back-to-back vectors` : 'burst not run'} />
        <Tile icon={<Zap className="size-3.5" />} label="Throughput" value={r.burst?.throughput_mops != null ? `${fmt(r.burst.throughput_mops, 3)}` : '—'}
          sub={`million ${op.ops}/s on the board`} />
        <Tile icon={<History className="size-3.5" />} label="Stored measurement"
          value={r.stored ? <span className={r.agrees_with_stored ? 'text-lab-300' : 'text-warn-400'}>{r.agrees_with_stored ? 'agrees' : 'differs'}</span> : 'none'}
          sub={r.stored ? `L ${r.stored.latency_cycles} · II ${r.stored.ii_cycles} · ${r.stored.vectors_checked.toLocaleString()} vectors (${r.stored.timestamp.slice(0, 10)})` : 'no stored board run for this build'} />
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-zinc-500">
        <span className="flex items-center gap-1"><Cpu className="size-3" />
          {r.timing.programmed ? `programmed in ${fmt(r.timing.program_s)} s` : 'bitstream already loaded'}</span>
        <span>{r.timing.link_reused ? 'JTAG link reused' : `JTAG link opened in ${fmt(r.timing.link_s)} s`}</span>
        {r.timing.burst_s != null && <span>burst read-back {fmt(r.timing.burst_s)} s</span>}
        <span>DUT variant 0x{Number(r.dut.variant).toString(16).padStart(2, '0')}, bench v{String(r.dut.version)}</span>
      </div>
    </motion.div>
  )
}
