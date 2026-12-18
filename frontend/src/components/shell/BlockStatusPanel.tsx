import { Check, Hourglass, Minus } from 'lucide-react'
import type { Block } from '../../lib/blocks'

function Chip({ ok, label }: { ok: boolean; label: string }) {
  return (
    <span className={`flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] ${ok ? 'border-lab-700/60 text-lab-300' : 'border-ink-600 text-zinc-600'}`}>
      {ok ? <Check className="size-3" /> : <Minus className="size-3" />}{label}
    </span>
  )
}

/** A block without analysed results: what exists in the design project so far (read from disk). */
export default function BlockStatusPanel({ block }: { block: Block }) {
  const dev = block.status === 'in_development'
  return (
    <div className="rounded-xl border border-ink-600 bg-ink-800/40 p-5">
      <div className="flex items-start gap-3">
        <Hourglass className={`mt-0.5 size-5 ${dev ? 'text-warn-400' : 'text-zinc-500'}`} />
        <div>
          <h3 className="font-medium text-zinc-100">
            {block.label}: {dev ? 'being developed in the design project' : 'planned, not started yet'}
          </h3>
          <p className="mt-1 text-sm text-zinc-400">
            {dev
              ? 'VeriLab reads the project folders as they grow. Analysis, comparisons and live runs switch on by themselves once the block has its analysed results (analysis/summary.csv) and board builds.'
              : `Nothing in ${block.folder}/ yet. The input forms are ready; results appear here automatically when the designs are built.`}
          </p>
        </div>
      </div>
      {block.discovered.length > 0 && (
        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[560px] text-left text-xs">
            <thead className="text-[10px] uppercase tracking-wider text-zinc-500">
              <tr><th className="py-2 pr-3 font-medium">Project</th><th className="py-2 font-medium">Progress (found on disk)</th></tr>
            </thead>
            <tbody>
              {block.discovered.map((p) => (
                <tr key={p.name} className="border-t border-ink-700">
                  <td className="py-2.5 pr-3 font-mono text-zinc-200">{p.name}</td>
                  <td className="py-2.5">
                    <div className="flex flex-wrap gap-1.5">
                      <Chip ok={p.rtl > 0} label={p.rtl ? `RTL · ${p.rtl} files` : 'RTL'} />
                      <Chip ok={p.sim_results} label={p.sim_results ? `simulation · ${p.sim_configs} configs` : 'simulation'} />
                      <Chip ok={p.sweep} label="cost/timing sweep" />
                      <Chip ok={p.board_results} label="board results" />
                      <Chip ok={p.report} label="report" />
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}
