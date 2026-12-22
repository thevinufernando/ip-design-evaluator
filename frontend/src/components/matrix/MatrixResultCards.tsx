import { AnimatePresence, motion } from 'motion/react'
import { BadgeCheck, CheckCircle2, ChevronDown, Clock, Cpu, FileCode2, Gauge, History, MemoryStick, Timer, Waves, XCircle, Zap } from 'lucide-react'
import { useState } from 'react'
import { fmt } from '../../lib/live'
import type { Grid, MatBoardResult, MatNiosResult, MatRoutine, MatSimResult } from '../../lib/matrix'
import CountUp from '../compare/CountUp'
import { Tile } from '../live/parts'
import WaveformView from '../live/WaveformView'
import MatrixView, { type MatRadix } from './MatrixView'

function Radix({ r, set }: { r: MatRadix; set: (r: MatRadix) => void }) {
  return (
    <div className="flex overflow-hidden rounded-md border border-ink-600 text-[11px]">
      {(['dec', 'hex'] as MatRadix[]).map((x) => (
        <button key={x} onClick={() => set(x)} className={`px-2 py-0.5 ${r === x ? 'bg-lab-700/40 text-lab-300' : 'text-zinc-400 hover:text-zinc-200'}`}>{x}</button>
      ))}
    </div>
  )
}

function Header({ color, label, badge, badgeClass, sub, radix, setRadix, icon }: {
  color?: string; label: string; badge: string; badgeClass: string; sub: string; radix: MatRadix; setRadix: (r: MatRadix) => void; icon?: React.ReactNode
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div className="flex flex-wrap items-center gap-2">
        {icon ?? <span className="size-2.5 rounded-full" style={{ background: color }} />}
        <span className="font-medium text-zinc-100">{label}</span>
        <span className={`rounded border px-1.5 py-px text-[10px] font-semibold ${badgeClass}`}>{badge}</span>
        <span className="font-mono text-[11px] text-zinc-500">{sub}</span>
      </div>
      <Radix r={radix} set={setRadix} />
    </div>
  )
}

/** A × B = C with C read back from the target. */
function Matrices({ a, b, c, w, cw, wrong, radix, source }: { a: Grid; b: Grid; c: Grid; w: number; cw: number; wrong: [number, number][]; radix: MatRadix; source: string }) {
  return (
    <div className="mt-4 flex flex-wrap items-center gap-3 overflow-x-auto">
      <MatrixView m={a} label="A" bits={w} radix={radix} />
      <span className="text-lg text-zinc-500">×</span>
      <MatrixView m={b} label="B" bits={w} radix={radix} />
      <span className="text-lg text-zinc-500">=</span>
      <motion.div initial={{ opacity: 0, scale: 0.97 }} animate={{ opacity: 1, scale: 1 }} transition={{ duration: 0.4 }}>
        <MatrixView m={c} label={<>C ({cw}-bit elements, {source})</>} bits={cw} radix={radix} wrong={wrong} accent />
      </motion.div>
    </div>
  )
}

function Verdict({ ok, wrong, extra }: { ok: boolean; wrong: number; extra?: React.ReactNode }) {
  return (
    <div className={`mt-4 flex flex-wrap items-center gap-2 rounded-lg px-3 py-2 text-sm ${ok ? 'bg-lab-500/10 text-lab-300' : 'bg-err-400/10 text-err-400'}`}>
      {ok ? <CheckCircle2 className="size-4" /> : <XCircle className="size-4" />}
      {wrong === 0 ? 'Every element matches the exact product computed by Python' : `MISMATCH: ${wrong} element(s) differ (marked red)`}
      {extra}
    </div>
  )
}

export function MatBoardCard({ r }: { r: MatBoardResult }) {
  const [radix, setRadix] = useState<MatRadix>('dec')
  return (
    <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="rounded-xl border border-ink-600 bg-ink-800/60 p-5">
      <Header color={r.color} label={r.label} badge={r.mock ? 'MOCK · BOARD' : 'LIVE · BOARD'} badgeClass={r.mock ? 'border-warn-400/70 text-warn-400' : 'border-lab-700/60 text-lab-400'} radix={radix} setRadix={setRadix}
        sub={`${r.build.name}.sof · ${r.n}×${r.n} · ${r.w}-bit ${r.signed ? 'signed' : 'unsigned'}`} />
      <Matrices a={r.a} b={r.b} c={r.c} w={r.w} cw={r.cw} wrong={r.wrong} radix={radix} source={r.mock ? 'emulated, mock board' : 'read back from the FPGA'} />
      <Verdict ok={r.all_correct} wrong={r.wrong.length}
        extra={r.burst && <span className="text-zinc-400">· burst: {r.burst.matrices - (r.burst.errors ? 1 : 0)}/{r.burst.matrices} matrices ({r.burst.rows} rows) {r.burst.errors ? `with ${r.burst.errors} wrong rows` : 'correct'}</span>} />
      <div className="mt-4 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Tile icon={<Timer className="size-3.5" />} label="Latency" value={<><CountUp value={r.latency_cycles} duration={0.6} /> cyc</>}
          sub={`first slice in → last row of C · ${fmt(r.latency_ns, 0)} ns at ${fmt(r.clk_mhz, 0)} MHz`} />
        <Tile icon={<Gauge className="size-3.5" />} label="Matrix interval" value={r.burst?.ii_cycles != null ? `${fmt(r.burst.ii_cycles)} cyc` : '—'}
          sub={r.burst ? `${r.burst.matrices} matrices back to back` : 'burst not run'} />
        <Tile icon={<Zap className="size-3.5" />} label="Throughput" value={r.burst?.throughput_mmat != null ? fmt(r.burst.throughput_mmat, 3) : '—'}
          sub={r.burst?.gmac_per_s != null ? `million matrix products/s · ${fmt(r.burst.gmac_per_s, 2)} G MAC/s` : 'million matrix products/s'} />
        <Tile icon={<History className="size-3.5" />} label="Stored measurement"
          value={r.stored ? <span className={r.agrees_with_stored ? 'text-lab-300' : 'text-warn-400'}>{r.agrees_with_stored ? 'agrees' : 'differs'}</span> : 'none'}
          sub={r.stored ? `L ${r.stored.latency_cycles} · II ${r.stored.ii_cycles} · ${r.stored.vectors_checked.toLocaleString()} rows (${r.stored.timestamp.slice(0, 10)})` : 'no stored board run for this build'} />
      </div>
      <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-zinc-500">
        <span className="flex items-center gap-1"><Cpu className="size-3" />{r.timing.programmed ? `programmed in ${fmt(r.timing.program_s)} s` : 'bitstream already loaded'}</span>
        <span>{r.timing.link_reused ? 'JTAG link reused' : `JTAG link opened in ${fmt(r.timing.link_s)} s`}</span>
        <span>{r.n} k-slices in, {r.n} rows out per matrix · {r.macs} multiply-accumulates</span>
      </div>
    </motion.div>
  )
}

export function MatSimCard({ r }: { r: MatSimResult }) {
  const [radix, setRadix] = useState<MatRadix>('dec')
  const [showTb, setShowTb] = useState(false)
  const g = r.generics
  const extra = Object.entries(g).filter(([k]) => !['N', 'W', 'SIGNED'].includes(k))
  return (
    <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="rounded-xl border border-ink-600 bg-ink-800/60 p-5">
      <Header color={r.color} label={r.label} badge="LIVE · QUESTA" badgeClass="border-mint-400/60 text-mint-400" radix={radix} setRadix={setRadix}
        sub={`${r.module} · N=${g.N} W=${g.W} ${g.SIGNED ? 'signed' : 'unsigned'}${extra.length ? ' · ' + extra.map(([k, v]) => `${k}=${v}`).join(' ') : ''}`} />
      <Matrices a={r.a} b={r.b} c={r.c} w={r.w} cw={r.cw} wrong={r.wrong} radix={radix} source="from the RTL simulation" />
      <Verdict ok={r.all_correct} wrong={r.wrong.length} />
      <div className="mt-4 grid grid-cols-2 gap-3 md:grid-cols-3">
        <Tile icon={<Timer className="size-3.5" />} label="Latency"
          value={<span className={r.cycles_ok === false ? 'text-warn-400' : ''}><CountUp value={r.latency_cycles} duration={0.7} /> cyc</span>}
          sub={`${fmt(r.latency_ns, 0)} ns at ${fmt(r.clk_mhz, 0)} MHz · ${r.expected_cycles != null ? `stored ${r.expected_cycles}${r.cycles_ok ? ' ✓' : ' ✗'}` : 'no stored value at this size'}`} />
        <Tile icon={<Clock className="size-3.5" />} label="Questa run" value={`${fmt(r.timing.sim_s, 1)} s`}
          sub={r.timing.compiled ? `compiled in ${fmt(r.timing.compile_s, 1)} s` : 'compiled library reused (sources unchanged)'} />
        <Tile icon={<Waves className="size-3.5" />} label="Waveform" value={r.trace ? `${r.trace.signals.length} signals` : '—'} sub={r.trace ? 'dumped by the VeriLab testbench' : 'not recorded'} />
      </div>
      {r.trace && <div className="mt-4"><WaveformView wave={r.trace} /></div>}
      <button onClick={() => setShowTb((x) => !x)} className="mt-3 flex items-center gap-1.5 text-[11px] text-zinc-500 hover:text-lab-400">
        <FileCode2 className="size-3.5" /> Testbench and RTL sources <ChevronDown className={`size-3.5 transition ${showTb ? 'rotate-180' : ''}`} />
      </button>
      <AnimatePresence>
        {showTb && (
          <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="overflow-hidden">
            <ul className="mt-2 font-mono text-[11px] text-zinc-300">{r.sources.map((s) => <li key={s}>· {s}</li>)}</ul>
            <pre className="mt-2 max-h-72 overflow-auto rounded-md bg-ink-950 p-3 font-mono text-[11px] leading-relaxed text-zinc-300">{r.testbench}</pre>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.div>
  )
}

function RoutineTile({ r, primary, hw }: { r: MatRoutine; primary: boolean; hw: number | null }) {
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
        <span className="text-xs text-zinc-500">cycles · {fmt(r.time_us, 1)} µs at 50 MHz · {fmt(r.cycles_per_mac, 1)} per MAC</span>
      </div>
      <div className="mt-1 text-[11px] text-zinc-500">
        {r.deterministic ? `${r.net_cycles.length}/${r.net_cycles.length} timed calls identical` : `range ${r.net_min}–${r.net_max}`}
        {hw != null && <> · <span className="text-warn-400">{fmt(net / hw, 0)}×</span> the fastest hardware's latency</>}
        {r.stored && <> · stored {fmt(r.stored.net_min)}–{fmt(r.stored.net_max)} (mean of random {fmt(r.stored.net_mean_random, 0)})</>}
      </div>
    </div>
  )
}

export function MatNiosCard({ r }: { r: MatNiosResult }) {
  const [radix, setRadix] = useState<MatRadix>('dec')
  const [primary, second] = r.routines
  const hw = r.hardware_reference
  const cw = 2 * r.w + Math.ceil(Math.log2(r.n))
  return (
    <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="rounded-xl border border-ink-600 bg-ink-800/60 p-5">
      <Header icon={<MemoryStick className="size-4 text-moss-400" />} label="Nios V/m software" badge={r.mock ? 'MOCK · NIOS V' : 'LIVE · NIOS V'} badgeClass={r.mock ? 'border-warn-400/70 text-warn-400' : 'border-moss-400/60 text-moss-400'}
        radix={radix} setRadix={setRadix} sub={`${r.n}×${r.n} · ${r.w}-bit ${r.signed ? 'signed' : 'unsigned'} · RV32I, no multiply instruction · 50 MHz`} />
      <Matrices a={r.a} b={r.b} c={primary.c} w={r.w} cw={cw} wrong={primary.wrong} radix={radix} source={r.mock ? 'emulated, mock board' : 'computed by the Nios V'} />
      <Verdict ok={r.all_correct} wrong={primary.wrong.length + (second?.wrong.length ?? 0)}
        extra={r.all_correct && <span className="text-zinc-400">· both routines</span>} />
      <div className="mt-4 grid gap-3 md:grid-cols-2">
        <RoutineTile r={primary} primary hw={hw?.board_latency_cycles ?? null} />
        {second && <RoutineTile r={second} primary={false} hw={hw?.board_latency_cycles ?? null} />}
      </div>
      {hw && (
        <div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-zinc-400">
          <Cpu className="size-3.5 text-lab-500" /> Fastest hardware at {r.n}×{r.n}×{r.w} (stored, on the board):
          <span className="text-zinc-200">{hw.label}</span><span className="font-mono text-lab-300">· {hw.board_latency_cycles} cycles</span>
          {hw.board_ii_cycles != null && <span className="text-zinc-500">(a new matrix every {hw.board_ii_cycles} cycles)</span>}
        </div>
      )}
      <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-zinc-500">
        <span>calibration: {r.calibration.median} cycles (mm_nop), {r.calibration.naive_median} (mmn_nop), subtracted</span>
        {r.program.identical_to_baseline && <span className="flex items-center gap-1 text-lab-400/80"><BadgeCheck className="size-3" />routines identical to the baseline build</span>}
        <span>{r.timing.programmed ? `programmed in ${fmt(r.timing.program_s)} s` : 'Nios system already loaded'}</span>
        <span>{r.timing.build_cached ? 'program up to date' : `program built in ${fmt(r.timing.build_s, 1)} s`}</span>
      </div>
    </motion.div>
  )
}
