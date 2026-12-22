import { blockOp } from '../../lib/blockOps'
import type { Block } from '../../lib/blocks'
import { useStored } from '../../lib/useStored'
import BlockStatusPanel from './BlockStatusPanel'

interface Row { sim_configs?: number; sim_pass?: number; sim_vectors?: number; sim_errors?: number; board_configs?: number; board_vectors?: number; board_errors?: number; delay_probes?: number }
interface Ver { totals: Row & { sw_vectors?: number; sw_errors?: number }; per_project: Record<string, Row>; units?: { sim: string; board: string; sw: string } }

const n = (v?: number) => (v == null ? '—' : v.toLocaleString())

/** Stored verification evidence per project: simulation, board checks, delay probes, errors. */
export default function VerificationSection({ block }: { block: Block }) {
  const { res } = useStored<Ver>(block.status === 'active' ? `/api/blocks/${block.id}/verification` : null)
  if (block.status !== 'active') return <BlockStatusPanel block={block} />
  if (!res) return <div className="h-40 animate-pulse rounded-xl bg-ink-800/40" />
  const v = res.data
  const rows = Object.entries(v.per_project)
  const ok = (e?: number) => (e ? 'text-err-400' : 'text-lab-400')
  return (
    <div className="overflow-x-auto rounded-xl border border-ink-600">
      <table className="w-full min-w-[760px] text-left text-sm">
        <thead className="bg-ink-800/70 text-[10px] uppercase tracking-wider text-zinc-500">
          <tr>
            <th className="px-4 py-2.5 font-medium">Project</th>
            <th className="px-4 py-2.5 text-right font-medium">Sim configs (pass)</th>
            <th className="px-4 py-2.5 text-right font-medium">Sim {v.units?.sim ?? 'vectors'}</th>
            <th className="px-4 py-2.5 text-right font-medium">Board runs</th>
            <th className="px-4 py-2.5 text-right font-medium">Board {blockOp(block.id).ops}</th>
            <th className="px-4 py-2.5 text-right font-medium">Delay probes</th>
            <th className="px-4 py-2.5 text-right font-medium">Errors</th>
          </tr>
        </thead>
        <tbody className="font-mono text-xs">
          {rows.map(([p, r]) => {
            const err = (r.sim_errors ?? 0) + (r.board_errors ?? 0)
            return (
              <tr key={p} className="border-t border-ink-700 hover:bg-ink-800/40">
                <td className="px-4 py-2.5 text-zinc-200">{p}</td>
                <td className="px-4 py-2.5 text-right text-zinc-300">{n(r.sim_configs)} <span className="text-zinc-600">({n(r.sim_pass)})</span></td>
                <td className="px-4 py-2.5 text-right text-zinc-300">{n(r.sim_vectors)}</td>
                <td className="px-4 py-2.5 text-right text-zinc-300">{n(r.board_configs)}</td>
                <td className="px-4 py-2.5 text-right text-zinc-300">{n(r.board_vectors)}</td>
                <td className="px-4 py-2.5 text-right text-zinc-300">{n(r.delay_probes)}</td>
                <td className={`px-4 py-2.5 text-right ${ok(err)}`}>{err}</td>
              </tr>
            )
          })}
          {v.totals.sw_vectors != null && (
            <tr className="border-t border-ink-700">
              <td className="px-4 py-2.5 text-zinc-200">Nios V software baseline</td>
              <td className="px-4 py-2.5 text-right text-zinc-600">—</td><td className="px-4 py-2.5 text-right text-zinc-600">—</td>
              <td className="px-4 py-2.5 text-right text-zinc-600">—</td>
              <td className="px-4 py-2.5 text-right text-zinc-300">{n(v.totals.sw_vectors)}</td>
              <td className="px-4 py-2.5 text-right text-zinc-600">—</td>
              <td className={`px-4 py-2.5 text-right ${ok(v.totals.sw_errors)}`}>{v.totals.sw_errors ?? 0}</td>
            </tr>
          )}
          <tr className="border-t-2 border-ink-500 bg-ink-800/50 font-semibold">
            <td className="px-4 py-2.5 text-zinc-100">Total</td>
            <td className="px-4 py-2.5 text-right text-zinc-100">{n(v.totals.sim_configs)} <span className="font-normal text-zinc-500">({n(v.totals.sim_pass)})</span></td>
            <td className="px-4 py-2.5 text-right text-zinc-100">{n(v.totals.sim_vectors)}</td>
            <td className="px-4 py-2.5 text-right text-zinc-100">{n(v.totals.board_configs)}</td>
            <td className="px-4 py-2.5 text-right text-zinc-100">{n((v.totals.board_vectors ?? 0) + (v.totals.sw_vectors ?? 0))}</td>
            <td className="px-4 py-2.5 text-right text-zinc-100">{n(v.totals.delay_probes)}</td>
            <td className={`px-4 py-2.5 text-right ${ok((v.totals.sim_errors ?? 0) + (v.totals.board_errors ?? 0) + (v.totals.sw_errors ?? 0))}`}>
              {(v.totals.sim_errors ?? 0) + (v.totals.board_errors ?? 0) + (v.totals.sw_errors ?? 0)}</td>
          </tr>
        </tbody>
      </table>
    </div>
  )
}
