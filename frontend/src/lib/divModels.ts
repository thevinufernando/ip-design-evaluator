/**
 * Step models of the divider datapaths, written after the design project's RTL so the Design Explorer
 * can step through them (pure functions on BigInt, verified against exact RISC-V results):
 *   restoring      sequential_divider/rtl/v1_restoring/seq_div_restoring.sv     L = WN + 1
 *   non-restoring  sequential_divider/rtl/v2_nonrestoring/seq_div_nonrestoring.sv L = WN + 2
 *   radix 2^k      sequential_divider/rtl/v3_radix/seq_div_radix.sv              L = ceil(WN/k) + 2
 *   combinational  shift_and_substract_core/rtl/div_shift_sub_core.sv (WN restoring rows; ARCH 1 trims them)
 *   pipelined      array_divider/rtl/div_pipe_array.sv (rows grouped k per stage) L = ceil(WN/k) + 2, II = 1
 *   multiplicative multiplicative_divider/scripts/mdiv_model.py (bit-accurate reference of the RTL)
 * Unsigned cores; signed = sign-magnitude around the core, with the RISC-V results
 * (b = 0 -> q = all ones, r = dividend; MIN / -1 -> q = MIN, r = 0).
 */

const mask = (w: number) => (1n << BigInt(w)) - 1n
const bitOf = (v: bigint, i: number) => Number((v >> BigInt(i)) & 1n)
const abs = (v: bigint) => (v < 0n ? -v : v)

export function toSigned(v: bigint, w: number): bigint {
  const x = v & mask(w)
  return bitOf(x, w - 1) ? x - (1n << BigInt(w)) : x
}

/** RISC-V / C quotient and remainder (values) of WN / WD-bit operands. */
export function riscvDivide(n: bigint, d: bigint, wn: number, wd: number, signed: boolean): { q: bigint; r: bigint } {
  if (d === 0n) return { q: signed ? -1n : mask(wn), r: signed ? toSigned(BigInt.asUintN(wd, n), wd) : n & mask(wd) }   // r = dividend, low WD bits
  let q = abs(n) / abs(d)
  if ((n < 0n) !== (d < 0n)) q = -q
  const r = n - q * d
  const qw = signed ? toSigned(BigInt.asUintN(wn, q), wn) : BigInt.asUintN(wn, q)      // MIN / -1 wraps
  const rw = signed ? toSigned(BigInt.asUintN(wd, r), wd) : BigInt.asUintN(wd, r)
  return { q: qw, r: rw }
}

export interface DivStep {
  row: number          // dividend bit consumed (WN-1 .. 0, MSB first)
  x: bigint            // 2·R + next dividend bit (value)
  op: 'sub' | 'add'    // restoring: always a trial subtraction; non-restoring: by the sign of R
  res: bigint          // x − D or x + D (value)
  qbit: number
  rem: bigint          // R after the step (value)
  restored?: boolean   // restoring: the trial did not fit, R keeps x
  width?: number       // combinational ARCH 1: subtractor width of this row
}

export interface DivCycle {
  n: number
  label: string
  rem: bigint          // R (value; negative possible for non-restoring)
  q: bigint            // Q register (dividend bits leaving at the top, quotient bits entering at the bottom)
  retired: number      // quotient bits in Q
  steps: DivStep[]
  fix?: { before: bigint; after: bigint }
}

export interface DivRun {
  kind: 'restoring' | 'nonrestoring' | 'radix' | 'comb' | 'pipe'
  wn: number; wd: number; signed: boolean; k: number
  nMag: bigint; dMag: bigint; nNeg: boolean; dNeg: boolean
  cycles: DivCycle[]
  remW: number                    // displayed width of R
  qPattern: bigint; rPattern: bigint
  q: bigint; r: bigint            // final values (signed when signed)
  expected: { q: bigint; r: bigint }
  latency: number; ii: number
  special: string | null
}

function magnitudes(n: bigint, d: bigint, wn: number, wd: number, signed: boolean) {
  const nv = signed ? toSigned(n, wn) : n & mask(wn)
  const dv = signed ? toSigned(d, wd) : d & mask(wd)
  return { nv, dv, nMag: abs(nv), dMag: abs(dv), nNeg: nv < 0n, dNeg: dv < 0n }
}

function finish(base: Omit<DivRun, 'q' | 'r' | 'expected' | 'special' | 'qPattern' | 'rPattern'>, qu: bigint, ru: bigint, nv: bigint, dv: bigint): DivRun {
  const { wn, wd, signed } = base
  const expected = riscvDivide(nv, dv, wn, wd, signed)
  let q: bigint, r: bigint, special: string | null = null
  if (dv === 0n) {
    q = signed ? -1n : mask(wn); r = signed ? toSigned(BigInt.asUintN(wd, nv), wd) : nv & mask(wd)
    special = 'divide by zero: every trial "fits", so q = all ones and r = the dividend (RISC-V result)'
  } else {
    const qs = base.nNeg !== base.dNeg ? -qu : qu
    const rs = base.nNeg ? -ru : ru
    q = signed ? toSigned(BigInt.asUintN(wn, qs), wn) : qs & mask(wn)
    r = signed ? toSigned(BigInt.asUintN(wd, rs), wd) : rs & mask(wd)
    if (signed && base.nNeg && dv === -1n && nv === -(1n << BigInt(wn - 1))) special = 'MIN / −1 overflows: the quotient wraps to MIN, r = 0 (RISC-V result)'
  }
  return { ...base, q, r, expected, special, qPattern: BigInt.asUintN(wn, q), rPattern: BigInt.asUintN(wd, r) }
}

/** Restoring rows: unsigned n (WN bits) / d (WD bits); one row per dividend bit, MSB first. */
function restoringRows(n: bigint, d: bigint, wn: number, wd: number, trimmed = false): { rows: DivStep[]; q: bigint; r: bigint } {
  let rem = 0n, q = 0n
  const rows: DivStep[] = []
  for (let s = 0; s < wn; s++) {
    const i = wn - 1 - s
    const x = 2n * rem + BigInt(bitOf(n, i))
    const res = x - d
    const fits = res >= 0n
    rem = fits ? res & mask(wd) : x & mask(wd)        // d = 0: the WD-bit register keeps the low bits
    q = (q << 1n) | (fits ? 1n : 0n)
    rows.push({ row: i, x, op: 'sub', res, qbit: fits ? 1 : 0, rem, restored: !fits, width: trimmed ? Math.min(s + 1, wd + 1) : wd + 1 })
  }
  return { rows, q, r: rem }
}

export function runRestoring(n: bigint, d: bigint, wn: number, wd: number, signed: boolean): DivRun {
  const m = magnitudes(n, d, wn, wd, signed)
  const { rows, q, r } = restoringRows(m.nMag, m.dMag, wn, wd)
  const cycles: DivCycle[] = [{ n: 0, label: 'load', rem: 0n, q: m.nMag, retired: 0, steps: [] }]
  let qr = m.nMag
  rows.forEach((s, j) => {
    qr = ((qr << 1n) | BigInt(s.qbit)) & mask(wn)
    cycles.push({ n: j + 1, label: `dividend bit ${s.row}`, rem: s.rem, q: qr, retired: j + 1, steps: [s] })
  })
  return finish({ kind: 'restoring', wn, wd, signed, k: 1, ...pick(m), cycles, remW: wd, latency: wn + 1, ii: wn + 1 }, q, r, m.nv, m.dv)
}

/** Non-restoring (k = 1) and radix 2^k: k add/subtract steps per clock, one correction cycle at the end. */
export function runNonRestoring(n: bigint, d: bigint, wn: number, wd: number, signed: boolean, k = 1): DivRun {
  const m = magnitudes(n, d, wn, wd, signed)
  const iter = Math.ceil(wn / k)
  const wnp = iter * k                                   // dividend zero-extended to ITER·k bits
  const dzero = m.dMag === 0n
  let rem = 0n, qr = m.nMag
  const cycles: DivCycle[] = [{ n: 0, label: 'load', rem: 0n, q: qr, retired: 0, steps: [] }]
  for (let c = 0; c < iter; c++) {
    const steps: DivStep[] = []
    for (let j = 0; j < k; j++) {
      const idx = wnp - 1 - (c * k + j)
      const x = 2n * rem + BigInt(bitOf(m.nMag, idx))
      const op = rem >= 0n ? 'sub' : 'add'
      let res = op === 'sub' ? x - m.dMag : x + m.dMag
      if (dzero) res = BigInt.asIntN(wd + 1, res)        // R is WD+1 bits wide in the RTL
      const qbit = res >= 0n || dzero ? 1 : 0
      rem = res
      steps.push({ row: idx, x, op, res, qbit, rem })
    }
    qr = ((qr << BigInt(k)) | BigInt(steps.reduce((acc, s) => (acc << 1) | s.qbit, 0))) & mask(wnp)
    cycles.push({ n: c + 1, label: k === 1 ? `dividend bit ${steps[0].row}` : `dividend bits ${steps[0].row}…${steps[k - 1].row}`, rem, q: qr, retired: Math.min(wnp, (c + 1) * k), steps })
  }
  const before = rem
  if (rem < 0n) rem += m.dMag                             // correction: add D back once
  cycles.push({ n: iter + 1, label: 'correction', rem, q: qr, retired: wnp, steps: [], fix: { before, after: rem } })
  const r = dzero ? m.nMag & mask(wd) : rem
  return finish({ kind: k === 1 ? 'nonrestoring' : 'radix', wn, wd, signed, k, ...pick(m), cycles, remW: wd + 1, latency: iter + 2, ii: iter + 2 },
    qr & mask(wn), r, m.nv, m.dv)
}

/** Combinational array (all rows settle in one clock) or the pipelined array (a register every k rows). */
export function runArray(n: bigint, d: bigint, wn: number, wd: number, signed: boolean, opts: { trimmed?: boolean; k?: number } = {}): DivRun {
  const m = magnitudes(n, d, wn, wd, signed)
  const { rows, q, r } = restoringRows(m.nMag, m.dMag, wn, wd, opts.trimmed)
  const pipe = opts.k != null
  const cycles: DivCycle[] = [{ n: 0, label: 'operands', rem: 0n, q: m.nMag, retired: 0, steps: [] }]
  rows.forEach((s, j) => cycles.push({ n: j + 1, label: `row ${j}`, rem: s.rem, q: 0n, retired: j + 1, steps: [s] }))
  const k = opts.k ?? 1
  return finish({ kind: pipe ? 'pipe' : 'comb', wn, wd, signed, k, ...pick(m), cycles, remW: wd,
    latency: pipe ? Math.ceil(wn / k) + 2 : 1, ii: 1 }, q, r, m.nv, m.dv)
}

const pick = (m: ReturnType<typeof magnitudes>) => ({ nMag: m.nMag, dMag: m.dMag, nNeg: m.nNeg, dNeg: m.dNeg })

// --------------------------------------------------------------------------- multiplicative (mdiv_model.py)
export const MDIV_G = 4          // guard bits beyond the quotient width
export const MDIV_P = 8          // table index bits (2^P entries)

export function mdivIterations(wn: number, p = MDIV_P): number {
  let bits = p + 1, it = 0
  while (bits < wn + 1) { bits = 2 * bits - 1; it++ }
  return it
}

const tableCache = new Map<number, bigint[]>()
export function mdivTable(p = MDIV_P): bigint[] {
  let t = tableCache.get(p)
  if (!t) {
    const tb = BigInt(p + 2)
    t = Array.from({ length: 2 ** p }, (_, i) => ((1n << (tb + BigInt(p) + 3n)) / ((1n << BigInt(p + 1)) + 2n * BigInt(i) + 1n) + 1n) / 2n)
    tableCache.set(p, t)
  }
  return t
}

export interface MdivStep { label: string; detail: string; value?: bigint; frac?: number }

export interface MdivRun {
  algo: 'nr' | 'gs'; wn: number; wd: number; signed: boolean
  s: number; idx: number; iters: number; f: number
  steps: MdivStep[]
  qEstimate: bigint; corrections: number; products: number
  q: bigint; r: bigint; expected: { q: bigint; r: bigint }; special: string | null
}

const bitLength = (v: bigint) => (v === 0n ? 0 : v.toString(2).length)

/** The unsigned core of mdiv_model.divide(), with a trace of every step (exact port, same rounding). */
export function runMdiv(n: bigint, d: bigint, wn: number, wd: number, signed: boolean, algo: 'nr' | 'gs', g = MDIV_G, p = MDIV_P): MdivRun {
  const m = magnitudes(n, d, wn, wd, signed)
  const expected = riscvDivide(m.nv, m.dv, wn, wd, signed)
  const steps: MdivStep[] = []
  const F = wn + g
  const f = BigInt(F)
  const frac = (v: bigint) => Number(v) / 2 ** F
  if (m.dMag === 0n) {
    steps.push({ label: 'bypass', detail: 'd = 0: the divider skips the iterations and returns the RISC-V result' })
    const q = signed ? -1n : mask(wn), r = signed ? toSigned(BigInt.asUintN(wd, m.nv), wd) : m.nv & mask(wd)
    return { algo, wn, wd, signed, s: 0, idx: 0, iters: 0, f: F, steps, qEstimate: q, corrections: 0, products: 0, q, r, expected,
      special: 'divide by zero: bypass, q = all ones and r = the dividend (RISC-V result)' }
  }
  const nn0 = m.nMag, dd0 = m.dMag
  const two = 2n << f
  const s = wd - bitLength(dd0)
  const dn = dd0 << BigInt(s)
  let df: bigint
  if (F >= wd) df = dn << BigInt(F - wd)
  else { const lost = dn & mask(wd - F); df = (dn >> BigInt(wd - F)) + (lost ? 1n : 0n) }
  const idx = Number(wd - 1 >= p ? (dn >> BigInt(wd - 1 - p)) & mask(p) : (dn << BigInt(p - (wd - 1))) & mask(p))
  const tb = p + 2
  const t = mdivTable(p)[idx]
  let x = F >= tb ? t << BigInt(F - tb) : t >> BigInt(tb - F)
  const nf = nn0 << BigInt(g)
  const it = mdivIterations(wn, p)
  let products = 0
  const mul = (a: bigint, b: bigint) => { products++; return a * b }
  steps.push({ label: 'normalize', detail: `s = ${s} leading zeros of d: D = d·2^${s} / 2^${wd} ∈ [0.5, 1), kept with F = ${F} fraction bits`, value: df, frac: frac(df) })
  steps.push({ label: 'table', detail: `index = the ${p} bits of D below its leading one = ${idx} → X₀ ≈ 1/D`, value: x, frac: frac(x) })
  let qp: bigint
  if (algo === 'nr') {
    for (let i = 0; i < it; i++) {
      const tt = mul(df, x) >> f
      const e = two - tt
      x = mul(x, e) >> f
      steps.push({ label: `iteration ${i + 1}`, detail: 'X ← X·(2 − D·X): two dependent products, the correct bits double', value: x, frac: frac(x) })
    }
    qp = mul(nf, x) >> BigInt(2 * F - wn - s + wd)
    steps.push({ label: 'quotient', detail: 'q′ = N·X, shifted back by the normalisation', value: qp })
  } else {
    let nn = mul(nf, x) >> f
    let dd = mul(df, x) >> f
    steps.push({ label: 'start', detail: 'N₀ = N·X₀, D₀ = D·X₀ (two independent products)', value: dd, frac: frac(dd) })
    for (let i = 0; i < it; i++) {
      const fi = two - dd
      nn = mul(nn, fi) >> f
      dd = mul(dd, fi) >> f
      steps.push({ label: `iteration ${i + 1}`, detail: 'Fᵢ = 2 − Dᵢ; N ← N·Fᵢ and D ← D·Fᵢ in parallel: D → 1, N → n/d', value: dd, frac: frac(dd) })
    }
    qp = nn >> BigInt(F - wn - s + wd)
    steps.push({ label: 'quotient', detail: 'q′ = N, shifted back by the normalisation', value: qp })
  }
  let r = nn0 - mul(qp, dd0)
  let k = 0
  while (r < 0n) { qp -= 1n; r += dd0; k++ }
  while (r >= dd0) { qp += 1n; r -= dd0; k++ }
  steps.push({ label: 'correction', detail: k ? `r = n − q′·d was out of range: ${k} correction step${k > 1 ? 's' : ''} (q′ ${k > 0 ? '±' : ''}1)` : 'r = n − q′·d is already in [0, d): no correction', value: qp })
  const qs = m.nNeg !== m.dNeg ? -qp : qp
  const rs = m.nNeg ? -r : r
  const q = signed ? toSigned(BigInt.asUintN(wn, qs), wn) : qs & mask(wn)
  const rr = signed ? toSigned(BigInt.asUintN(wd, rs), wd) : rs & mask(wd)
  const special = signed && m.dv === -1n && m.nv === -(1n << BigInt(wn - 1)) ? 'MIN / −1 overflows: the quotient wraps to MIN, r = 0 (RISC-V result)' : null
  return { algo, wn, wd, signed, s, idx, iters: it, f: F, steps, qEstimate: qp, corrections: k, products, q, r: rr, expected, special }
}
