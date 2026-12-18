import { createContext, useContext } from 'react'
import type { Capability, EnvStatus } from './api'

export type Target = 'board' | 'sim' | 'nios'

export interface EnvApi {
  status: EnvStatus | null
  error: string | null
  recheck: () => Promise<void>
  rechecking: boolean
  envOpen: boolean
  setEnvOpen: (open: boolean) => void
}

export const EnvContext = createContext<EnvApi | null>(null)

export function useEnv(): EnvApi {
  const ctx = useContext(EnvContext)
  if (!ctx) throw new Error('useEnv outside EnvProvider')
  return ctx
}

const CAP: Record<Target, 'board' | 'simulate' | 'nios'> = { board: 'board', sim: 'simulate', nios: 'nios' }

/** Readiness of a live target from the environment checks: can a run start now? */
export function useTargetReadiness(target: Target): { cap: Capability | null; ready: boolean } {
  const { status, error } = useEnv()
  if (error) return { cap: null, ready: false }                      // backend down: nothing can start
  const cap = status?.capabilities[CAP[target]] ?? null
  return { cap, ready: !cap || cap.state === 'ok' || cap.state === 'warn' || cap.state === 'checking' || cap.state === 'unknown' }
}
