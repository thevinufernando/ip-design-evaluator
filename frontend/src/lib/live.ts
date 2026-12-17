import { useEffect, useState } from 'react'
import { getJSON } from './api'

export interface Design {
  key: string
  label: string
  kind: 'comb' | 'seq' | 'sw'
  project: string | null
  color: string
  principle: string
  bits_per_cycle?: number
}

export interface Bits { value?: string; hex: string; bin: string; width: number; signed?: boolean }

export interface BuildInfo {
  name: string; project: string; wa: number; wb: number; a_signed: boolean; b_signed: boolean; suffix: string | null
  range_a?: string; range_b?: string
  stored?: { status: string; vectors_checked: number; latency_cycles: number; ii_cycles: number; throughput_mops: number; timestamp: string } | null
}

export interface BoardPlan {
  design: string; label: string; kind: string; color: string; a: string; b: string
  build: BuildInfo; alternatives: string[]
  operands: { a: Bits; b: Bits }
  expected: Bits
}

export interface BoardResult {
  design: string; label: string; kind: string; color: string; target: 'board'
  build: BuildInfo
  operands: { a: Bits; b: Bits }
  product: Bits; expected: Bits; match: boolean; all_correct: boolean
  status_flags: { done: boolean; timeout: boolean; spurious: boolean }
  latency_cycles: number; latency_ns: number | null; clk_mhz: number
  burst: null | {
    n: number; burst_cycles: number; first_latency: number; stall_cycles: number; ii_cycles: number | null
    throughput_mops: number | null; checked: number; errors: number; error_samples: string[]
  }
  stored: BuildInfo['stored']
  agrees_with_stored: boolean | null
  timing: { programmed: boolean; link_reused: boolean; program_s?: number; link_s?: number; compute_s?: number; burst_s?: number }
  dut: Record<string, number | boolean | string>
}

export interface ApiError { code: string; message: string; hint: string }

export function useDesigns(block = 'multiplier') {
  const [designs, setDesigns] = useState<Design[]>([])
  useEffect(() => {
    getJSON<{ data: Design[] }>(`/api/blocks/${block}/designs`).then((r) => setDesigns(r.data)).catch(() => setDesigns([]))
  }, [block])
  return designs
}

/** Debounced dry-run plan of a board product: which build would run, or why none can. */
export function useBoardPlan(design: string, a: string, b: string) {
  const key = design && a.trim() && b.trim() ? JSON.stringify([design, a, b]) : ''
  const [res, setRes] = useState<{ key: string; plan: BoardPlan | null; error: ApiError | null }>({ key: '', plan: null, error: null })
  useEffect(() => {
    if (!key) return
    const ctl = new AbortController()
    const t = window.setTimeout(async () => {
      try {
        const r = await fetch('/api/live/board/plan', {
          method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ design, a, b }), signal: ctl.signal,
        })
        const body = await r.json()
        setRes(r.ok ? { key, plan: body, error: null } : { key, plan: null, error: body.detail as ApiError })
      } catch (e) {
        if ((e as Error).name !== 'AbortError') setRes({ key, plan: null, error: { code: 'network', message: 'Backend unreachable', hint: '' } })
      }
    }, 300)
    return () => { ctl.abort(); window.clearTimeout(t) }
  }, [key, design, a, b])
  const current = key !== '' && res.key === key
  return { plan: current ? res.plan : null, error: current ? res.error : null, loading: key !== '' && !current }
}

/** Split a long decimal string in groups of 3 with thin spaces for reading. */
export function groupDigits(v: string): string {
  const neg = v.startsWith('-')
  const d = neg ? v.slice(1) : v
  return (neg ? '−' : '') + d.replace(/\B(?=(\d{3})+(?!\d))/g, '\u202f')
}
