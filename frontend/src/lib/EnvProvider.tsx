import { useMemo, useState } from 'react'
import { EnvContext, type EnvApi } from './env'
import { useEnvStatus } from './useEnvStatus'

/** One environment poll for the whole page (header lights, live panels, banner). */
export function EnvProvider({ children }: { children: React.ReactNode }) {
  const { status, error, recheck, rechecking } = useEnvStatus()
  const [envOpen, setEnvOpen] = useState(false)
  const api = useMemo<EnvApi>(() => ({ status, error, recheck, rechecking, envOpen, setEnvOpen }),
    [status, error, recheck, rechecking, envOpen])
  return <EnvContext.Provider value={api}>{children}</EnvContext.Provider>
}
