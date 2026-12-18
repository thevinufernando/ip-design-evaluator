import { createContext, useContext } from 'react'

export type JobState = 'queued' | 'running' | 'done' | 'failed' | 'cancelled'
export type StepState = 'pending' | 'running' | 'done' | 'failed' | 'cancelled'

export interface JobStep { name: string; state: StepState; started: number | null; ended: number | null; detail: string }
export interface JobErrorInfo { code: string; title?: string; category?: string; message: string; hint: string; data: Record<string, unknown> }

export interface Job {
  id: string
  kind: string
  lane: 'board' | 'sim'
  title: string
  params: Record<string, unknown>
  timeout_s: number
  state: JobState
  created: number
  started: number | null
  finished: number | null
  progress: number
  message: string
  steps: JobStep[]
  result: Record<string, unknown> | null
  error: JobErrorInfo | null
  origin: 'live'
  n_logs: number
  logs?: string[]
  rev?: number               // increases with every snapshot; older ones are ignored
}

export type Conn = 'connecting' | 'open' | 'closed'

export interface JobsApi {
  jobs: Job[]                              // newest first
  logs: Record<string, string[]>
  conn: Conn
  submit: (kind: string, params?: Record<string, unknown>) => Promise<Job>
  cancel: (id: string) => Promise<void>
  retry: (id: string) => Promise<Job>
  loadLogs: (id: string) => Promise<void>
}

export const JobsContext = createContext<JobsApi | null>(null)

export function useJobs(): JobsApi {
  const ctx = useContext(JobsContext)
  if (!ctx) throw new Error('useJobs outside JobsProvider')
  return ctx
}

export const isActive = (j: Job) => j.state === 'queued' || j.state === 'running'
