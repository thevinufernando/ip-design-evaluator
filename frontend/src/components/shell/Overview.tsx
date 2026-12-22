import { motion } from 'motion/react'
import { CheckCircle2, Cpu, GitCommitHorizontal, Layers, MemoryStick, ShieldCheck, Waves } from 'lucide-react'
import { blockOp } from '../../lib/blockOps'
import type { Block } from '../../lib/blocks'
import type { Design } from '../../lib/live'
import { useJSON, useStored } from '../../lib/useStored'
import { OriginBadge } from './Section'
import BlockStatusPanel from './BlockStatusPanel'

interface Totals {
  sim_configs: number; sim_pass: number; sim_errors: number; board_configs: number; board_vectors: number
  board_errors: number; delay_probes: number; sw_vectors?: number; sw_errors?: number; sim_vectors?: number
}
interface Meta { source: { commit_short: string | null; commit_date: string | null }; device: { board: string; fpga: string; logic_elements: number; clock_mhz: number } }

function Kpi({ icon, label, value, sub, delay }: { icon: React.ReactNode; label: string; value: string; sub: string; delay: number }) {
  return (
    <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay, duration: 0.35 }}
      className="rounded-xl border border-ink-600 bg-ink-800/50 p-4">
      <div className="flex items-center gap-1.5 text-[11px] uppercase tracking-wider text-zinc-500">{icon}{label}</div>
      <div className="mt-1.5 font-mono text-2xl text-lab-300">{value}</div>
      <div className="mt-0.5 text-[11px] text-zinc-500">{sub}</div>
    </motion.div>
  )
}

/** First screen: what the block is, how much was verified (stored), and its designs. */
export default function Overview({ block }: { block: Block }) {
  const active = block.status === 'active'
  const meta = useJSON<Meta>('/api/meta')
  const ver = useStored<{ totals: Totals; units?: { sim: string } }>(active ? `/api/blocks/${block.id}/verification` : null)
  const des = useStored<Design[]>(active ? `/api/blocks/${block.id}/designs` : null)
  const t = ver.res?.data.totals
  const designs = des.res?.data ?? []
  const hw = designs.filter((d) => d.kind !== 'sw')
  const sw = designs.filter((d) => d.kind === 'sw')
  const dev = meta.res?.device
  const op = blockOp(block.id)
  const errors = t ? t.sim_errors + t.board_errors + (t.sw_errors ?? 0) : null

  return (
    <div className="space-y-6">
      <div className="relative overflow-hidden rounded-2xl border border-ink-600 bg-gradient-to-br from-ink-800 via-ink-900 to-ink-950 p-6 md:p-8">
        <div className="pointer-events-none absolute -right-20 -top-24 size-72 rounded-full bg-lab-500/10 blur-3xl" />
        <div className="relative flex flex-wrap items-start justify-between gap-4">
          <div className="max-w-2xl">
            <h1 className="text-3xl font-semibold tracking-tight text-zinc-50 md:text-4xl">{block.label}</h1>
            <p className="mt-2 text-sm leading-relaxed text-zinc-400">
              {active
                ? <>Architectures designed in SystemVerilog, verified in simulation and on a real FPGA, and compared on
                  performance and cost{sw.length ? ' against software on a Nios V soft CPU' : ''}. Every number on this page is read from
                  the design project; live runs compute new ones on the {dev?.board ?? 'board'}.</>
                : block.status === 'in_development'
                  ? 'This block is being designed in the design project right now. Its page fills in from the project folders as the work progresses.'
                  : 'This block is part of the project plan. Its page fills in from the design project as the work progresses.'}
            </p>
            {dev && (
              <div className="mt-3 flex flex-wrap gap-2 text-[11px] text-zinc-400">
                <span className="flex items-center gap-1 rounded-md border border-ink-600 px-2 py-0.5"><Cpu className="size-3 text-lab-500" />{dev.board} · {dev.fpga}</span>
                <span className="rounded-md border border-ink-600 px-2 py-0.5">{dev.logic_elements.toLocaleString()} LEs</span>
                <span className="rounded-md border border-ink-600 px-2 py-0.5">{dev.clock_mhz} MHz</span>
                {block.widths && <span className="rounded-md border border-ink-600 px-2 py-0.5">{block.widths[0]}–{block.widths[block.widths.length - 1]}-bit</span>}
                {block.sizes && <span className="rounded-md border border-ink-600 px-2 py-0.5">{block.sizes.map((s) => `${s}×${s}`).join(' · ')}</span>}
                {block.element_widths && <span className="rounded-md border border-ink-600 px-2 py-0.5">{block.element_widths.join(' / ')}-bit elements</span>}
              </div>
            )}
          </div>
          {meta.res?.source.commit_short && (
            <div className="flex items-center gap-2 text-[11px] text-zinc-500">
              <OriginBadge origin="stored" />
              <span className="flex items-center gap-1 font-mono"><GitCommitHorizontal className="size-3.5" />{meta.res.source.commit_short}</span>
              <span>{meta.res.source.commit_date?.slice(0, 10)}</span>
              {block.uncommitted && <span className="rounded border border-warn-400/50 px-1.5 py-px text-warn-400"
                title="Files of this block in the design project differ from the commit (work in progress); VeriLab shows the files as they are now">+ uncommitted changes</span>}
            </div>
          )}
        </div>
      </div>

      {!active && <BlockStatusPanel block={block} />}

      {active && t && (
        <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
          <Kpi delay={0} icon={<Layers className="size-3.5" />} label="Designs" value={`${hw.length}`} sub={`hardware${sw.length ? ` + ${sw.length} software` : ''}`} />
          <Kpi delay={0.05} icon={<Waves className="size-3.5" />} label="Simulations" value={t.sim_configs.toLocaleString()} sub={`${t.sim_pass.toLocaleString()} configurations pass`} />
          <Kpi delay={0.1} icon={<Cpu className="size-3.5" />} label="Board checks" value={t.board_vectors.toLocaleString()} sub={`${op.ops} in ${t.board_configs} board runs`} />
          <Kpi delay={0.15} icon={<MemoryStick className="size-3.5" />} label="Software checks" value={(t.sw_vectors ?? 0).toLocaleString()} sub={`${op.ops} on the Nios V`} />
          {t.delay_probes > 0
            ? <Kpi delay={0.2} icon={<ShieldCheck className="size-3.5" />} label="Delay probes" value={t.delay_probes.toLocaleString()} sub="real propagation delays measured" />
            : <Kpi delay={0.2} icon={<ShieldCheck className="size-3.5" />} label="Simulation checks" value={(t.sim_vectors ?? 0).toLocaleString()}
                sub={`${ver.res?.data.units?.sim ?? 'vectors'} checked in Questa`} />}
          <Kpi delay={0.25} icon={<CheckCircle2 className="size-3.5" />} label="Errors" value={errors?.toLocaleString() ?? '—'} sub="across all checks" />
        </div>
      )}

      {active && hw.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {designs.map((d, i) => (
            <motion.span key={d.key} title={d.principle} initial={{ opacity: 0, scale: 0.95 }} animate={{ opacity: 1, scale: 1 }} transition={{ delay: 0.03 * i }}
              className="flex items-center gap-2 rounded-full border border-ink-600 bg-ink-900/60 px-3 py-1 text-xs text-zinc-300">
              <span className="size-2 rounded-full" style={{ background: d.kind === 'sw' ? '#d4d4d8' : d.color }} />
              {d.label}
              <span className="text-[10px] uppercase text-zinc-600">{op.kindLabel[d.kind] ?? 'software'}</span>
            </motion.span>
          ))}
        </div>
      )}
    </div>
  )
}
