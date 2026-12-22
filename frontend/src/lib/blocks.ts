import { createContext, useContext } from 'react'

export type BlockStatus = 'active' | 'in_development' | 'planned'

export interface DiscoveredProject {
  name: string; folder: string; rtl: number; sim_json: boolean; sim_results: boolean; sim_configs: number
  sweep: boolean; board_results: boolean; report: boolean
}

export interface Block {
  id: string
  label: string
  folder: string
  status: BlockStatus
  n_designs: number
  widths?: number[]
  sizes?: number[]
  element_widths?: number[]
  inputs: { kind: 'binary' | 'matrix'; operands: string[]; symbol: string }
  discovered: DiscoveredProject[]
  uncommitted: boolean
}

export interface BlockApi {
  blocks: Block[]
  block: Block | null
  setBlock: (id: string) => void
}

export const BlockContext = createContext<BlockApi | null>(null)

export function useBlock(): BlockApi {
  const ctx = useContext(BlockContext)
  if (!ctx) throw new Error('useBlock outside BlockProvider')
  return ctx
}

export const STATUS_LABEL: Record<BlockStatus, string> = {
  active: 'analysed', in_development: 'in development', planned: 'planned',
}
