import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { WaveSignal, Waveform } from '../../lib/live'

/**
 * Waveform of a Questa run (from the VCD the VeriLab testbench dumps).
 * 1-bit signals are drawn as logic levels, vectors as value segments; X/Z in red.
 * Hover moves a cursor and shows every value at that time; clock edges give the cycle grid.
 */
const NAME_W = 190
const VAL_W = 120
const ROW_H = 26
const AXIS_H = 24
const MIN_CYCLE_PX = 30

type WRadix = 'hex' | 'dec'

interface Seg { t0: number; t1: number; v: string }

function segments(sig: WaveSignal, end: number): Seg[] {
  const ch = sig.changes
  return ch.map(([t, v], i) => ({ t0: t, t1: i + 1 < ch.length ? ch[i + 1][0] : end, v }))
}

function valueAt(sig: WaveSignal, t: number): string {
  let v = sig.changes[0]?.[1] ?? 'x'
  for (const [tt, vv] of sig.changes) {
    if (tt > t) break
    v = vv
  }
  return v
}

function show(v: string, width: number, radix: WRadix): string {
  if (width === 1 || v === 'x' || v === 'z') return v
  return radix === 'hex' ? v : BigInt('0x' + v).toString()
}

function label(sig: WaveSignal): { scope: string; name: string } {
  const parts = sig.scope.split('.').slice(1)          // drop "verilab_tb"
  return { scope: parts.length ? parts[parts.length - 1] + '.' : '', name: sig.name }
}

export default function WaveformView({ wave }: { wave: Waveform }) {
  const box = useRef<HTMLDivElement>(null)
  const [boxW, setBoxW] = useState(900)
  const [cursor, setCursor] = useState<number | null>(null)
  const [radix, setRadix] = useState<WRadix>('hex')
  const [internals, setInternals] = useState(true)

  useLayoutEffect(() => {
    const el = box.current
    if (!el) return
    const ro = new ResizeObserver(() => setBoxW(el.clientWidth))
    ro.observe(el)
    setBoxW(el.clientWidth)
    return () => ro.disconnect()
  }, [])

  const toNs = (t: number) => (t * wave.timescale_fs) / 1e6
  const endNs = toNs(wave.end_time) || 1
  const top = wave.signals.filter((s) => s.scope.split('.').length === 1)
  const inner = wave.signals.filter((s) => s.scope.split('.').length > 1)
  const shown = internals ? [...top, ...inner] : top
  const clk = top.find((s) => s.name === 'clk' && s.width === 1)
  const edges = useMemo(() => (clk ? clk.changes.filter(([, v]) => v === '1').map(([t]) => toNs(t)) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [clk, wave.timescale_fs])
  const plotW = Math.max(boxW - NAME_W - VAL_W - 4, edges.length * MIN_CYCLE_PX, 320)
  const x = (ns: number) => (ns / endNs) * plotW
  const markers = ['in_valid', 'out_valid'].flatMap((n) => {
    const s = top.find((q) => q.name === n)
    const rise = s?.changes.find(([, v]) => v === '1')
    return rise ? [{ name: n, ns: toNs(rise[0]) }] : []
  })
  const height = AXIS_H + shown.length * ROW_H + (internals && inner.length ? 18 : 0) + 4
  const cursorT = cursor == null ? wave.end_time : (cursor * 1e6) / wave.timescale_fs

  const rowY = (i: number) => AXIS_H + i * ROW_H + (internals && inner.length && i >= top.length ? 18 : 0)

  const onMove = (e: React.MouseEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect()
    const px = e.clientX - r.left
    setCursor(Math.max(0, Math.min(endNs, (px / plotW) * endNs)))
  }

  return (
    <div className="rounded-lg border border-ink-600 bg-ink-950/70">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-ink-700 px-3 py-2 text-[11px] text-zinc-400">
        <span>
          Waveform · {endNs.toLocaleString()} ns{edges.length ? ` · ${edges.length} clock cycles at 50 MHz` : ' · combinational (zero-delay RTL)'}
          {cursor != null && <span className="ml-2 font-mono text-lab-300">t = {cursor.toFixed(1)} ns{edges.length ? ` (cycle ${edges.filter((e) => e <= cursor).length})` : ''}</span>}
        </span>
        <span className="flex items-center gap-3">
          {inner.length > 0 && (
            <label className="flex items-center gap-1.5"><input type="checkbox" className="accent-lab-500" checked={internals}
              onChange={(e) => setInternals(e.target.checked)} />design internals ({inner.length})</label>
          )}
          <span className="flex overflow-hidden rounded border border-ink-600">
            {(['hex', 'dec'] as WRadix[]).map((r) => (
              <button key={r} onClick={() => setRadix(r)} className={`px-1.5 ${radix === r ? 'bg-lab-700/40 text-lab-300' : ''}`}>{r}</button>
            ))}
          </span>
        </span>
      </div>
      <div ref={box} className="flex text-[11px]">
        {/* names + values at the cursor */}
        <div className="shrink-0" style={{ width: NAME_W + VAL_W }}>
          <div style={{ height: AXIS_H }} />
          {shown.map((s, i) => {
            const { scope, name } = label(s)
            const v = show(valueAt(s, cursorT), s.width, radix)
            return (
              <div key={s.id}>
                {internals && inner.length > 0 && i === top.length && (
                  <div className="flex h-[18px] items-end px-2 text-[10px] uppercase tracking-wider text-zinc-600">design internals</div>
                )}
                <div className="flex items-center border-b border-ink-800/70" style={{ height: ROW_H }} title={`${s.id} [${s.width}]`}>
                  <span className="truncate px-2 font-mono text-zinc-300" style={{ width: NAME_W }}>
                    <span className="text-zinc-600">{scope}</span>{name}{s.width > 1 && <span className="text-zinc-600">[{s.width - 1}:0]</span>}
                  </span>
                  <span className={`truncate px-2 text-right font-mono ${v === 'x' || v === 'z' ? 'text-err-400' : 'text-lab-300'}`} style={{ width: VAL_W }} title={v}>{v}</span>
                </div>
              </div>
            )
          })}
        </div>
        {/* plot */}
        <div className="min-w-0 flex-1 overflow-x-auto">
          <svg width={plotW} height={height} onMouseMove={onMove} onMouseLeave={() => setCursor(null)} className="block select-none">
            {/* cycle grid */}
            {edges.map((e, i) => (
              <g key={i}>
                <line x1={x(e)} x2={x(e)} y1={AXIS_H - 6} y2={height} stroke="#1f2e23" strokeWidth={1} />
                {(edges.length < 60 || i % 5 === 0) && <text x={x(e) + 3} y={AXIS_H - 9} fill="#5a6b5e" fontSize={10}>{i}</text>}
              </g>
            ))}
            {!edges.length && [0, 0.25, 0.5, 0.75, 1].map((f) => (
              <text key={f} x={Math.min(f * plotW + 3, plotW - 40)} y={AXIS_H - 9} fill="#5a6b5e" fontSize={10}>{(f * endNs).toFixed(0)} ns</text>
            ))}
            {markers.map((m) => (
              <g key={m.name}>
                <line x1={x(m.ns)} x2={x(m.ns)} y1={AXIS_H} y2={height} stroke={m.name === 'out_valid' ? '#39ff88' : '#6ee7c8'} strokeDasharray="3 3" strokeOpacity={0.7} />
              </g>
            ))}
            {shown.map((s, i) => <Row key={s.id} sig={s} y={rowY(i)} end={wave.end_time} toX={(t) => x(toNs(t))} radix={radix} />)}
            {cursor != null && <line x1={x(cursor)} x2={x(cursor)} y1={0} y2={height} stroke="#f2c14e" strokeWidth={1} />}
          </svg>
        </div>
      </div>
      {markers.length > 0 && (
        <div className="flex gap-4 border-t border-ink-700 px-3 py-1.5 text-[10px] text-zinc-500">
          <span><span className="mr-1 inline-block h-0 w-4 border-t border-dashed border-mint-400 align-middle" />operands offered (in_valid)</span>
          <span><span className="mr-1 inline-block h-0 w-4 border-t border-dashed border-lab-500 align-middle" />result valid (out_valid)</span>
        </div>
      )}
    </div>
  )
}

function Row({ sig, y, end, toX, radix }: { sig: WaveSignal; y: number; end: number; toX: (t: number) => number; radix: WRadix }) {
  const segs = segments(sig, end)
  const hi = y + 5
  const lo = y + ROW_H - 7
  const mid = (hi + lo) / 2
  if (sig.width === 1) {
    let d = ''
    const bad: React.ReactNode[] = []
    segs.forEach((s, i) => {
      const x0 = toX(s.t0)
      const x1 = toX(s.t1)
      if (s.v === 'x' || s.v === 'z') {
        bad.push(<rect key={i} x={x0} y={hi} width={Math.max(1, x1 - x0)} height={lo - hi} fill="#ff5c6c" fillOpacity={0.18} />)
        d += `${d ? 'L' : 'M'}${x0},${mid} L${x1},${mid} `
        return
      }
      const yy = s.v === '1' ? hi : lo
      d += `${d ? 'L' : 'M'}${x0},${yy} L${x1},${yy} `
    })
    return (
      <g>
        {bad}
        <path d={d} fill="none" stroke={sig.name === 'clk' ? '#5a6b5e' : '#39ff88'} strokeWidth={1.5} />
      </g>
    )
  }
  return (
    <g>
      {segs.map((s, i) => {
        const x0 = toX(s.t0)
        const x1 = toX(s.t1)
        const w = x1 - x0
        const bad = s.v === 'x' || s.v === 'z'
        const k = Math.min(3, w / 2)
        const text = show(s.v, sig.width, radix)
        const fits = text.length * 6.4 + 8 < w
        return (
          <g key={i}>
            <polygon points={`${x0},${mid} ${x0 + k},${hi} ${x1 - k},${hi} ${x1},${mid} ${x1 - k},${lo} ${x0 + k},${lo}`}
              fill={bad ? '#ff5c6c' : '#39ff88'} fillOpacity={bad ? 0.15 : 0.07} stroke={bad ? '#ff5c6c' : '#1fd96b'} strokeOpacity={0.7} strokeWidth={1} />
            {(fits || w > 14) && (
              <text x={x0 + w / 2} y={mid + 3.5} textAnchor="middle" fill={bad ? '#ff5c6c' : '#9dffc4'} fontSize={10.5} fontFamily="var(--font-mono)">
                {fits ? text : '…'}
                <title>{text}</title>
              </text>
            )}
          </g>
        )
      })}
    </g>
  )
}
