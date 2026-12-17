import { groupDigits, type Bits } from '../../lib/live'

export type Radix = 'dec' | 'hex' | 'bin'

export function Num({ bits, radix }: { bits: Bits; radix: Radix }) {
  const text = radix === 'dec' ? groupDigits(bits.value ?? '') : radix === 'hex' ? bits.hex : bits.bin.replace(/(.{8})(?=.)/g, '$1 ')
  return <span className="break-all font-mono">{text}</span>
}

export function RadixToggle({ radix, onChange }: { radix: Radix; onChange: (r: Radix) => void }) {
  return (
    <div className="flex overflow-hidden rounded-md border border-ink-600 text-[11px]">
      {(['dec', 'hex', 'bin'] as Radix[]).map((x) => (
        <button key={x} onClick={() => onChange(x)}
          className={`px-2 py-0.5 ${radix === x ? 'bg-lab-700/40 text-lab-300' : 'text-zinc-400 hover:text-zinc-200'}`}>{x}</button>
      ))}
    </div>
  )
}

export function Tile({ icon, label, value, sub }: { icon: React.ReactNode; label: string; value: React.ReactNode; sub?: React.ReactNode }) {
  return (
    <div className="rounded-lg border border-ink-600 bg-ink-900/60 p-3">
      <div className="flex items-center gap-1.5 text-[11px] uppercase tracking-wider text-zinc-500">{icon}{label}</div>
      <div className="mt-1 font-mono text-lg text-lab-300">{value}</div>
      {sub && <div className="mt-0.5 text-[11px] text-zinc-500">{sub}</div>}
    </div>
  )
}

/** Operands, the product and its bit width, in the chosen radix. */
export function OperandBlock({ a, b, product, radix, source }: { a: Bits; b: Bits; product: Bits; radix: Radix; source: string }) {
  return (
    <div className="mt-4 grid gap-1 text-sm">
      <div className="flex gap-3"><span className="w-20 shrink-0 text-zinc-500">A</span><Num bits={a} radix={radix} /></div>
      <div className="flex gap-3"><span className="w-20 shrink-0 text-zinc-500">B</span><Num bits={b} radix={radix} /></div>
      <div className="my-1 h-px bg-ink-600" />
      <div className="flex items-start gap-3">
        <span className="w-20 shrink-0 pt-1 text-zinc-500">A × B</span>
        <span className="animate-[reveal_0.5s_ease-out] text-2xl text-lab-300"><Num bits={product} radix={radix} /></span>
      </div>
      <div className="flex gap-3 text-xs text-zinc-500">
        <span className="w-20 shrink-0">bits</span><span>{product.width}-bit product {source}</span>
      </div>
    </div>
  )
}
