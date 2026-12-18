import { useEffect, useState } from 'react'
import { getJSON, toErrorInfo, type ErrorInfo } from './api'

export interface Stored<T> { data: T; origin: 'stored'; commit: string | null; commit_date: string | null }

/** GET a JSON endpoint; null url = skip. Results are kept per url (no stale data after a url change). */
export function useJSON<T>(url: string | null) {
  const [state, setState] = useState<{ url: string | null; res: T | null; error: ErrorInfo | null }>({ url: null, res: null, error: null })
  useEffect(() => {
    if (!url) return
    let alive = true
    getJSON<T>(url)
      .then((res) => alive && setState({ url, res, error: null }))
      .catch((e) => alive && setState({ url, res: null, error: toErrorInfo(e) }))
    return () => { alive = false }
  }, [url])
  const current = state.url === url
  return { res: current ? state.res : null, error: current ? state.error : null, loading: !!url && !current }
}

/** A stored-results endpoint: {origin: 'stored', commit, data}. */
export function useStored<T>(url: string | null) {
  return useJSON<Stored<T>>(url)
}
