/**
 * Step models of the two matrix multipliers (data flow, not gate timing), written after the RTL header comments:
 *   systolic  matrix_multiplier/2d_systolic_array/rtl/systolic_mm.sv: output-stationary N x N PEs; row i of A enters
 *             from the left delayed by i cycles, column j of B from the top delayed by j (the skew), so A[i][k] and
 *             B[k][j] meet in PE(i, j) at wavefront t = i + j + k; every operand is reused by N PEs.
 *   fused     .../pipelined_fused_dot-product_engine/rtl/fused_dot_mm.sv: one dot-product unit; every cycle one element
 *             C[i][j] = sum_k A[i][k] * B[k][j], all N*W partial-product rows reduced by one pipelined tree.
 * Values are exact BigInt; the final matrices are checked against the plain triple loop.
 */

export type M = bigint[][]

export const matMul = (a: M, b: M): M => a.map((row, i) => b[0].map((_, j) => row.reduce((s, _x, k) => s + a[i][k] * b[k][j], 0n)))

export interface PeState { a: bigint | null; b: bigint | null; k: number | null; acc: bigint }

export interface SystolicFrame { t: number; pe: PeState[][]; macs: number }

/** Wavefronts t = 0 .. 3N-3: what every PE multiplies and its accumulator after the step. */
export function systolicRun(a: M, b: M): SystolicFrame[] {
  const n = a.length
  const acc: bigint[][] = a.map((r) => r.map(() => 0n))
  const frames: SystolicFrame[] = [{ t: -1, pe: acc.map((r) => r.map(() => ({ a: null, b: null, k: null, acc: 0n }))), macs: 0 }]
  for (let t = 0; t <= 3 * n - 3; t++) {
    let macs = 0
    const pe = acc.map((row, i) => row.map((_, j) => {
      const k = t - i - j
      if (k >= 0 && k < n) {
        acc[i][j] += a[i][k] * b[k][j]
        macs++
        return { a: a[i][k], b: b[k][j], k, acc: acc[i][j] }
      }
      return { a: null, b: null, k: null, acc: acc[i][j] }
    }))
    frames.push({ t, pe, macs })
  }
  return frames
}

export interface FusedFrame { e: number; i: number; j: number; products: bigint[]; sum: bigint; done: number }

/** One frame per element of C (row-major), as the engine produces one element per clock. */
export function fusedRun(a: M, b: M): FusedFrame[] {
  const n = a.length
  const frames: FusedFrame[] = []
  for (let e = 0; e < n * n; e++) {
    const i = Math.floor(e / n), j = e % n
    const products = a[i].map((x, k) => x * b[k][j])
    frames.push({ e, i, j, products, sum: products.reduce((s, p) => s + p, 0n), done: e + 1 })
  }
  return frames
}

/** Rows of partial-product bits one Dadda tree reduces for one element (N products of W x W bits). */
export const fusedTreeRows = (n: number, w: number) => n * w
