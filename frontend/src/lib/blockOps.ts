import type { Bits } from './live'

/** What a block computes, for the live forms, result cards and race (backend: verilab/live/ops.py). */
export interface BlockOp {
  id: string
  verb: 'multiply' | 'divide' | 'matmul'
  symbol: string
  names: [string, string]             // operand names ('A', 'B' / 'Dividend', 'Divisor')
  short: [string, string]             // in formulas ('A', 'B' / 'N', 'D')
  op: string                          // 'product' / 'division'
  ops: string                         // 'products' / 'divisions'
  result: string                      // what is checked: 'product' / 'quotient and remainder'
  sharedSign: boolean                 // one SIGNED for both operands
  defaults: { design: string; a: string; b: string }
  swRoutines: string                  // the two Nios routines
  noInstr: string                     // 'multiply' / 'divide' (RV32I has neither)
  hand: string                        // design key of the hand-written routine
  raceDefault: string[] | null        // designs picked for a race at first (null = all hardware designs)
  kindLabel: Record<string, string>   // design kinds -> group buttons
}

const OPS: Record<string, BlockOp> = {
  multiplier: {
    id: 'multiplier', verb: 'multiply', symbol: '×', names: ['A', 'B'], short: ['A', 'B'], op: 'product', ops: 'products',
    result: 'product', sharedSign: false, defaults: { design: 'dad', a: '12345', b: '-678' },
    swRoutines: 'compiler * and hand-written shift-and-add', noInstr: 'multiply', hand: 'sa_sw',
    raceDefault: null, kindLabel: { comb: 'combinational', seq: 'sequential' },
  },
  divider: {
    id: 'divider', verb: 'divide', symbol: '÷', names: ['Dividend', 'Divisor'], short: ['N', 'D'], op: 'division', ops: 'divisions',
    result: 'quotient and remainder', sharedSign: true, defaults: { design: 'rest', a: '123456789', b: '-1234' },
    swRoutines: 'compiler / % and hand-written shift-and-subtract', noInstr: 'divide', hand: 'sd_sw',
    raceDefault: ['ct', 'rest', 'nrst', 'r2', 'p1', 'nrt', 'gss'],
    kindLabel: { comb: 'combinational', seq: 'sequential', pipe: 'pipelined', mdiv: 'multiplicative' },
  },
  matrix: {
    id: 'matrix', verb: 'matmul', symbol: '×', names: ['A', 'B'], short: ['A', 'B'], op: 'matrix product', ops: 'matrix products',
    result: 'matrix product', sharedSign: true, defaults: { design: 'sa', a: '', b: '' },
    swRoutines: 'optimised C and the straightforward i-j-k loop', noInstr: 'multiply', hand: 'mmn_sw',
    raceDefault: ['sa', 'fd'], kindLabel: { systolic: 'systolic array', dot: 'dot-product engine' },
  },
}

export const blockOp = (id: string | undefined): BlockOp => OPS[id ?? ''] ?? OPS.multiplier
export const hasLiveRuns = (id: string | undefined) => !!id && id in OPS

/** Job kind of a target for a block: board.multiply, sim.divide, … */
export const jobKind = (target: 'board' | 'sim' | 'nios', id: string | undefined) => `${target}.${blockOp(id).verb}`

/** The target of a live job kind ('board.divide' -> 'board'), or null for other jobs. */
export function liveTarget(kind: string): 'board' | 'sim' | 'nios' | null {
  const m = /^(board|sim|nios)\.(multiply|divide|matmul)$/.exec(kind)
  return m ? (m[1] as 'board' | 'sim' | 'nios') : null
}

/** Result values of a live run, labelled for display. */
export function resultRows(r: { outputs?: Record<string, Bits>; product?: Bits }, op: BlockOp): { label: string; bits: Bits }[] {
  const outs = r.outputs ?? (r.product ? { product: r.product } : {})
  const [n, d] = op.short
  const label: Record<string, string> = { product: `${n} ${op.symbol} ${d}`, quotient: `q = ${n} / ${d}`, remainder: `r = ${n} mod ${d}` }
  return Object.entries(outs).map(([k, bits]) => ({ label: label[k] ?? k, bits }))
}

/** "−142 r −6" / "8 370 102": the expected result in words, for a mismatch message. */
export function expectedText(e: { outputs?: Record<string, Bits>; value?: string } | undefined, group: (v: string) => string): string {
  if (!e) return ''
  if (e.outputs?.quotient) return `q ${group(e.outputs.quotient.value ?? '')}, r ${group(e.outputs.remainder?.value ?? '')}`
  return group(e.value ?? e.outputs?.product?.value ?? '')
}
