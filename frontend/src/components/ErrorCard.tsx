import { motion } from 'motion/react'
import { Bug, Cpu, KeyRound, Keyboard, Layers, OctagonAlert, Timer, Unplug, Wrench } from 'lucide-react'
import type { ErrorInfo } from '../lib/api'
import { useErrorCatalog } from '../lib/errors'

const CATEGORY_ICON: Record<string, typeof Bug> = {
  input: Keyboard, design: Layers, board: Cpu, tools: Wrench, licence: KeyRound, runtime: Timer, internal: Bug, network: Unplug,
}

export interface ErrorAction { label: string; onClick: () => void; icon?: React.ReactNode }

/**
 * A failure explained the same way everywhere: category, title (from the backend's error catalogue),
 * what happened in this case, how to fix it, and optional actions (retry, open the environment panel…).
 * Pass either `error` (structured) or the plain fields.
 */
export default function ErrorCard({ error, title, message, hint, code, actions, compact }: {
  error?: ErrorInfo | null; title?: string; message?: string; hint?: string; code?: string
  actions?: ErrorAction[]; compact?: boolean
}) {
  const catalog = useErrorCatalog()
  const c = error?.code ?? code ?? 'internal'
  const desc = catalog?.errors[c]
  const category = error?.category ?? desc?.category ?? (c === 'network' ? 'network' : 'internal')
  const Icon = CATEGORY_ICON[category] ?? OctagonAlert
  const head = title ?? error?.title ?? desc?.title ?? 'Failed'
  const text = message ?? error?.message ?? ''
  const fix = hint ?? error?.hint ?? desc?.hint
  const label = category === 'network' ? 'Connection' : catalog?.categories[category]
  const input = category === 'input' || category === 'design'
  const tone = input ? 'border-warn-400/40 bg-warn-400/10' : 'border-err-400/40 bg-err-400/10'
  const ink = input ? 'text-warn-400' : 'text-err-400'

  return (
    <motion.div
      initial={{ opacity: 0, x: -6 }}
      animate={{ opacity: 1, x: [0, -4, 4, -2, 0] }}
      transition={{ duration: 0.35 }}
      className={`rounded-lg border ${tone} ${compact ? 'p-2.5' : 'p-3'} text-sm`}
      role="alert"
    >
      <div className="flex items-start gap-2.5">
        <Icon className={`mt-0.5 size-4 shrink-0 ${ink}`} />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-baseline gap-x-2">
            <span className={`font-medium ${ink}`}>{head}</span>
            {label && <span className="text-[10px] uppercase tracking-wider text-zinc-500">{label}</span>}
            <span className="font-mono text-[10px] text-zinc-600">[{c}]</span>
          </div>
          {text && <div className="mt-0.5 break-words text-zinc-300">{text}</div>}
          {fix && (
            <div className="mt-2 flex items-start gap-1.5 text-xs text-zinc-300/90">
              <Wrench className="mt-0.5 size-3.5 shrink-0 text-lab-400" /> <span>{fix}</span>
            </div>
          )}
          {actions && actions.length > 0 && (
            <div className="mt-2.5 flex flex-wrap gap-2">
              {actions.map((a) => (
                <button key={a.label} onClick={a.onClick}
                  className="flex items-center gap-1.5 rounded-md border border-ink-500 bg-ink-900/60 px-2.5 py-1 text-xs text-zinc-200 transition hover:border-lab-600 hover:text-lab-300">
                  {a.icon}{a.label}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </motion.div>
  )
}
