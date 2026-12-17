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
}

export async function getJSON<T>(url: string, init?: RequestInit): Promise<T> {
  const r = await fetch(url, init)
  if (!r.ok) {
    let msg = `HTTP ${r.status}`
    try {
      const body = await r.json()
      if (body?.detail) msg = typeof body.detail === 'string' ? body.detail : JSON.stringify(body.detail)
    } catch {
      /* not JSON */
    }
    throw new Error(msg)
  }
  return r.json() as Promise<T>
}
