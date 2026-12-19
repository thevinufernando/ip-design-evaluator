import { FileCode2 } from 'lucide-react'
import { useEffect, useState } from 'react'

type Highlighter = { codeToHtml: (code: string, o: { lang: string; theme: string }) => string }
let hl: Promise<Highlighter> | null = null
/** Shiki core, loaded on first use: only SystemVerilog, C and one theme, JavaScript regex engine (no WASM). */
function highlighter(): Promise<Highlighter> {
  hl ??= Promise.all([
    import('shiki/core'), import('shiki/engine/javascript'),
    import('@shikijs/langs/system-verilog'), import('@shikijs/langs/c'), import('@shikijs/themes/vitesse-dark'),
  ]).then(([core, eng, sv, c, theme]) => core.createHighlighterCore({
    themes: [theme.default], langs: [sv.default, c.default], engine: eng.createJavaScriptRegexEngine(),
  })) as Promise<Highlighter>
  return hl
}

/** The design's RTL (or C) files from the design project, syntax-highlighted, read-only. */
export default function CodeViewer({ files }: { files: string[] }) {
  const [sel, setSel] = useState(files[0])
  const [state, setState] = useState<{ file: string; html: string; lines: number } | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const file = files.includes(sel) ? sel : files[0]

  useEffect(() => {
    if (!file) return
    let alive = true
    ;(async () => {
      try {
        const r = await fetch(`/api/source-file?path=${encodeURIComponent(file)}`)
        if (!r.ok) throw new Error(`HTTP ${r.status}`)
        const code = await r.text()
        const h = await highlighter()
        const html = h.codeToHtml(code, { lang: file.endsWith('.c') || file.endsWith('.h') ? 'c' : 'system-verilog', theme: 'vitesse-dark' })
        if (alive) { setState({ file, html, lines: code.split('\n').length }); setErr(null) }
      } catch (e) {
        if (alive) setErr((e as Error).message)
      }
    })()
    return () => { alive = false }
  }, [file])

  if (!files.length) return null
  return (
    <div className="rounded-xl border border-ink-600 bg-ink-950/70">
      <div className="flex flex-wrap items-center gap-1 border-b border-ink-700 px-2 py-1.5">
        <FileCode2 className="mx-1 size-4 text-zinc-500" />
        {files.map((f) => (
          <button key={f} onClick={() => setSel(f)} aria-pressed={f === file}
            className={`rounded-md px-2 py-0.5 font-mono text-[11px] ${f === file ? 'bg-lab-500/15 text-lab-300' : 'text-zinc-500 hover:text-zinc-300'}`}>
            {f.split('/').pop()}
          </button>
        ))}
        {state?.file === file && <span className="ml-auto pr-2 text-[10.5px] text-zinc-600">{file} · {state.lines} lines · design project, read-only</span>}
      </div>
      {err && <p className="p-3 text-xs text-err-400">Could not load {file}: {err}</p>}
      <div className={`code-view max-h-[32rem] overflow-auto p-3 text-[12px] leading-relaxed transition-opacity ${state?.file === file ? '' : 'opacity-40'}`}
        dangerouslySetInnerHTML={{ __html: state?.html ?? '' }} />
    </div>
  )
}
