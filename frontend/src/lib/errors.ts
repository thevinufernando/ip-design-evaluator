import { useEffect, useState } from 'react'
import { getJSON } from './api'

export interface ErrorDesc { code: string; title: string; category: string; category_label: string; hint: string }
interface Catalog { categories: Record<string, string>; errors: Record<string, ErrorDesc> }

let cache: Catalog | null = null
let pending: Promise<Catalog> | null = null

/** The backend's error catalogue (GET /api/errors), fetched once per page load. */
export function useErrorCatalog(): Catalog | null {
  const [cat, setCat] = useState<Catalog | null>(cache)
  useEffect(() => {
    if (cache) return
    pending ??= getJSON<Catalog>('/api/errors').then((c) => (cache = c))
    pending.then(setCat).catch(() => { pending = null })
  }, [])
  return cat
}
