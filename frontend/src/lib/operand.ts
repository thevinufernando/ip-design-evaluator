/** Client-side reading of an operand as it is typed (the backend re-checks everything). */
export interface Operand {
  ok: boolean
  empty: boolean
  value?: bigint
  negative?: boolean
  bits?: number          // smallest width: unsigned if >= 0, two's complement if < 0
  width?: number         // smallest standard width 8/16/32/64/128 that holds it
  error?: string
}

const WIDTHS = [8, 16, 32, 64, 128]
const MAX_CHARS = 140

export function analyseOperand(text: string): Operand {
  const s = text.replace(/[\s_,]/g, '').toLowerCase()
  if (!s) return { ok: false, empty: true }
  if (s.length > MAX_CHARS) return { ok: false, empty: false, error: 'far beyond 128 bits' }
  let v: bigint
  try {
    if (!/^[+-]?(\d+|0x[0-9a-f]+|0b[01]+)$/.test(s)) throw new Error()
    const neg = s.startsWith('-')
    const body = s.replace(/^[+-]/, '')
    v = BigInt(body)
    if (neg) v = -v
  } catch {
    if (/^[+-]?\d*\.\d+$/.test(s)) return { ok: false, empty: false, error: 'not a whole number' }
    return { ok: false, empty: false, error: 'not an integer' }
  }
  const negative = v < 0n
  const bitLength = (x: bigint) => (x === 0n ? 0 : x.toString(2).length)
  const bits = negative ? bitLength(-v - 1n) + 1 : Math.max(1, bitLength(v))   // same rule as the backend's min_width
  const width = WIDTHS.find((w) => w >= bits)
  if (!width) return { ok: false, empty: false, value: v, negative, bits, error: `${bits} bits: over the 128-bit limit` }
  return { ok: true, empty: false, value: v, negative, bits, width }
}
