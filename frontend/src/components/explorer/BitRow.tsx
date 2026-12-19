import { motion } from 'motion/react'

export type BitTone = 'plain' | 'mult' | 'prod' | 'focus' | 'pp' | 'sum' | 'carry' | 'dim'

const TONE: Record<BitTone, string> = {
  plain: 'border-ink-500 bg-ink-800 text-zinc-300',
  mult: 'border-[#338ced]/60 bg-[#338ced]/15 text-[#7fb3f5]',
  prod: 'border-lab-600/60 bg-lab-500/15 text-lab-300',
  focus: 'border-warn-400 bg-warn-400/15 text-warn-400 ring-1 ring-warn-400/60',
  pp: 'border-zinc-500 bg-zinc-500/10 text-zinc-200',
  sum: 'border-lab-600/60 bg-lab-500/10 text-lab-300',
  carry: 'border-moss-400/50 bg-moss-400/10 text-moss-400',
  dim: 'border-ink-700 bg-ink-900 text-zinc-600',
}

/** A register as a row of bit boxes, MSB on the left. tone(i) colours bit i (i = 0 is the LSB). */
export default function BitRow({ value, width, tone, label, sub, size = 'md' }: {
  value: bigint; width: number; tone?: (i: number) => BitTone; label?: React.ReactNode; sub?: React.ReactNode; size?: 'sm' | 'md'
}) {
  const box = size === 'sm' ? 'h-5 w-4 text-[10px]' : 'h-6 w-5 text-[11px]'
  return (
    <div className="flex items-center gap-3">
      {label && <div className="w-28 shrink-0 text-right text-[11px] text-zinc-400">{label}</div>}
      <div className="flex flex-wrap gap-[2px] font-mono">
        {Array.from({ length: width }, (_, k) => {
          const i = width - 1 - k
          const b = (value >> BigInt(i)) & 1n
          const t = tone ? tone(i) : 'plain'
          return (
            <motion.span key={i} layout title={`bit ${i}`}
              className={`flex items-center justify-center rounded-[3px] border ${box} ${TONE[t]} ${i % 4 === 0 && i !== 0 ? 'mr-1' : ''}`}
              initial={false} animate={{ opacity: 1 }}>
              {b.toString()}
            </motion.span>
          )
        })}
      </div>
      {sub && <div className="text-[11px] text-zinc-500">{sub}</div>}
    </div>
  )
}
