import type { ErrorInfo } from './api'
import type { BoardPlan } from './live'

export type RaceTarget = 'board' | 'sim' | 'nios'

export interface RaceStored {
  board_latency_cycles: number | null; board_ii_cycles: number | null; board_source: 'board' | 'formula' | null
  meets_50mhz: number | null; fit: number | null; le: number | null; fmax_mhz: number | null
  latency_ns: number | null; throughput_mops: number | null; throughput_mdivs?: number | null
}

export interface RaceTargetPlan { ok: boolean; plan?: (BoardPlan & Record<string, unknown>) | null; error?: ErrorInfo }

export interface RaceLane {
  design: string; label: string; kind: 'comb' | 'seq' | 'pipe' | 'mdiv' | 'systolic' | 'dot' | 'sw'; color: string; width: number
  n?: number                         // matrix: N (width = element width)
  routine?: string
  stored: RaceStored | null
  targets: Partial<Record<RaceTarget, RaceTargetPlan>>
}

export interface RacePlan {
  block?: string; symbol?: string; jobs?: Record<RaceTarget, string>; n?: number
  a: string | string[][]; b: string | string[][]; width: number; signed: boolean; targets: RaceTarget[]
  lanes: RaceLane[]; nios: RaceTargetPlan | null; clock_mhz: number
}

/** Rough wall-clock estimate of a race (shown before it starts). */
export function estimateSeconds(plan: RacePlan): number {
  const board = plan.lanes.filter((l) => l.targets.board?.ok).length
  const sim = plan.lanes.filter((l) => l.targets.sim?.ok).length
  const boardS = board * 5 + (plan.nios?.ok ? 12 : 0)          // reprogram + link per design; one Nios run
  const simS = sim * 5
  return Math.max(boardS, simS)                               // the board and simulator lanes run in parallel
}
