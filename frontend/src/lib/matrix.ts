import type { BuildInfo, Waveform } from './live'
import { analyseOperand } from './operand'

/** Matrix multiplier live runs (backend verilab/live/matrix.py, nios.py plan_matrix, race.py plan_matrix). */
export const SIZES = [3, 5, 7]
export const ELEMENT_WIDTHS = [8, 16]

export type Grid = string[][]

export interface MatInput { n: number; a: Grid; b: Grid; signed: boolean | null; width: number | null }

export interface MatCommon {
  block: 'matrix'; design: string; label: string; kind: string; color: string
  n: number; w: number; signed: boolean; cw: number; a: Grid; b: Grid; expected: { c: Grid }; macs: number
}

export interface MatBoardPlan extends MatCommon {
  build: BuildInfo & { n: number }
}

export interface MatSimPlan extends MatCommon {
  module: string; generics: Record<string, number>; expected_cycles: number | null
}

export interface MatNiosPlan {
  n: number; w: number; signed: boolean; routines: string[]; expected: { c: Grid }
  stored: Record<string, { net_min: number; net_mean_random: number; net_max: number; cycles_per_mac_random: number }>
}

export interface MatBoardResult extends MatCommon {
  mock?: boolean
  target: 'board'; build: { name: string; n: number; wa: number; a_signed: boolean }
  c: Grid; match: boolean; wrong: [number, number][]; all_correct: boolean
  status_flags: { done: boolean; timeout: boolean; spurious: boolean }
  latency_cycles: number; latency_ns: number | null; clk_mhz: number
  burst: null | { matrices: number; rows: number; ii_cycles: number | null; errors: number; error_samples: string[]
    throughput_mmat: number | null; gmac_per_s: number | null; burst_cycles: number; stall_cycles: number }
  stored: { latency_cycles: number; ii_cycles: number; vectors_checked: number; timestamp: string } | null
  agrees_with_stored: boolean | null
  timing: { programmed: boolean; link_reused: boolean; program_s?: number; link_s?: number; burst_s?: number }
  dut: Record<string, number | boolean | string>
}

export interface MatSimResult extends MatCommon {
  target: 'sim'; module: string; generics: Record<string, number>
  c: Grid; match: boolean; wrong: [number, number][]; all_correct: boolean
  latency_cycles: number; expected_cycles: number | null; cycles_ok: boolean | null; clk_mhz: number; latency_ns: number
  trace: Waveform | null; testbench: string; sources: string[]
  timing: { compiled: boolean; compile_s: number; sim_s: number }
}

export interface MatRoutine {
  name: string; impl: 'optimised' | 'straightforward'; label: string; c: Grid; match: boolean; wrong: [number, number][]
  net_cycles: number[]; net_min: number; net_max: number; deterministic: boolean; time_us: number; cycles_per_mac: number
  stored: { net_min: number; net_mean_random: number; net_max: number } | null; within_stored_range: boolean | null
}

export interface MatNiosResult {
  mock?: boolean
  target: 'nios'; block: 'matrix'; n: number; w: number; signed: boolean; a: Grid; b: Grid; expected: { c: Grid }; macs: number
  routines: MatRoutine[]; all_correct: boolean
  calibration: { median: number; naive_median: number; stored: number | null }
  hardware_reference: { design: string; label: string; board_latency_cycles: number; board_ii_cycles: number | null } | null
  program: { identical_to_baseline: boolean | null; cached: boolean }
  timing: { programmed: boolean; build_cached: boolean; build_s: number; program_s?: number; gdb_s?: number }
}

export const emptyGrid = (n: number, v = '0'): Grid => Array.from({ length: n }, () => Array.from({ length: n }, () => v))
export const identity = (n: number): Grid => Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => (i === j ? '1' : '0')))

/** Random elements with the bench's distribution: full width or a random bit length, negated half the time when signed. */
export function randomGrid(n: number, w: number, signed: boolean): Grid {
  const one = () => {
    const bits = Math.random() < 0.5 ? w : 1 + Math.floor(Math.random() * w)
    let v = Math.floor(Math.random() * 2 ** (signed ? Math.min(bits, w - 1) : bits))
    if (signed && Math.random() < 0.5) v = -v
    return String(v)
  }
  return Array.from({ length: n }, () => Array.from({ length: n }, one))
}

/** Resize a grid to n x n, keeping what fits (new cells 0). */
export function resize(g: Grid, n: number): Grid {
  return Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => g[i]?.[j] ?? '0'))
}

/** Client-side cell check (the backend re-checks): whole number. */
export const cellError = (s: string): string | null => {
  const o = analyseOperand(s)
  return o.ok ? null : o.empty ? 'empty' : o.error ?? 'not an integer'
}

export const gridOk = (g: Grid) => g.every((r) => r.every((c) => !cellError(c)))

export function matBody(v: MatInput) {
  return { n: v.n, a: v.a, b: v.b, ...(v.signed != null ? { signed: v.signed } : {}), ...(v.width ? { width: v.width } : {}) }
}

export const initialMatrices = (): MatInput => ({ n: 3, a: randomGrid(3, 8, true), b: randomGrid(3, 8, true), signed: null, width: null })
