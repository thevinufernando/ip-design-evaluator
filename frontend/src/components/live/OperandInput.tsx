import { AlertTriangle } from 'lucide-react'
import { analyseOperand } from '../../lib/operand'

/** Operand field with instant feedback: bits needed and the standard width, or what is wrong. */
export default function OperandInput({ label, value, onChange, preview = true }: { label: string; value: string; onChange: (v: string) => void; preview?: boolean }) {
  const op = analyseOperand(value)
  const bad = !op.ok && !op.empty
  return (
    <label className="text-xs text-zinc-400">{label}
      <input value={value} onChange={(e) => onChange(e.target.value)} inputMode="numeric" spellCheck={false} aria-invalid={bad}
        className={`mt-1 w-full rounded-lg border bg-ink-900 px-3 py-2 font-mono text-sm text-zinc-100 outline-none transition focus:ring-2 ${bad
          ? 'border-warn-400/70 focus:ring-warn-400/20' : 'border-ink-600 focus:border-lab-600 focus:ring-lab-500/20'}`} />
      {op.ok && preview && op.value != null && op.width && (() => {
        const bits = BigInt.asUintN(op.width, op.value)
        const hex = '0x' + bits.toString(16).toUpperCase().padStart(op.width / 4, '0')
        const bin = bits.toString(2).padStart(op.width, '0').replace(/(.{4})(?=.)/g, '$1 ')
        return (
          <span className="mt-1 flex items-center gap-2 overflow-hidden font-mono text-[10.5px] text-zinc-500" title={`${op.width}-bit pattern\n${hex}\n${bin}`}>
            <span className="shrink-0 text-lab-700">{hex}</span>
            {op.width <= 32 && <span className="truncate text-zinc-600">{bin}</span>}
          </span>
        )
      })()}
      <span className={`mt-1 flex h-4 items-center gap-1 text-[11px] ${bad ? 'text-warn-400' : 'text-zinc-500'}`}>
        {bad && <><AlertTriangle className="size-3" />{op.error}</>}
        {op.ok && <>{op.bits} bit{op.bits === 1 ? '' : 's'}{op.negative ? ' (two’s complement)' : ''} · fits {op.width}-bit {op.negative ? 'signed' : 'unsigned'}</>}
        {op.empty && 'enter a whole number'}
      </span>
    </label>
  )
}
