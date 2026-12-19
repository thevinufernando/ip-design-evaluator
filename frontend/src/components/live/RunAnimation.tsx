import { motion } from 'motion/react'
import { Check, Cpu, MemoryStick, Monitor, Usb, Waves } from 'lucide-react'
import { liveTarget } from '../../lib/blockOps'
import type { Job } from '../../lib/jobs'

/**
 * What a live run is doing right now, drawn as PC → USB-Blaster → target, driven by the job's running step:
 * bitstream flowing into the FPGA, the JTAG link coming up, operand/result packets, a burst of vectors,
 * Questa compiling and drawing a waveform, the Nios V debugger loading and running the program.
 */
type Phase = 'probe' | 'compile' | 'bitstream' | 'link' | 'packets' | 'compute' | 'burst' | 'wave' | 'verify' | 'idle'

const PHASES: Record<string, Record<string, Phase>> = {
  board: {
    'check board': 'probe', 'program FPGA': 'bitstream', 'open JTAG link': 'link', 'identify design': 'packets',
    compute: 'compute', 'measure throughput': 'burst', verify: 'verify',
  },
  sim: { prepare: 'compile', 'compile RTL': 'compile', simulate: 'wave', 'read waveform': 'packets', verify: 'verify' },
  nios: {
    'check board': 'probe', 'build program': 'compile', 'program FPGA': 'bitstream', 'start debugger': 'link',
    'load & run': 'compute', verify: 'verify',
  },
}

const CAPTION: Record<Phase, string> = {
  probe: 'looking for the board on the USB-Blaster', compile: 'compiling', bitstream: 'streaming the bitstream into the FPGA',
  link: 'opening the JTAG link', packets: 'exchanging data over JTAG', compute: 'operands in, result out',
  burst: 'back-to-back burst of test vectors', wave: 'simulating cycle by cycle', verify: 'checking against Python', idle: 'queued',
}

const W = 640
const H = 120
const PC = 70
const CABLE = 300
const CHIP = 540
const Y = 60

function Packets({ from, to, n, dur, color, delay = 0, r = 3.5 }: { from: number; to: number; n: number; dur: number; color: string; delay?: number; r?: number }) {
  return (
    <>
      {Array.from({ length: n }, (_, i) => (
        <motion.circle key={`${from}-${to}-${i}`} cy={Y} r={r} fill={color}
          initial={{ cx: from, opacity: 0 }} animate={{ cx: [from, to], opacity: [0, 1, 1, 0] }}
          transition={{ duration: dur, repeat: Infinity, delay: delay + (i * dur) / n, ease: 'linear' }} />
      ))}
    </>
  )
}

export default function RunAnimation({ job }: { job: Job }) {
  const running = job.steps.find((s) => s.state === 'running')
  const tgt = liveTarget(job.kind) ?? 'board'
  const phase: Phase = job.state === 'queued' ? 'idle' : (running && PHASES[tgt]?.[running.name]) || 'idle'
  const sim = tgt === 'sim'
  const nios = tgt === 'nios'
  const green = '#39ff88'
  const mint = '#6ee7c8'
  const target = sim ? 'Questa' : nios ? 'Nios V/m' : 'Cyclone IV E'
  const TargetIcon = sim ? Waves : nios ? MemoryStick : Cpu
  const wireTo = sim ? CHIP : CABLE
  const bitFill = phase === 'bitstream' ? 1 : ['link', 'packets', 'compute', 'burst', 'verify'].includes(phase) ? 1 : 0

  return (
    <div className="rounded-xl border border-ink-600 bg-ink-950/60 px-4 pb-3 pt-2">
      <svg viewBox={`0 0 ${W} ${H}`} className="h-28 w-full" role="img" aria-label={CAPTION[phase]}>
        <defs>
          <linearGradient id="chipfill" x1="0" x2="0" y1="1" y2="0">
            <stop offset="0" stopColor={green} stopOpacity="0.35" /><stop offset="1" stopColor={green} stopOpacity="0.05" />
          </linearGradient>
        </defs>
        {/* wires */}
        <line x1={PC + 30} y1={Y} x2={wireTo - 22} y2={Y} stroke="#1f2e23" strokeWidth={3} />
        {!sim && <line x1={CABLE + 22} y1={Y} x2={CHIP - 36} y2={Y} stroke="#1f2e23" strokeWidth={3} />}
        {(phase === 'link' || phase === 'packets' || phase === 'compute' || phase === 'burst') && !sim && (
          <motion.line x1={PC + 30} y1={Y} x2={CHIP - 36} y2={Y} stroke={green} strokeWidth={3}
            initial={{ opacity: 0.1 }} animate={{ opacity: [0.15, 0.6, 0.15] }} transition={{ duration: 1.4, repeat: Infinity }} />
        )}
        {sim && (phase === 'wave' || phase === 'packets') && (
          <motion.line x1={PC + 30} y1={Y} x2={CHIP - 36} y2={Y} stroke={mint} strokeWidth={3}
            initial={{ opacity: 0.1 }} animate={{ opacity: [0.1, 0.5, 0.1] }} transition={{ duration: 1.2, repeat: Infinity }} />
        )}
        {/* traffic */}
        {phase === 'probe' && <Packets from={PC + 30} to={CABLE - 22} n={2} dur={1.4} color={mint} />}
        {phase === 'bitstream' && (
          <motion.line x1={PC + 30} y1={Y} x2={CHIP - 36} y2={Y} stroke={green} strokeWidth={3} strokeDasharray="6 6"
            animate={{ strokeDashoffset: [0, -48] }} transition={{ duration: 0.5, repeat: Infinity, ease: 'linear' }} />
        )}
        {phase === 'packets' && <><Packets from={PC + 30} to={CHIP - 36} n={2} dur={1.6} color={green} /><Packets from={CHIP - 36} to={PC + 30} n={2} dur={1.6} color={mint} delay={0.8} /></>}
        {phase === 'compute' && <><Packets from={PC + 30} to={CHIP - 36} n={1} dur={1.4} color={green} r={4.5} /><Packets from={CHIP - 36} to={PC + 30} n={1} dur={1.4} color={mint} delay={0.7} r={4.5} /></>}
        {phase === 'burst' && <><Packets from={PC + 30} to={CHIP - 36} n={10} dur={0.9} color={green} r={2.5} /><Packets from={CHIP - 36} to={PC + 30} n={6} dur={1.2} color={mint} r={2.5} /></>}
        {phase === 'compile' && <Packets from={PC + 30} to={sim ? CHIP - 36 : PC + 80} n={3} dur={1.1} color={mint} r={3} />}
        {/* PC */}
        <g transform={`translate(${PC - 26}, ${Y - 26})`}>
          <rect width={52} height={52} rx={10} fill="#0d140f" stroke={phase === 'compile' && !sim ? green : '#2c3f31'} />
          <foreignObject x={12} y={12} width={28} height={28}><Monitor className="size-7 text-zinc-300" /></foreignObject>
        </g>
        <text x={PC} y={Y + 44} textAnchor="middle" fill="#71717a" fontSize={11}>{sim ? 'VeriLab' : 'PC'}</text>
        {/* USB-Blaster */}
        {!sim && (
          <g transform={`translate(${CABLE - 22}, ${Y - 18})`}>
            <rect width={44} height={36} rx={8} fill="#0d140f" stroke={phase === 'probe' ? mint : '#2c3f31'} />
            <foreignObject x={11} y={7} width={22} height={22}><Usb className="size-5.5 text-zinc-400" /></foreignObject>
          </g>
        )}
        {!sim && <text x={CABLE} y={Y + 36} textAnchor="middle" fill="#71717a" fontSize={11}>USB-Blaster</text>}
        {/* target chip with pins */}
        <g transform={`translate(${CHIP - 36}, ${Y - 36})`}>
          {[12, 24, 36, 48, 60].map((p) => (
            <g key={p}>
              <rect x={-5} y={p - 1.5} width={5} height={3} fill="#2c3f31" /><rect x={72} y={p - 1.5} width={5} height={3} fill="#2c3f31" />
              <rect x={p - 1.5} y={-5} width={3} height={5} fill="#2c3f31" /><rect x={p - 1.5} y={72} width={3} height={5} fill="#2c3f31" />
            </g>
          ))}
          <rect width={72} height={72} rx={8} fill="#070b08" stroke={phase === 'verify' ? green : '#2c3f31'} strokeWidth={1.5} />
          <motion.rect x={2} width={68} rx={6} fill="url(#chipfill)"
            initial={{ y: 70, height: 0 }} animate={{ y: 70 - 68 * bitFill, height: 68 * bitFill }} transition={{ duration: phase === 'bitstream' ? 2.4 : 0.3 }} />
          {(phase === 'compute' || phase === 'burst') && (
            <motion.rect x={20} y={20} width={32} height={32} rx={4} fill={green}
              animate={{ opacity: [0.1, 0.55, 0.1] }} transition={{ duration: phase === 'burst' ? 0.35 : 0.9, repeat: Infinity }} />
          )}
          {phase === 'wave' && (
            <motion.path d="M8 50 H18 V22 H30 V50 H42 V22 H54 V50 H64" fill="none" stroke={green} strokeWidth={2}
              initial={{ pathLength: 0 }} animate={{ pathLength: [0, 1] }} transition={{ duration: 1.4, repeat: Infinity }} />
          )}
          {phase === 'verify'
            ? <foreignObject x={22} y={22} width={28} height={28}><Check className="size-7 text-lab-400" /></foreignObject>
            : phase !== 'wave' && <foreignObject x={24} y={24} width={24} height={24}><TargetIcon className="size-6 text-zinc-300" /></foreignObject>}
        </g>
        <text x={CHIP} y={Y + 54} textAnchor="middle" fill="#71717a" fontSize={11}>{target}</text>
      </svg>
      <div className="flex items-center justify-center gap-2 text-xs text-zinc-400">
        <motion.span className="size-1.5 rounded-full bg-lab-500" animate={{ opacity: [0.3, 1, 0.3] }} transition={{ duration: 1, repeat: Infinity }} />
        {running ? <><span className="text-lab-300">{running.name}</span> · {CAPTION[phase]}</> : CAPTION[phase]}
      </div>
    </div>
  )
}
