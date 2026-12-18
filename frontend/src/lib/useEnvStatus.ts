import { useCallback, useEffect, useRef, useState } from 'react'
import { getJSON, toErrorInfo, type EnvStatus } from './api'

/** Polls /api/env (faster while checks are running); pauses while the tab is hidden. */
export function useEnvStatus(intervalMs = 5000) {
  const [status, setStatus] = useState<EnvStatus | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [rechecking, setRechecking] = useState(false)
  const timer = useRef<number | undefined>(undefined)

  const load = useCallback(async () => {
    try {
      const s = await getJSON<EnvStatus>('/api/env')
      setStatus(s)
      setError(null)
      return s
    } catch (e) {
      setError(toErrorInfo(e).message)
      return null
    }
  }, [])

  useEffect(() => {
    let alive = true
    const tick = async () => {
      if (!alive) return
      const s = document.hidden ? null : await load()
      const busy = s?.checks.some((c) => c.state === 'checking')
      timer.current = window.setTimeout(tick, busy ? 1500 : intervalMs)
    }
    tick()
    return () => {
      alive = false
      window.clearTimeout(timer.current)
    }
  }, [load, intervalMs])

  const recheck = useCallback(async () => {
    setRechecking(true)
    try {
      setStatus(await getJSON<EnvStatus>('/api/env/recheck?deep=true', { method: 'POST' }))
    } catch (e) {
      setError(toErrorInfo(e).message)
    } finally {
      setRechecking(false)
    }
  }, [])

  return { status, error, recheck, rechecking }
}
