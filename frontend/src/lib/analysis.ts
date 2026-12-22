/** Stored analysis data (summary.csv rows and the derived facts of /api/blocks/{b}/analysis). */
export interface SummaryRow {
  design: string; label: string; kind: 'comb' | 'seq' | 'pipe' | 'mdiv' | 'sw'; width: number; fit?: number | null
  le: number | null; le_pct: number | null; registers: number | null; fmax_mhz: number | null; logic_levels: number | null
  board_latency_cycles: number | null; board_ii_cycles: number | null; board_source: 'board' | 'formula' | null
  board_mops: number | null; meets_50mhz: number | null; measured_window_ns: number | null; sta_window_ns: number | null
  latency_ns: number | null; throughput_mops: number | null; area_time_le_ns: number | null; mops_per_kle: number | null
  speedup_vs_c_board: number | null; speedup_vs_c_time: number | null; color: string
  // divider columns (summary.csv of divider/analysis)
  board_mdivs?: number | null; throughput_mdivs?: number | null; mdivs_per_kle?: number | null
  speedup_vs_c_worst_board?: number | null; sw_worst_cycles?: number | null
  // matrix columns: n = matrix size, width = element width, signed, pipe_p, gmac_per_s ...
  n?: number; signed?: number | null; elem_width?: number
  [k: string]: unknown
}

/** Per-block column names and words (registry blocks[].metrics). */
export interface Metrics { board_throughput: string; throughput: string; per_kle: string; op: string; ops: string; symbol: string; outputs: string[] }

export interface OptionPoint { le: number | null; fmax_mhz: number | null; levels: number | null; fit: boolean; config: string }
export interface OptionPair {
  design: string; label: string; wa: number; wb: number; signed: boolean | null
  a: OptionPoint; b: OptionPoint; le_change_pct: number | null; fmax_change_pct: number | null
}
export interface OptionGroup { key: string; title: string; a_label: string; b_label: string; pairs: OptionPair[] }

export interface DelayRow {
  name: string; design: string; project: string; wa: number; wb: number; a_signed: number; b_signed: number; suffix: string | null
  window_core_ns: number; logic_delay_ns: number; window_50pct_ns: number; window_90pct_ns: number
  sta_slow_85c_window_ns: number; sta_slow_0c_window_ns: number; sta_fast_0c_window_ns: number
  measured_vs_slow85_pct: number; vectors_per_point: number; status: string
}

export interface Headline {
  device_le: number
  fastest: { design: string; label: string; width: number; measured_ns: number; latency_ns_sta: number; board_cycles: { cycles: number; max_width: number } | null } | null
  smallest: Record<string, { design: string; label: string; le: number }>
  smallest_design: string | null
  no_fit: { design: string; label: string; width: number; le: number }[]
  dominated: { design: string; by: string; label: string; by_label: string; widths: number[] }[]
  software: { label: string; cycles_min: number; cycles_max: number; speedup_min: number; speedup_max: number
    worst_cycles_max?: number | null; speedup_worst_min?: number | null; speedup_worst_max?: number | null; scope?: string } | null
  op?: string; ops?: string
  sta_vs_measured: { square_unsigned: { min: number; max: number; n: number } | null; all_probes: { min: number; max: number; n: number } | null }
}

export interface Analysis {
  headline: Headline; options: OptionGroup[]; delay: DelayRow[]
  metrics?: Metrics | null; default_shown?: string[] | null; axis?: 'width' | 'n'
  nios: { le?: number; registers?: number; m9k?: number; fmax_mhz?: number } | null
}

export interface CurvePoint { ns: number; err: number | null; ref_err: number | null; n: number; frac: number | null }
export interface DelayCurve { name: string; design: string; step_ns: number; window_core_ns: number; window_50pct_ns: number; window_90pct_ns: number; fine: CurvePoint[]; coarse: CurvePoint[] }

export type PerfView = 'board' | 'own'
