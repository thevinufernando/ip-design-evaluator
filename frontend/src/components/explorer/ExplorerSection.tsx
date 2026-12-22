import { AnimatePresence, motion } from 'motion/react'
import { useState } from 'react'
import type { Block } from '../../lib/blocks'
import type { Design } from '../../lib/live'
import { useStored } from '../../lib/useStored'
import ErrorCard from '../ErrorCard'
import BlockStatusPanel from '../shell/BlockStatusPanel'
import CarrySaveView from './CarrySaveView'
import CodeViewer from './CodeViewer'
import DesignStory, { type Explain } from './DesignStory'
import DivStepper from './DivStepper'
import MatrixStepper from './MatrixStepper'
import SeqStepper from './SeqStepper'
import TreeDiagram from './TreeDiagram'

const GROUPS: [string, string][] = [['comb', 'Combinational'], ['seq', 'Sequential'], ['pipe', 'Pipelined'], ['mdiv', 'Multiplicative'],
  ['systolic', 'Systolic array'], ['dot', 'Dot-product engine'], ['sw', 'Software']]
const FIRST: Record<string, string> = { multiplier: 'v2', divider: 'rest', matrix: 'sa' }

function Model({ e }: { e: Explain }) {
  switch (e.model) {
    case 'seq_v1': return <SeqStepper variant="v1" />
    case 'seq_v2': return <SeqStepper variant="v2" />
    case 'seq_radix': return <SeqStepper key={e.design} variant="radix" k={({ r2: 2, r4: 4, r8: 8 } as Record<string, number>)[e.design] ?? 2} />
    case 'shift_add_comb': return <SeqStepper variant="v2" unrolled />
    case 'carry_save': return <CarrySaveView />
    case 'tree': return <TreeDiagram focus={e.design === 'wal' ? 'wallace' : 'dadda'} />
    case 'div_comb': return <DivStepper key={e.design} variant="comb" trimmed={e.design !== 'cf'} />
    case 'div_restoring': return <DivStepper variant="restoring" />
    case 'div_nonrestoring': return <DivStepper variant="nonrestoring" />
    case 'div_radix': return <DivStepper key={e.design} variant="radix" k={({ r2: 2, r4: 4, r8: 8 } as Record<string, number>)[e.design] ?? 2} />
    case 'div_pipe': return <DivStepper key={e.design} variant="pipe" k={Number(e.design.slice(1)) || 1} />
    case 'mat_systolic': return <MatrixStepper kind="systolic" />
    case 'mat_fused': return <MatrixStepper kind="fused" />
    case 'div_mdiv': return <DivStepper key={e.design} variant="mdiv" algo={e.design.startsWith('nr') ? 'nr' : 'gs'} />
    default: return (
      <div className="flex flex-wrap items-center gap-3 text-sm text-zinc-400">
        This routine runs on the Nios V/m soft CPU; the C source is shown below.
        <button onClick={() => document.getElementById('live')?.scrollIntoView({ behavior: 'smooth' })}
          className="rounded-md border border-lab-700/60 px-3 py-1 text-xs text-lab-300 hover:bg-lab-500/10">Run it live in the Live Lab (Nios V)</button>
      </div>
    )
  }
}

const MODEL_TITLE: Record<string, string> = {
  seq_v1: 'Step through it: one multiplier bit per clock', seq_v2: 'Step through it: one multiplier bit per clock',
  seq_radix: 'Step through it: k multiplier bits per clock', shift_add_comb: 'Watch the adder chain settle',
  carry_save: 'Row by row: carry-save addition', tree: 'Dot diagram: reduction stage by stage',
  div_comb: 'Watch the subtract-or-keep rows settle', div_restoring: 'Step through it: one quotient bit per clock',
  div_nonrestoring: 'Step through it: add or subtract by the remainder’s sign', div_radix: 'Step through it: k quotient bits per clock',
  div_pipe: 'The array cut into pipeline stages',
  mat_systolic: 'Wavefronts through the processing elements', mat_fused: 'One element of C per clock', div_mdiv: 'Converge on the quotient: reciprocal estimate and iterations',
}

/** How each architecture works: explanation from the reports, an interactive model, and the RTL. */
export default function ExplorerSection({ block }: { block: Block }) {
  const active = block.status === 'active'
  const des = useStored<Design[]>(active ? `/api/blocks/${block.id}/designs` : null)
  const [picked, setKey] = useState<string | null>(null)
  const key = picked ?? FIRST[block.id] ?? 'v2'
  const ex = useStored<Explain>(active ? `/api/blocks/${block.id}/designs/${key}/explain` : null)
  if (!active) return <BlockStatusPanel block={block} />
  const designs = des.res?.data ?? []
  const e = ex.res?.data
  return (
    <div className="grid gap-5 lg:grid-cols-[14rem_1fr]">
      <nav className="space-y-3 lg:sticky lg:top-32 lg:self-start" aria-label="Designs">
        {GROUPS.filter(([kind]) => designs.some((d) => d.kind === kind)).map(([kind, title]) => (
          <div key={kind}>
            <div className="mb-1 text-[10.5px] uppercase tracking-wider text-zinc-600">{title}</div>
            <div className="flex flex-wrap gap-1 lg:flex-col">
              {designs.filter((d) => d.kind === kind).map((d) => (
                <button key={d.key} onClick={() => setKey(d.key)} aria-pressed={key === d.key}
                  className={`relative flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs transition ${key === d.key ? 'text-zinc-50' : 'text-zinc-400 hover:bg-ink-800/60 hover:text-zinc-200'}`}>
                  {key === d.key && <motion.span layoutId="explorer-pick" className="absolute inset-0 -z-10 rounded-lg border border-lab-700/60 bg-lab-500/10" />}
                  <span className="size-2 shrink-0 rounded-full" style={{ background: d.color }} />{d.label}
                </button>
              ))}
            </div>
          </div>
        ))}
      </nav>
      <div className="min-w-0 space-y-5">
        {ex.error && <ErrorCard error={ex.error} />}
        <AnimatePresence mode="wait">
          {e && e.design === key && (
            <motion.div key={key} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.25 }} className="space-y-5">
              <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                <span className="size-3 rounded-full" style={{ background: e.color }} />
                <h3 className="text-xl font-semibold text-zinc-50">{e.label}</h3>
                <span className="text-sm text-zinc-400">{e.principle}</span>
              </div>
              <div className="rounded-xl border border-ink-600 bg-ink-900/60 p-4">
                <h4 className="mb-3 text-sm font-medium text-lab-300">{MODEL_TITLE[e.model ?? ''] ?? (e.kind === 'sw' ? 'Runs on the Nios V/m soft CPU' : 'Try it')}</h4>
                <Model e={e} />
              </div>
              <div className="rounded-xl border border-ink-600 bg-ink-900/40 p-4">
                <h4 className="mb-3 text-sm font-medium text-zinc-200">How it works</h4>
                <DesignStory e={e} />
              </div>
              <CodeViewer key={key} files={e.files} />
            </motion.div>
          )}
        </AnimatePresence>
        {!e && !ex.error && <div className="h-96 animate-pulse rounded-xl bg-ink-800/40" />}
      </div>
    </div>
  )
}
