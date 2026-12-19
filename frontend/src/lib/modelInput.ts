import { analyseOperand } from './operand'

export interface ModelIn { a: string; b: string; wm: number; wq: number; ms: boolean; qs: boolean }

/** Parse the model inputs into bit patterns of their widths, or an error text. */
export function modelOperands(v: ModelIn): { m: bigint; q: bigint } | { error: string } {
  const a = analyseOperand(v.a), b = analyseOperand(v.b)
  if (!a.ok || a.value == null) return { error: `A: ${a.error ?? 'enter a whole number'}` }
  if (!b.ok || b.value == null) return { error: `B: ${b.error ?? 'enter a whole number'}` }
  const fit = (x: bigint, w: number, s: boolean) => (s ? x >= -(1n << BigInt(w - 1)) && x < 1n << BigInt(w - 1) : x >= 0n && x < 1n << BigInt(w))
  if (!fit(a.value, v.wm, v.ms)) return { error: `A = ${a.value} does not fit ${v.wm} bits ${v.ms ? 'signed' : 'unsigned'}` }
  if (!fit(b.value, v.wq, v.qs)) return { error: `B = ${b.value} does not fit ${v.wq} bits ${v.qs ? 'signed' : 'unsigned'}` }
  return { m: BigInt.asUintN(v.wm, a.value), q: BigInt.asUintN(v.wq, b.value) }
}
