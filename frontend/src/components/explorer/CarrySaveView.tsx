import { CheckCircle2 } from 'lucide-react'
import { motion } from 'motion/react'
import { useMemo, useState } from 'react'
import { runCarrySave } from '../../lib/models'
import BitRow from './BitRow'
import Controls from './Controls'
import { modelOperands, type ModelIn } from '../../lib/modelInput'
import ModelInputs from './ModelInputs'

/** Carry-save array, row by row: every row adds one partial product with no carry propagation. */
export default function CarrySaveView() {
  const [v, setV] = useState<ModelIn>({ a: '181', b: '99', wm: 8, wq: 8, ms: false, qs: false })
  const [pos, setPos] = useState(0)
  const [playing, setPlaying] = useState(false)
  const ops = modelOperands({ ...v, ms: false, qs: false })
  const run = useMemo(() => {
    const o = modelOperands({ ...v, ms: false, qs: false })
    return 'error' in o ? null : runCarrySave(o.m, o.q, v.wm, v.wq)
  }, [v])
  const pw = v.wm + v.wq
  const max = run ? run.rows.length + 1 : 0
  const p = Math.min(pos, max)
  return (
    <div className="space-y-4">
      <ModelInputs v={{ ...v, ms: false, qs: false }} set={(n) => { setV({ ...n, ms: false, qs: false }); setPos(0); setPlaying(false) }} widths={[4, 8, 16]} />
      <p className="text-[11px] text-zinc-500">Unsigned operands here; signed ones add the Baugh-Wooley correction row described above.</p>
      {'error' in ops && <p className="text-xs text-warn-400">{ops.error}</p>}
      {run && (
        <>
          <Controls pos={p} max={max} playing={playing} setPos={setPos} setPlaying={setPlaying}
            label={p === 0 ? 'partial products' : p <= run.rows.length ? `row ${p - 1}: one full adder per column, carries go to the next row` : 'final carry-propagate adder: p = S + C'} />
          <div className="space-y-1">
            {run.rows.map((r, i) => (
              <motion.div key={i} animate={{ opacity: i < Math.max(1, p) ? 1 : 0.3 }}>
                <BitRow label={`pp${r.j} = M·b[${r.j}]·2^${r.j}`} value={r.pp} width={pw} size="sm" tone={(b) => (r.pp >> BigInt(b)) & 1n ? 'pp' : 'dim'} />
              </motion.div>
            ))}
          </div>
          {p >= 1 && p <= run.rows.length && (
            <motion.div key={p} initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} className="space-y-1 rounded-lg border border-ink-600 bg-ink-950/50 p-2">
              <BitRow label={`S after row ${p - 1}`} value={run.rows[p - 1].s} width={pw} size="sm" tone={() => 'sum'} />
              <BitRow label={`C after row ${p - 1}`} value={run.rows[p - 1].c} width={pw} size="sm" tone={() => 'carry'} />
            </motion.div>
          )}
          {p === max && (
            <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="space-y-1 rounded-lg border border-lab-700/40 bg-ink-950/50 p-2">
              <BitRow label="S" value={run.rows[run.rows.length - 1].s} width={pw} size="sm" tone={() => 'sum'} />
              <BitRow label="+ C" value={run.rows[run.rows.length - 1].c} width={pw} size="sm" tone={() => 'carry'} />
              <BitRow label="= product" value={run.product} width={pw} size="sm" tone={() => 'prod'}
                sub={<span className="flex items-center gap-1 text-lab-300"><CheckCircle2 className="size-3.5" />{run.product.toString()} = {run.expected.toString()}</span>} />
            </motion.div>
          )}
        </>
      )}
    </div>
  )
}
