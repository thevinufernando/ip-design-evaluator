export type CheckState = 'ok' | 'warn' | 'error' | 'checking' | 'unknown' | 'blocked'

export interface EnvCheck {
  id: string
  group: string
  label: string
  state: CheckState
  detail: string
  hint: string
  checked_at: number
  data: Record<string, unknown> | null
}

export interface Capability {
  name: string
  state: CheckState
  reasons: string[]
  /** capabilities this one is waiting for (their light shows the root cause) */
  blocked_by: string[]
}

export interface EnvStatus {
  checked_at: number
  checks: EnvCheck[]
  capabilities: Record<'source' | 'simulate' | 'board' | 'nios', Capability>
  altera_root: string
  cable: string
  mock_board?: boolean        // VERILAB_MOCK_BOARD=1: board and Nios V runs are emulated
}

/** A structured VeriLab error: {code, title, category, message, hint} from the API's `detail`. */
export interface ErrorInfo {
  code: string
  title?: string
  category?: string
  message: string
  hint?: string
  data?: Record<string, unknown>
}

export class ApiError extends Error {
  info: ErrorInfo
  status: number
  constructor(info: ErrorInfo, status: number) {
    super(info.message)
    this.info = info
    this.status = status
  }
}

/** Turn any thrown value into an ErrorInfo (network failures included). */
export function toErrorInfo(e: unknown): ErrorInfo {
  if (e instanceof ApiError) return e.info
  if (e instanceof TypeError) return { code: 'network', message: 'The VeriLab backend is not reachable', hint: 'Start it with .\\start.ps1 and reload the page' }
  return { code: 'internal', message: e instanceof Error ? e.message : String(e) }
}

export async function getJSON<T>(url: string, init?: RequestInit): Promise<T> {
  const r = await fetch(url, init)
  if (!r.ok) {
    let info: ErrorInfo = { code: r.status === 404 ? 'not_found' : 'internal', message: `HTTP ${r.status}` }
    try {
      const body = await r.json()
      const d = body?.detail
      if (d && typeof d === 'object' && !Array.isArray(d)) info = d as ErrorInfo
      else if (Array.isArray(d)) info = { code: 'bad_input', message: d.map((x: { msg?: string }) => x.msg).join('; ') }
      else if (d) info = { ...info, message: String(d) }
    } catch {
      /* not JSON */
    }
    throw new ApiError(info, r.status)
  }
  return r.json() as Promise<T>
}
