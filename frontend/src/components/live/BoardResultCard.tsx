import { motion } from 'motion/react'
import { CheckCircle2, Cpu, Gauge, History, Timer, XCircle, Zap } from 'lucide-react'
import { useState } from 'react'
import { groupDigits, type BoardResult, type Bits } from '../../lib/live'

type Radix = 'dec' | 'hex' | 'bin'

function Num({ bits, radix }: { bits: Bits; radix: Radix }) {
  const text = radix === 'dec' ? groupDigits(bits.value ?? '') : radix === 'hex' ? bits.hex : bits.bin.replace(/(.{8})(?=.)/g, '$1 ')
  return <span className="break-all font-mono">{text}</span>
}

function Tile({ icon, label, value, sub }: { icon: React.ReactNode; label: string; value: React.ReactNode; sub?: React.ReactNode }) {
  return (
    <div className="rounded-lg border border-ink-600 bg-ink-900/60 p-3">
      <div className="flex items-center gap-1.5 text-[11px] uppercase tracking-wider text-zinc-500">{icon}{label}</div>
      <div className="mt-1 font-mono text-lg text-lab-300">{value}</div>
      {sub && <div className="mt-0.5 text-[11px] text-zinc-500">{sub}</div>}
    </div>
  )
}

const fmt = (v: number | null | undefined, d = 2) => (v == null ? '—' : Number.isInteger(v) ? v.toLocaleString() : v.toFixed(d))

export default function BoardResultCard({ r }: { r: BoardResult }) {
  const [radix, setRadix] = useState<Radix>('dec')
  const b = r.build
  const sign = (s: boolean) => (s ? 'signed' : 'unsigned')
  return (
    <motion.div initial={{ opacity: 0, y: 10, scale: 0.99 }} animate={{ opacity: 1, y: 0, scale: 1 }} transition={{ duration: 0.3 }}
      className="rounded-xl border border-ink-600 bg-ink-800/60 p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="size-2.5 rounded-full" style={{ background: r.color }} />
          <span className="font-medium text-zinc-100">{r.label}</span>
          <span className="rounded border border-lab-700/60 px-1.5 py-px text-[10px] font-semibold text-lab-400">LIVE · BOARD</span>
          <span className="font-mono text-[11px] text-zinc-500">{b.name}.sof · {b.wa}×{b.wb} · A {sign(b.a_signed)}, B {sign(b.b_signed)}</span>
        </div>
        <div className="flex overflow-hidden rounded-md border border-ink-600 text-[11px]">
          {(['dec', 'hex', 'bin'] as Radix[]).map((x) => (
            <button key={x} onClick={() => setRadix(x)}
              className={`px-2 py-0.5 ${radix === x ? 'bg-lab-700/40 text-lab-300' : 'text-zinc-400 hover:text-zinc-200'}`}>{x}</button>
          ))}
        </div>
      </div>

      <div className="mt-4 grid gap-1 text-sm">
        <div className="flex gap-3"><span className="w-20 shrink-0 text-zinc-500">A</span><Num bits={r.operands.a} radix={radix} /></div>
        <div className="flex gap-3"><span className="w-20 shrink-0 text-zinc-500">B</span><Num bits={r.operands.b} radix={radix} /></div>
        <div className="my-1 h-px bg-ink-600" />
        <div className="flex items-start gap-3">
          <span className="w-20 shrink-0 pt-1 text-zinc-500">A × B</span>
          <motion.span initial={{ opacity: 0, filter: 'blur(6px)' }} animate={{ opacity: 1, filter: 'blur(0px)' }} transition={{ duration: 0.5 }}
            className="text-2xl text-lab-300"><Num bits={r.product} radix={radix} /></motion.span>
        </div>
        <div className="flex gap-3 text-xs text-zinc-500">
          <span className="w-20 shrink-0">bits</span><span>{r.product.width}-bit product read back from the FPGA</span>
        </div>
      </div>

      <div className={`mt-4 flex items-center gap-2 rounded-lg px-3 py-2 text-sm ${r.all_correct ? 'bg-lab-500/10 text-lab-300' : 'bg-err-400/10 text-err-400'}`}>
        {r.all_correct ? <CheckCircle2 className="size-4" /> : <XCircle className="size-4" />}
        {r.match ? 'Matches the exact product computed by Python' : `MISMATCH: expected ${groupDigits(r.expected.value ?? '')}`}
        {r.burst && <span className="text-zinc-400">· burst: {r.burst.checked - r.burst.errors}/{r.burst.checked} vectors correct</span>}
        {(r.status_flags.timeout || r.status_flags.spurious) && <span className="text-err-400">· bench flags: {r.status_flags.timeout ? 'timeout ' : ''}{r.status_flags.spurious ? 'spurious' : ''}</span>}
      </div>

      <div className="mt-4 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Tile icon={<Timer className="size-3.5" />} label="Latency" value={`${r.latency_cycles} cyc`}
          sub={`${fmt(r.latency_ns, 0)} ns at ${fmt(r.clk_mhz, 0)} MHz`} />
        <Tile icon={<Gauge className="size-3.5" />} label="Initiation interval" value={r.burst?.ii_cycles != null ? `${fmt(r.burst.ii_cycles)} cyc` : '—'}
          sub={r.burst ? `${r.burst.n} back-to-back vectors` : 'burst not run'} />
        <Tile icon={<Zap className="size-3.5" />} label="Throughput" value={r.burst?.throughput_mops != null ? `${fmt(r.burst.throughput_mops, 3)}` : '—'}
          sub="million products/s on the board" />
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
