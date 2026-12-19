import { AnimatePresence, motion } from 'motion/react'
import { CheckCircle2, ChevronDown, Clock, FileCode2, Timer, Waves, XCircle } from 'lucide-react'
import { useState } from 'react'
import { blockOp, expectedText } from '../../lib/blockOps'
import { fmt, groupDigits, type SimResult } from '../../lib/live'
import CountUp from '../compare/CountUp'
import { OperandBlock, RadixToggle, Tile, type Radix } from './parts'
import WaveformView from './WaveformView'

export default function SimResultCard({ r }: { r: SimResult }) {
  const [radix, setRadix] = useState<Radix>('dec')
  const [showTb, setShowTb] = useState(false)
  const g = r.generics
  const sign = (s: number) => (s ? 'signed' : 'unsigned')
  const op = blockOp(r.block)
  const div = op.id === 'divider'
  const extra = Object.entries(g).filter(([k]) => !['WA', 'WB', 'A_SIGNED', 'B_SIGNED', 'WN', 'WD', 'SIGNED'].includes(k))
  return (
    <motion.div initial={{ opacity: 0, y: 10, scale: 0.99 }} animate={{ opacity: 1, y: 0, scale: 1 }} transition={{ duration: 0.3 }}
      className="rounded-xl border border-ink-600 bg-ink-800/60 p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="size-2.5 rounded-full" style={{ background: r.color }} />
          <span className="font-medium text-zinc-100">{r.label}</span>
          <span className="rounded border border-mint-400/60 px-1.5 py-px text-[10px] font-semibold text-mint-400">LIVE · QUESTA</span>
          <span className="font-mono text-[11px] text-zinc-500">
            {r.module} · {div ? `${g.WN} / ${g.WD} · ${sign(g.SIGNED)}` : `${g.WA}×${g.WB} · A ${sign(g.A_SIGNED)}, B ${sign(g.B_SIGNED)}`}{extra.length ? ' · ' + extra.map(([k, v]) => `${k}=${v}`).join(' ') : ''}
          </span>
        </div>
        <RadixToggle radix={radix} onChange={setRadix} />
      </div>

      <OperandBlock a={r.operands.a} b={r.operands.b} result={r} op={op} radix={radix} special={r.special} source="from the RTL simulation" />

      <div className={`mt-4 flex items-center gap-2 rounded-lg px-3 py-2 text-sm ${r.all_correct ? 'bg-lab-500/10 text-lab-300' : 'bg-err-400/10 text-err-400'}`}>
        {r.all_correct ? <CheckCircle2 className="size-4" /> : <XCircle className="size-4" />}
        {r.match ? `Matches the exact ${op.result} computed by Python` : `MISMATCH: expected ${expectedText(r.expected, groupDigits)}`}
      </div>

      <div className="mt-4 grid grid-cols-2 gap-3 md:grid-cols-3">
        {r.combinational ? (
          <Tile icon={<Timer className="size-3.5" />} label="Timing" value="combinational"
            sub={`zero-delay RTL: the ${op.result} ${div ? 'follow' : 'follows'} the operands in the same instant; real delay is in the board & STA data`} />
        ) : (
          <Tile icon={<Timer className="size-3.5" />} label="Latency"
            value={<span className={r.cycles_ok ? '' : 'text-warn-400'}><CountUp value={r.latency_cycles ?? 0} duration={0.7} /> cyc</span>}
            sub={`${fmt(r.latency_ns, 0)} ns at ${fmt(r.clk_mhz, 0)} MHz · ${r.expected_cycles == null
              ? 'data-dependent latency (correction steps)'
              : `expected ${div ? (r.kind === 'pipe' || r.generics.VARIANT === 3 ? '⌈WN/k⌉+2' : r.generics.VARIANT === 2 ? 'WN+2' : 'WN+1') : '⌈W/k⌉+1'} = ${r.expected_cycles}${r.cycles_ok ? ' ✓' : ' ✗'}`}`} />
        )}
        <Tile icon={<Clock className="size-3.5" />} label="Questa run" value={`${fmt(r.timing.sim_s, 1)} s`}
          sub={r.timing.compiled ? `compiled in ${fmt(r.timing.compile_s, 1)} s` : 'compiled library reused (sources unchanged)'} />
        <Tile icon={<Waves className="size-3.5" />} label="Waveform" value={r.trace ? `${r.trace.signals.length} signals` : '—'}
          sub={r.trace ? 'dumped by the VeriLab testbench' : 'not recorded'} />
      </div>

      {r.trace && <div className="mt-4"><WaveformView wave={r.trace} /></div>}

      <button onClick={() => setShowTb((v) => !v)} className="mt-3 flex items-center gap-1.5 text-[11px] text-zinc-500 hover:text-lab-400">
        <FileCode2 className="size-3.5" /> Testbench and RTL sources <ChevronDown className={`size-3.5 transition ${showTb ? 'rotate-180' : ''}`} />
      </button>
      <AnimatePresence>
        {showTb && (
          <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="overflow-hidden">
            <div className="mt-2 text-[11px] text-zinc-400">RTL compiled from the design project (unchanged):</div>
            <ul className="mt-1 font-mono text-[11px] text-zinc-300">{r.sources.map((s) => <li key={s}>· {s}</li>)}</ul>
            <div className="mt-2 text-[11px] text-zinc-400">VeriLab testbench (generated; the design project's own testbenches are not used for live runs):</div>
            <pre className="mt-1 max-h-72 overflow-auto rounded-md bg-ink-950 p-3 font-mono text-[11px] leading-relaxed text-zinc-300">{r.testbench}</pre>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.div>
  )
}
