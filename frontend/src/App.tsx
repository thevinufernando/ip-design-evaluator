import { Cpu, Unplug } from 'lucide-react'
import { AnimatePresence, motion } from 'motion/react'
import { useCallback, useEffect, useState } from 'react'
import { ActivityButton, ActivityDrawer } from './components/ActivityPanel'
import StatusLights from './components/StatusLights'
import LiveRunPanel from './components/live/LiveRunPanel'
import { DOCK_QUERY, DRAWER_SPRING, DRAWER_W } from './lib/layout'
import { useEnv } from './lib/env'
import { useMediaQuery } from './lib/useMediaQuery'

export default function App() {
  const [activityOpen, setActivityOpen] = useState(false)
  const { envOpen, setEnvOpen, error: backendDown } = useEnv()
  const docked = useMediaQuery(DOCK_QUERY)            // wide screen: drawer sits beside the page
  const wide = useMediaQuery('(min-width: 1360px)')   // room for full labels next to a docked drawer
  const sm = useMediaQuery('(min-width: 640px)')
  const shifted = docked && activityOpen               // page area narrowed by the docked drawer
  const compact = !sm || (shifted && !wide)

  // Overlay mode (narrow screens): drawer and environment panel are mutually exclusive.
  const toggleActivity = useCallback(() => {
    setActivityOpen((o) => {
      if (!o && !docked) setEnvOpen(false)
      return !o
    })
  }, [docked, setEnvOpen])
  const changeEnv = useCallback((o: boolean) => {
    if (o && !docked) setActivityOpen(false)
    setEnvOpen(o)
  }, [docked, setEnvOpen])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      if (envOpen) setEnvOpen(false)
      else if (activityOpen) setActivityOpen(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [envOpen, activityOpen, setEnvOpen])

  return (
    <>
      <motion.div
        className="flex min-h-full flex-col"
        initial={false}
        animate={{ paddingRight: shifted ? DRAWER_W : 0 }}
        transition={DRAWER_SPRING}
      >
        <header className="sticky top-0 z-40 border-b border-ink-700 bg-ink-950/85 backdrop-blur">
          <div className="relative mx-auto flex max-w-7xl items-center justify-between gap-4 px-6 py-3">
            <div className="flex min-w-0 items-center gap-2.5">
              <Cpu className="size-7 shrink-0 text-lab-500" />
              <span className="text-xl font-semibold tracking-tight text-lab-400">VeriLab</span>
              {!shifted && <span className="hidden truncate text-xs text-zinc-500 md:inline">IP design evaluator · DE0-Nano</span>}
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <StatusLights open={envOpen} onOpenChange={changeEnv} compact={compact} />
              <ActivityButton open={activityOpen} compact={compact} onClick={toggleActivity} />
            </div>
          </div>
        </header>
        <AnimatePresence>
          {backendDown && (
            <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }}
              className="overflow-hidden border-b border-err-400/30 bg-err-400/10">
              <div className="mx-auto flex max-w-7xl items-center gap-2 px-6 py-2 text-sm text-err-400">
                <Unplug className="size-4" /> The VeriLab backend is not reachable. Live runs and data are unavailable until it is back; retrying every few seconds…
              </div>
            </motion.div>
          )}
        </AnimatePresence>
        <main className="mx-auto w-full max-w-5xl flex-1 p-6 md:p-8">
          <LiveRunPanel />
        </main>
      </motion.div>
      <ActivityDrawer open={activityOpen} docked={docked} onClose={() => setActivityOpen(false)} />
    </>
  )
}
