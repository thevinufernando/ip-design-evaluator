import { motion } from 'motion/react'
import { useEffect, useRef, useState } from 'react'
import { STATUS_LABEL, useBlock, type BlockStatus } from '../../lib/blocks'
import { SECTIONS, type SectionId } from './sections'

const DOT: Record<BlockStatus, string> = {
  active: 'bg-lab-500', in_development: 'bg-warn-400 animate-pulse', planned: 'bg-zinc-600',
}

const short = (label: string) => {
  const t = label.replace(/^Integer /, '')
  return t.charAt(0).toUpperCase() + t.slice(1)
}

/** Sticky bar under the header: block tabs (left) and section links with scroll-spy (right). */
export default function SectionNav({ compact }: { compact: boolean }) {
  const { blocks, block, setBlock } = useBlock()
  const [active, setActive] = useState<SectionId>('overview')

  // scroll-spy: the active section is the last one whose top has passed under the bars
  // (the last one when the page is scrolled to the bottom); a click pins its target while the page scrolls
  const pinned = useRef<{ id: SectionId; until: number } | null>(null)
  useEffect(() => {
    const onScroll = () => {
      const pin = pinned.current
      if (pin && Date.now() < pin.until) {
        setActive(pin.id)
        return
      }
      const line = 140
      let cur: SectionId = SECTIONS[0].id
      for (const sec of SECTIONS) {
        const el = document.getElementById(sec.id)
        if (el && el.getBoundingClientRect().top <= line) cur = sec.id
      }
      if (window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4) {
        cur = pin?.id ?? SECTIONS[SECTIONS.length - 1].id
      }
      setActive(cur)
    }
    onScroll()
    window.addEventListener('scroll', onScroll, { passive: true })
    window.addEventListener('resize', onScroll)
    return () => {
      window.removeEventListener('scroll', onScroll)
      window.removeEventListener('resize', onScroll)
    }
  }, [block?.id])

  const go = (id: SectionId) => {
    pinned.current = { id, until: Date.now() + 1200 }
    setActive(id)
    document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    history.replaceState(null, '', `${location.search}#${id}`)
  }

  return (
    <nav className="sticky top-14 z-30 border-b border-ink-700 bg-ink-950/90 backdrop-blur">
      <div className="mx-auto flex max-w-7xl items-center justify-between gap-3 overflow-x-auto px-6 py-2">
        <div className="flex shrink-0 items-center gap-1 rounded-lg border border-ink-600 bg-ink-900 p-0.5" role="tablist" aria-label="IP block">
          {blocks.map((b) => (
            <button key={b.id} role="tab" aria-selected={block?.id === b.id} onClick={() => setBlock(b.id)}
              title={`${b.label}: ${STATUS_LABEL[b.status]}`}
              className={`relative z-10 flex items-center gap-1.5 rounded-md px-3 py-1 text-xs transition ${block?.id === b.id ? 'text-ink-950' : 'text-zinc-400 hover:text-zinc-200'}`}>
              {block?.id === b.id && <motion.span layoutId="block-pill" className="absolute inset-0 -z-10 rounded-md bg-lab-500" transition={{ type: 'spring', damping: 30, stiffness: 400 }} />}
              <span className={`size-1.5 rounded-full ${block?.id === b.id ? 'bg-ink-950' : DOT[b.status]}`} />
              {short(b.label)}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-0.5">
          {SECTIONS.map(({ id, label, icon: Icon }) => (
            <button key={id} onClick={() => go(id)} title={label}
              className={`relative flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs transition ${active === id ? 'text-lab-300' : 'text-zinc-500 hover:text-zinc-200'}`}>
              <Icon className="size-3.5" />
              {!compact && <span className="whitespace-nowrap">{label}</span>}
              {active === id && <motion.span layoutId="section-underline" className="absolute inset-x-2 -bottom-2 h-0.5 rounded-full bg-lab-500" />}
            </button>
          ))}
        </div>
      </div>
    </nav>
  )
}
