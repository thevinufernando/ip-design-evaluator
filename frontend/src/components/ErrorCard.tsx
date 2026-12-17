import { motion } from 'motion/react'
import { OctagonAlert, Wrench } from 'lucide-react'

/** A failure explained: what went wrong and how to fix it. */
export default function ErrorCard({ title, message, hint, code }: { title?: string; message: string; hint?: string; code?: string }) {
  return (
    <motion.div
      initial={{ opacity: 0, x: -6 }}
      animate={{ opacity: 1, x: [0, -4, 4, -2, 0] }}
      transition={{ duration: 0.35 }}
      className="rounded-lg border border-err-400/40 bg-err-400/10 p-3 text-sm"
      role="alert"
    >
      <div className="flex items-start gap-2">
        <OctagonAlert className="mt-0.5 size-4 shrink-0 text-err-400" />
        <div className="min-w-0">
          <div className="font-medium text-err-400">
            {title ?? 'Failed'} {code && <span className="ml-1 font-mono text-[10px] text-err-400/70">[{code}]</span>}
          </div>
          <div className="mt-0.5 break-words text-zinc-300">{message}</div>
          {hint && (
            <div className="mt-2 flex items-start gap-1.5 text-xs text-warn-400">
              <Wrench className="mt-0.5 size-3.5 shrink-0" /> {hint}
            </div>
          )}
        </div>
      </div>
    </motion.div>
  )
}
