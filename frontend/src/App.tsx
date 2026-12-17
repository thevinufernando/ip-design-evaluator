import { Cpu } from 'lucide-react'
import ActivityPanel from './components/ActivityPanel'
import StatusLights from './components/StatusLights'

export default function App() {
  return (
    <div className="flex min-h-full flex-col">
      <header className="sticky top-0 z-40 border-b border-ink-700 bg-ink-950/85 backdrop-blur">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-6 py-3">
          <div className="flex items-center gap-2.5">
            <Cpu className="size-7 text-lab-500" />
            <span className="text-xl font-semibold tracking-tight text-lab-400">VeriLab</span>
            <span className="hidden text-xs text-zinc-500 md:inline">IP design evaluator · DE0-Nano</span>
          </div>
          <div className="flex items-center gap-2">
            <StatusLights />
            <ActivityPanel />
          </div>
        </div>
      </header>
      <main className="mx-auto flex w-full max-w-7xl flex-1 items-center justify-center p-8 text-zinc-500">
        Sections arrive in the next steps.
      </main>
    </div>
  )
}
