import { groupDigits } from '../../lib/live'
import type { Grid } from '../../lib/matrix'

export type MatRadix = 'dec' | 'hex'

const hex = (v: string, bits: number) => {
  const n = BigInt.asUintN(bits, BigInt(v))
  return '0x' + n.toString(16).toUpperCase().padStart(Math.ceil(bits / 4), '0')
}

/** A result (or input) matrix as a grid of numbers; wrong cells are marked red. */
export default function MatrixView({ m, label, bits, radix = 'dec', wrong = [], accent = false }: {
  m: Grid; label?: React.ReactNode; bits: number; radix?: MatRadix; wrong?: [number, number][]; accent?: boolean
}) {
  const n = m.length
  const bad = new Set(wrong.map(([i, j]) => `${i}-${j}`))
  return (
    <div className="min-w-0">
      {label && <div className="mb-1 text-[11px] text-zinc-500">{label}</div>}
      <div className="inline-grid gap-px overflow-hidden rounded-md border border-ink-600 bg-ink-600" style={{ gridTemplateColumns: `repeat(${n}, minmax(0, auto))` }}>
        {m.map((row, i) => row.map((v, j) => (
          <span key={`${i}-${j}`} title={`[${i + 1},${j + 1}] = ${v}`}
            className={`bg-ink-900 px-2 py-1 text-right font-mono text-xs ${bad.has(`${i}-${j}`) ? 'bg-err-400/15 text-err-400' : accent ? 'text-lab-300' : 'text-zinc-300'}`}>
            {radix === 'hex' ? hex(v, bits) : groupDigits(v)}
          </span>
        )))}
      </div>
    </div>
  )
}
