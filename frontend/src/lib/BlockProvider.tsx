import { useCallback, useEffect, useMemo, useState } from 'react'
import { getJSON } from './api'
import { BlockContext, type Block, type BlockApi } from './blocks'

const initial = () => new URLSearchParams(location.search).get('block') ?? 'multiplier'

/** The block list (re-read every 30 s, so new results in the design project appear) and the selected block (?block=). */
export function BlockProvider({ children }: { children: React.ReactNode }) {
  const [blocks, setBlocks] = useState<Block[]>([])
  const [selected, setSelected] = useState(initial)

  useEffect(() => {
    let alive = true
    const load = () => getJSON<{ data: Block[] }>('/api/blocks').then((r) => alive && setBlocks(r.data)).catch(() => undefined)
    load()
    const t = window.setInterval(load, 30000)
    return () => { alive = false; window.clearInterval(t) }
  }, [])

  const setBlock = useCallback((id: string) => {
    setSelected(id)
    const u = new URL(location.href)
    u.searchParams.set('block', id)
    history.replaceState(null, '', u)
  }, [])

  const api = useMemo<BlockApi>(() => ({
    blocks, block: blocks.find((b) => b.id === selected) ?? blocks[0] ?? null, setBlock,
  }), [blocks, selected, setBlock])
  return <BlockContext.Provider value={api}>{children}</BlockContext.Provider>
}
