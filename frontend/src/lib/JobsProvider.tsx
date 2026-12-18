import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { getJSON } from './api'
import { JobsContext, type Conn, type Job, type JobsApi } from './jobs'

const MAX_LOG = 600

/** One WebSocket for all live job events; reconnects with back-off and resyncs on reconnect. */
export function JobsProvider({ children }: { children: React.ReactNode }) {
  const [jobs, setJobs] = useState<Record<string, Job>>({})
  const [logs, setLogs] = useState<Record<string, string[]>>({})
  const [conn, setConn] = useState<Conn>('connecting')
  const reconnects = useRef(0)

  // A POST reply can arrive after WebSocket events of the same job: never let an older snapshot win.
  const upsert = useCallback((j: Job) => setJobs((m) => {
    const cur = m[j.id]
    if (cur?.rev != null && j.rev != null && j.rev < cur.rev) return m
    return { ...m, [j.id]: { ...cur, ...j } }
  }), [])

  useEffect(() => {
    let ws: WebSocket | null = null
    let alive = true
    let ping: number | undefined
    let reconnect: number | undefined
    const open = () => {
      setConn('connecting')
      const proto = location.protocol === 'https:' ? 'wss' : 'ws'
      ws = new WebSocket(`${proto}://${location.host}/ws`)
      ws.onopen = () => {
        reconnects.current = 0
        setConn('open')
        ping = window.setInterval(() => ws?.readyState === WebSocket.OPEN && ws.send('{"type":"ping"}'), 20000)
      }
      ws.onmessage = (ev) => {
        const msg = JSON.parse(ev.data)
        if (msg.type === 'hello') {
          setJobs(Object.fromEntries((msg.data.jobs as Job[]).map((j) => [j.id, j])))
        } else if (msg.type === 'job') {
          upsert(msg.data as Job)
        } else if (msg.type === 'progress') {
          const { id, progress, message } = msg.data
          setJobs((m) => (m[id] ? { ...m, [id]: { ...m[id], progress, message } } : m))
        } else if (msg.type === 'log') {
          const { id, line } = msg.data as { id: string; line: string }
          setLogs((m) => {
            const prev = m[id] ?? []
            const next = prev.length >= MAX_LOG ? [...prev.slice(prev.length - MAX_LOG + 1), line] : [...prev, line]
            return { ...m, [id]: next }
          })
        }
      }
      ws.onclose = () => {
        window.clearInterval(ping)
        setConn('closed')
        if (!alive) return
        const delay = Math.min(10000, 500 * 2 ** reconnects.current++)
        reconnect = window.setTimeout(open, delay)
      }
    }
    open()
    return () => {
      alive = false
      window.clearInterval(ping)
      window.clearTimeout(reconnect)
      ws?.close()
    }
  }, [upsert])

  const submit = useCallback(async (kind: string, params: Record<string, unknown> = {}) => {
    const j = await getJSON<Job>('/api/jobs', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ kind, params }),
    })
    upsert(j)
    return j
  }, [upsert])

  const cancel = useCallback(async (id: string) => {
    upsert(await getJSON<Job>(`/api/jobs/${id}/cancel`, { method: 'POST' }))
  }, [upsert])

  const retry = useCallback(async (id: string) => {
    const j = await getJSON<Job>(`/api/jobs/${id}/retry`, { method: 'POST' })
    upsert(j)
    return j
  }, [upsert])

  const loadLogs = useCallback(async (id: string) => {
    const j = await getJSON<Job>(`/api/jobs/${id}?logs=true`)
    setLogs((m) => ({ ...m, [id]: (j.logs ?? []).slice(-MAX_LOG) }))
  }, [])

  const api = useMemo<JobsApi>(() => ({
    jobs: Object.values(jobs).sort((a, b) => b.created - a.created),
    logs, conn, submit, cancel, retry, loadLogs,
  }), [jobs, logs, conn, submit, cancel, retry, loadLogs])

  return <JobsContext.Provider value={api}>{children}</JobsContext.Provider>
}
