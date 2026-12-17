import { Activity, Cpu } from 'lucide-react'
import { useEffect, useState } from 'react'

type Health = { app: string; version: string; source_root: string; source_found: boolean }

export default function App() {
  const [health, setHealth] = useState<Health | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    fetch('/api/health')
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then(setHealth)
      .catch((e: Error) => setError(e.message))
  }, [])

  return (
    <main className="flex min-h-full flex-col items-center justify-center gap-6 p-8">
      <div className="flex items-center gap-3">
        <Cpu className="size-10 text-lab-500" />
        <h1 className="text-4xl font-semibold tracking-tight text-lab-400">VeriLab</h1>
      </div>
      <p className="text-zinc-400">Interactive evaluation of arithmetic IP blocks on the DE0-Nano</p>
      <div className="flex items-center gap-2 rounded-lg border border-ink-600 bg-ink-800 px-4 py-2 font-mono text-sm">
        <Activity className={`size-4 ${health ? 'text-lab-500' : 'text-err-400'}`} />
        {health && `backend ${health.version} · source ${health.source_found ? 'found' : 'MISSING'}: ${health.source_root}`}
        {error && `backend unreachable (${error})`}
        {!health && !error && 'connecting…'}
      </div>
    </main>
  )
}
