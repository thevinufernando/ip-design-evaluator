import { AnimatePresence, motion } from 'motion/react'
import { ChevronLeft, ChevronRight, ExternalLink, X } from 'lucide-react'
import { useEffect } from 'react'
import { createPortal } from 'react-dom'
import { sourceUrl } from '../../lib/reports'

export interface LightboxItem { path: string; caption: string }

/** A figure full-screen (light card, as drawn for paper); ← → step through the list, Esc closes. */
export default function Lightbox({ items, index, onIndex }: { items: LightboxItem[]; index: number | null; onIndex: (i: number | null) => void }) {
  useEffect(() => {
    if (index == null) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onIndex(null)
      if (e.key === 'ArrowRight') onIndex((index + 1) % items.length)
      if (e.key === 'ArrowLeft') onIndex((index - 1 + items.length) % items.length)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [index, items.length, onIndex])
  const it = index != null ? items[index] : null
  return createPortal(
    <AnimatePresence>
      {it && (
        <motion.div key="lb" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} data-ui="no-print"
          className="fixed inset-0 z-[80] flex items-center justify-center bg-black/80 p-6 backdrop-blur-sm" onClick={() => onIndex(null)} role="dialog" aria-label={it.caption}>
          <motion.figure key={it.path} initial={{ scale: 0.97, opacity: 0 }} animate={{ scale: 1, opacity: 1 }}
            className="flex max-h-full max-w-6xl flex-col overflow-hidden rounded-xl border border-ink-500 bg-white shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <img src={sourceUrl(it.path)} alt={it.caption} className="max-h-[80vh] w-auto object-contain p-4" />
            <figcaption className="flex items-center justify-between gap-3 border-t border-zinc-200 bg-zinc-50 px-4 py-2 text-xs text-zinc-700">
              <span>{it.caption} <span className="font-mono text-zinc-400">· {it.path}</span></span>
              <span className="flex items-center gap-1">
                {items.length > 1 && <>
                  <button className="rounded p-1 hover:bg-zinc-200" onClick={() => onIndex((index! - 1 + items.length) % items.length)} aria-label="previous figure"><ChevronLeft className="size-4" /></button>
                  <span className="tabular-nums text-zinc-500">{index! + 1} / {items.length}</span>
                  <button className="rounded p-1 hover:bg-zinc-200" onClick={() => onIndex((index! + 1) % items.length)} aria-label="next figure"><ChevronRight className="size-4" /></button>
                </>}
                <a className="rounded p-1 hover:bg-zinc-200" href={sourceUrl(it.path)} target="_blank" rel="noreferrer" aria-label="open the file"><ExternalLink className="size-4" /></a>
                <button className="rounded p-1 hover:bg-zinc-200" onClick={() => onIndex(null)} aria-label="close"><X className="size-4" /></button>
              </span>
            </figcaption>
          </motion.figure>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  )
}
