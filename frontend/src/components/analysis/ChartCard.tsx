import { AnimatePresence, motion } from 'motion/react'
import { Table2 } from 'lucide-react'
import { useState } from 'react'

export interface TableSpec { columns: string[]; rows: (string | number | null)[][] }

/** A chart card: title, unit line, the chart, and a table view of the same numbers (a11y + exact values). */
export default function ChartCard({ title, subtitle, children, table, footnote, className = '' }: {
  title: string; subtitle?: string; children: React.ReactNode; table?: TableSpec; footnote?: React.ReactNode; className?: string
}) {
  const [showTable, setShowTable] = useState(false)
  return (
    <div className={`rounded-xl border border-ink-600 bg-ink-900/70 p-4 ${className}`}>
      <div className="mb-2 flex items-start justify-between gap-2">
        <div>
          <h3 className="text-sm font-medium text-zinc-100">{title}</h3>
          {subtitle && <p className="text-[11px] text-zinc-500">{subtitle}</p>}
        </div>
        {table && (
          <button onClick={() => setShowTable((v) => !v)} aria-pressed={showTable} title="Table view"
            className={`flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] transition ${showTable ? 'border-lab-700 text-lab-300' : 'border-ink-600 text-zinc-500 hover:text-zinc-300'}`}>
            <Table2 className="size-3.5" /> Table
          </button>
        )}
      </div>
      {children}
      <AnimatePresence initial={false}>
        {showTable && table && (
          <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="overflow-hidden">
            <div className="mt-3 max-h-72 overflow-auto rounded-md border border-ink-700">
              <table className="w-full text-left text-[11px]">
                <thead className="sticky top-0 bg-ink-800 text-zinc-400">
                  <tr>{table.columns.map((c) => <th key={c} className="px-2 py-1.5 font-medium">{c}</th>)}</tr>
                </thead>
                <tbody className="font-mono tabular-nums text-zinc-300">
                  {table.rows.map((r, i) => (
                    <tr key={i} className="border-t border-ink-700/70">
                      {r.map((c, j) => <td key={j} className={`px-2 py-1 ${j > 0 ? 'text-right' : ''}`}>{c ?? '—'}</td>)}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
      {footnote && <div className="mt-2 text-[10.5px] leading-relaxed text-zinc-600">{footnote}</div>}
    </div>
  )
}
