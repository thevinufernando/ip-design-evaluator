/**
 * Cycle-by-cycle models of the multiplier datapaths, written register for register after the
 * design project's RTL (sequential_multiplier/rtl/v1_textbook, v2_single_adder, v3_radix) so the
 * Design Explorer can step through them. Pure functions on BigInt; verified against exact products.
 */

const mask = (w: number) => (1n << BigInt(w)) - 1n
const bit = (v: bigint, i: number) => (v >> BigInt(i)) & 1n

/** Two's-complement extension of a `w`-bit pattern to `to` bits (or zero extension). */
function ext(v: bigint, w: number, to: number, signed: boolean): bigint {
  const x = v & mask(w)
  return signed && bit(x, w - 1) ? (x | (mask(to) ^ mask(w))) & mask(to) : x
}

export function toSigned(v: bigint, w: number): bigint {
  const x = v & mask(w)
  return bit(x, w - 1) ? x - (1n << BigInt(w)) : x
}

export type OpKind = 'add' | 'sub' | 'skip'

export interface SubStep {
  /** multiplier bit examined (q[0] for v1/v2, lo[j] for radix stage j) */
  bit: number
  op: OpKind
  /** adder inputs/outputs, as bit patterns of `addWidth` bits */
  a: bigint
  b: bigint
  sum: bigint
}

export interface Cycle {
  /** 0 = the accepting edge (registers loaded), 1..N = iterations */
  n: number
  label: string
  regs: { name: string; value: bigint; width: number; note?: string }[]
  steps: SubStep[]
  addWidth: number
  /** v2/radix: how many low product bits are final (retired) after this cycle */
  retired: number
}

export interface Run {
  design: 'v1' | 'v2' | 'radix'
  k: number
  wm: number
  wq: number
  mSigned: boolean
  qSigned: boolean
  cycles: Cycle[]
  product: bigint            // bit pattern, wm + wq bits
  value: bigint              // product as an integer (signed if either operand is signed)
  expected: bigint
}

function finish(r: Omit<Run, 'value' | 'expected'>, m: bigint, q: bigint): Run {
  const pw = r.wm + r.wq
  const signed = r.mSigned || r.qSigned
  const mv = r.mSigned ? toSigned(m, r.wm) : m & mask(r.wm)
  const qv = r.qSigned ? toSigned(q, r.wq) : q & mask(r.wq)
  return { ...r, value: signed ? toSigned(r.product, pw) : r.product & mask(pw), expected: mv * qv }
}

/** v1 textbook: product += multiplicand if multiplier[0]; multiplicand <<= 1; multiplier >>= 1. */
export function runV1(m: bigint, q: bigint, wm: number, wq: number, mSigned: boolean, qSigned: boolean): Run {
  const pw = wm + wq
  let mcand = ext(m, wm, pw, mSigned)
  let mplier = q & mask(wq)
  let prod = 0n
  const cycles: Cycle[] = [{
    n: 0, label: 'load', addWidth: pw, steps: [], retired: 0,
    regs: [{ name: 'multiplicand', value: mcand, width: pw, note: mSigned ? 'sign-extended' : undefined },
      { name: 'multiplier', value: mplier, width: wq }, { name: 'product', value: prod, width: pw }],
  }]
  for (let i = 0; i < wq; i++) {
    const last = i === wq - 1
    const sub = qSigned && last
    const b = Number(bit(mplier, 0))
    const addend = sub ? ((mcand ^ mask(pw)) + 1n) & mask(pw) : mcand
    const sum = (prod + addend) & mask(pw)
    const op: OpKind = b ? (sub ? 'sub' : 'add') : 'skip'
    const before = prod
    if (b) prod = sum
    mcand = (mcand << 1n) & mask(pw)
    mplier >>= 1n
    cycles.push({
      n: i + 1, label: `bit ${i}`, addWidth: pw, retired: 0,
      steps: [{ bit: b, op, a: before, b: b ? addend : 0n, sum: b ? sum : before }],
      regs: [{ name: 'multiplicand', value: mcand, width: pw }, { name: 'multiplier', value: mplier, width: wq },
        { name: 'product', value: prod, width: pw }],
    })
  }
  return finish({ design: 'v1', k: 1, wm, wq, mSigned, qSigned, cycles, product: prod }, m, q)
}

/** v2 / radix 2^k: t = hi ± (lo[j] ? m : 0), k chained steps per cycle; {hi, lo} shifts right by k. */
export function runRadix(m: bigint, q: bigint, wm: number, wq: number, mSigned: boolean, qSigned: boolean, k: number): Run {
  if (wq % k !== 0) throw new Error('the multiplier width must be a multiple of k')
  const mreg = m & mask(wm)
  const mExt = ext(mreg, wm, wm + 1, mSigned)
  let hi = 0n
  let lo = q & mask(wq)
  const nc = wq / k
  const cycles: Cycle[] = [{
    n: 0, label: 'load', addWidth: wm + 1, steps: [], retired: 0,
    regs: [{ name: 'multiplicand', value: mreg, width: wm }, { name: 'hi', value: hi, width: wm },
      { name: 'lo', value: lo, width: wq, note: 'holds the multiplier' }],
  }]
  for (let c = 0; c < nc; c++) {
    const lastCycle = c === nc - 1
    let h = hi
    let r = 0n
    const steps: SubStep[] = []
    for (let j = 0; j < k; j++) {
      const sub = qSigned && lastCycle && j === k - 1
      const opH = ext(h, wm, wm + 1, mSigned)
      const b = Number(bit(lo, j))
      const pp = b ? mExt : 0n
      const addend = sub ? ((pp ^ mask(wm + 1)) + 1n) & mask(wm + 1) : pp
      const t = (opH + addend) & mask(wm + 1)
      steps.push({ bit: b, op: b ? (sub ? 'sub' : 'add') : 'skip', a: opH, b: addend, sum: t })
      r |= (t & 1n) << BigInt(j)
      h = t >> 1n
    }
    hi = h
    lo = wq === k ? r : ((r << BigInt(wq - k)) | (lo >> BigInt(k))) & mask(wq)
    cycles.push({
      n: c + 1, label: k === 1 ? `bit ${c}` : `bits ${c * k}–${c * k + k - 1}`, addWidth: wm + 1, steps, retired: (c + 1) * k,
      regs: [{ name: 'multiplicand', value: mreg, width: wm }, { name: 'hi', value: hi, width: wm }, { name: 'lo', value: lo, width: wq }],
    })
  }
  const product = ((hi << BigInt(wq)) | lo) & mask(wm + wq)
  return finish({ design: k === 1 ? 'v2' : 'radix', k, wm, wq, mSigned, qSigned, cycles, product }, m, q)
}

export const runV2 = (m: bigint, q: bigint, wm: number, wq: number, ms: boolean, qs: boolean) => runRadix(m, q, wm, wq, ms, qs, 1)

export interface CsaRow { j: number; pp: bigint; s: bigint; c: bigint }

/**
 * Carry-save array (unsigned): rows of full adders keep a sum vector S and a carry vector C;
 * every row adds one partial product without propagating carries; one final adder computes S + C.
 */
export function runCarrySave(m: bigint, q: bigint, wm: number, wq: number): { rows: CsaRow[]; product: bigint; expected: bigint } {
  const pw = wm + wq
  const mm = m & mask(wm)
  const qq = q & mask(wq)
  let s = 0n
  let c = 0n
  const rows: CsaRow[] = []
  for (let j = 0; j < wq; j++) {
    const pp = bit(qq, j) ? (mm << BigInt(j)) & mask(pw) : 0n
    const ns = (s ^ c ^ pp) & mask(pw)
    const nc = (((s & c) | (s & pp) | (c & pp)) << 1n) & mask(pw)
    s = ns
    c = nc
    rows.push({ j, pp, s, c })
  }
  return { rows, product: (s + c) & mask(pw), expected: mm * qq }
}
