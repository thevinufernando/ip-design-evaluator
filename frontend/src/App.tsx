import { Cpu, FlaskConical, Printer, Unplug } from 'lucide-react'
import { AnimatePresence, motion } from 'motion/react'
import { useCallback, useEffect, useState } from 'react'
import { ActivityButton, ActivityDrawer } from './components/ActivityPanel'
import StatusLights from './components/StatusLights'
import AnalysisSection from './components/analysis/AnalysisSection'
import ComparePanel from './components/compare/ComparePanel'
import ExplorerSection from './components/explorer/ExplorerSection'
import LiveRunPanel from './components/live/LiveRunPanel'
import MatrixComparePanel from './components/matrix/MatrixComparePanel'
import MatrixLivePanel from './components/matrix/MatrixLivePanel'
import BlockStatusPanel from './components/shell/BlockStatusPanel'
import Footer from './components/shell/Footer'
import ReportsSection from './components/reports/ReportsSection'
import Overview from './components/shell/Overview'
import Section from './components/shell/Section'
import SectionNav from './components/shell/SectionNav'
import VerificationSection from './components/shell/VerificationSection'
import { blockOp, hasLiveRuns } from './lib/blockOps'
import { useBlock } from './lib/blocks'
import { printPart } from './lib/print'
import { DOCK_QUERY, DRAWER_SPRING, DRAWER_W } from './lib/layout'
import { useEnv } from './lib/env'
import { useMediaQuery } from './lib/useMediaQuery'

export default function App() {
  const [activityOpen, setActivityOpen] = useState(false)
  const { envOpen, setEnvOpen, error: backendDown, status: envStatus } = useEnv()
  const docked = useMediaQuery(DOCK_QUERY)            // wide screen: drawer sits beside the page
  const wide = useMediaQuery('(min-width: 1360px)')   // room for full labels next to a docked drawer
  const sm = useMediaQuery('(min-width: 640px)')
  const shifted = docked && activityOpen               // page area narrowed by the docked drawer
  const compact = !sm || (shifted && !wide)
  const xl = useMediaQuery('(min-width: 1180px)')
  const navCompact = !xl || shifted               // section links: icons only when the page is narrow
  const { block } = useBlock()
  const live = !!block && block.status === 'active' && hasLiveRuns(block.id)
  const isMatrix = block?.id === 'matrix'
  const op = blockOp(block?.id)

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

  // A press on the page background (not a control, not inside the drawer / panel) closes both;
  // the environment panel also closes on any press outside it.
  useEffect(() => {
    if (!envOpen && !activityOpen) return
    const INTERACTIVE = 'button, a, input, select, textarea, label, summary, [role="tab"], [role="button"], [contenteditable="true"]'
    const onDown = (e: PointerEvent) => {
      const t = e.target as Element | null
      if (!t || !t.closest) return
      const inDrawer = !!t.closest('aside[aria-label="Live activity"]') || !!t.closest('[data-ui="activity-button"]')
      const inEnv = !!t.closest('[data-ui="env-panel"]') || !!t.closest('[data-ui="status-lights"]')
      const background = !t.closest(INTERACTIVE)
      if (envOpen && !inEnv && (background || !inDrawer)) setEnvOpen(false)
      if (activityOpen && !inDrawer && !inEnv && background) setActivityOpen(false)
    }
    document.addEventListener('pointerdown', onDown)
    return () => document.removeEventListener('pointerdown', onDown)
  }, [envOpen, activityOpen, setEnvOpen])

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
          <div className="relative mx-auto flex h-14 max-w-7xl items-center justify-between gap-4 px-6">
            <div className="flex min-w-0 items-center gap-2.5">
              <Cpu className="size-7 shrink-0 text-lab-500" />
              <span className="text-xl font-semibold tracking-tight text-lab-400">VeriLab</span>
              {!shifted && <span className="hidden truncate text-xs text-zinc-500 md:inline">IP design evaluator · DE0-Nano</span>}
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <StatusLights open={envOpen} onOpenChange={changeEnv} compact={compact} />
              <span aria-hidden className="mx-1.5 h-6 w-px bg-ink-500" />   {/* status vs. activity: different kinds of control */}
              <ActivityButton open={activityOpen} compact={compact} onClick={toggleActivity} />
            </div>
          </div>
        </header>
        {envStatus?.mock_board && (
          <div className="border-b border-warn-400/30 bg-warn-400/10" data-ui="no-print">
            <div className="mx-auto flex max-w-7xl items-center gap-2 px-6 py-1.5 text-xs text-warn-400">
              <FlaskConical className="size-3.5" /> Mock-board mode (VERILAB_MOCK_BOARD=1): board and Nios V runs are emulated with exact results and the
              stored timing, and are marked MOCK. Questa simulations are real.
            </div>
          </div>
        )}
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
        <SectionNav compact={navCompact} />
        <main className="mx-auto w-full max-w-7xl flex-1 px-6 pb-10">
          {block ? (
            <>
              <Section id="overview"><Overview block={block} /></Section>
              <Section id="live" origin="live" subtitle={`Compute ${isMatrix ? 'a matrix product' : op.id === 'divider' ? 'a quotient and remainder' : 'a product'} now: on the FPGA board, in the Questa simulator or on the Nios V soft CPU`}>
                {live
                  ? <div className="mx-auto max-w-5xl">{isMatrix ? <MatrixLivePanel /> : <LiveRunPanel key={block.id} block={block.id} />}</div>
                  : <BlockStatusPanel block={block} />}
              </Section>
              <Section id="compare" origin="mixed" subtitle="The same operands on several designs at once: a race of results, cycles and time">
                {live
                  ? (isMatrix ? <MatrixComparePanel /> : <ComparePanel key={block.id} block={block.id} />)
                  : <BlockStatusPanel block={block} />}
              </Section>
              <Section id="explorer" origin="stored" subtitle="How each architecture works: explanation, RTL, step-by-step animation">
                <ExplorerSection key={block.id} block={block} />
              </Section>
              <Section id="analysis" origin="stored" originExtra="design project" subtitle="Cost, timing and performance of every design, from the stored results"
                actions={<button onClick={() => printPart('analysis', `${block.label}: analysis`)} title="Print the analysis view, or save it as a PDF"
                  className="flex items-center gap-1 rounded-md border border-ink-600 px-2 py-1 text-[11px] text-zinc-300 transition hover:border-lab-600 hover:text-lab-300">
                  <Printer className="size-3.5" /> Print / PDF</button>}>
                <AnalysisSection key={block.id} block={block} />
              </Section>
              <Section id="reports" origin="stored" subtitle="The evaluation reports of the design project, rendered">
                <ReportsSection key={block.id} block={block} />
              </Section>
              <Section id="verification" origin="stored" subtitle="What was checked, and how many errors were found">
                <VerificationSection block={block} />
              </Section>
            </>
          ) : (
            <div className="py-24 text-center text-sm text-zinc-500">Loading the design project…</div>
          )}
        </main>
        <Footer />
      </motion.div>
      <ActivityDrawer open={activityOpen} docked={docked} onClose={() => setActivityOpen(false)} />
    </>
  )
}
