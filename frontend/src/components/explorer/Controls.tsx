import { ChevronFirst, ChevronLast, ChevronLeft, ChevronRight, Pause, Play } from 'lucide-react'
import { useEffect } from 'react'

/** Step controls: first / back / play-pause / forward / last, with keyboard ← → and space. */
export default function Controls({ pos, max, playing, setPos, setPlaying, label }: {
  pos: number; max: number; playing: boolean; setPos: (p: number) => void; setPlaying: (p: boolean) => void; label: React.ReactNode
}) {
  useEffect(() => {
    if (!playing) return
    if (pos >= max) { setPlaying(false); return }
    const t = window.setTimeout(() => setPos(pos + 1), 900)
    return () => window.clearTimeout(t)
  }, [playing, pos, max, setPos, setPlaying])
  const btn = 'flex size-8 items-center justify-center rounded-md border border-ink-600 text-zinc-300 transition hover:border-lab-600 hover:text-lab-300 disabled:opacity-30'
  return (
    <div className="flex flex-wrap items-center gap-2"
      onKeyDown={(e) => {
        if (e.key === 'ArrowRight') setPos(Math.min(max, pos + 1))
        if (e.key === 'ArrowLeft') setPos(Math.max(0, pos - 1))
      }}>
      <button className={btn} onClick={() => { setPlaying(false); setPos(0) }} disabled={pos === 0} aria-label="first"><ChevronFirst className="size-4" /></button>
      <button className={btn} onClick={() => { setPlaying(false); setPos(Math.max(0, pos - 1)) }} disabled={pos === 0} aria-label="back"><ChevronLeft className="size-4" /></button>
      <button className="flex h-8 items-center gap-1.5 rounded-md bg-lab-500 px-3 text-xs font-semibold text-ink-950 hover:bg-lab-400"
        onClick={() => { if (pos >= max) setPos(0); setPlaying(!playing) }} aria-label={playing ? 'pause' : 'play'}>
        {playing ? <Pause className="size-3.5" /> : <Play className="size-3.5" />}{playing ? 'Pause' : 'Play'}
      </button>
      <button className={btn} onClick={() => { setPlaying(false); setPos(Math.min(max, pos + 1)) }} disabled={pos >= max} aria-label="forward"><ChevronRight className="size-4" /></button>
      <button className={btn} onClick={() => { setPlaying(false); setPos(max) }} disabled={pos >= max} aria-label="last"><ChevronLast className="size-4" /></button>
      <input type="range" min={0} max={max} value={pos} onChange={(e) => { setPlaying(false); setPos(Number(e.target.value)) }}
        className="w-40 accent-lab-500" aria-label="position" />
      <span className="text-xs text-zinc-400">{label}</span>
    </div>
  )
}
