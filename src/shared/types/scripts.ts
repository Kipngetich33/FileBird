/** Saved scripts (Milestone 12): kept on this computer, typed into a terminal to run. */
export interface ScriptInput {
  name: string
  description: string
  /** One command per line. */
  body: string
  /** Offered in the local pane. */
  local: boolean
  /** Offered on every server. */
  anyServer: boolean
  /** Saved connections it is offered on, when not on every server. */
  connectionIds: string[]
}

export interface Script extends ScriptInput {
  id: string
  createdAt: string
  updatedAt: string
}

/** The pane a script would run in. */
export type ScriptTarget = { side: 'local' } | { side: 'remote'; connectionId: string }

export type ScriptRunStatus = 'checking' | 'running' | 'succeeded' | 'failed' | 'stopped' | 'refused'

export interface ScriptRunEvent {
  terminalId: string
  name: string
  status: ScriptRunStatus
  /** The step being run, from 1; 0 before the first is sent. */
  step: number
  total: number
  exitCode: number | null
  message: string | null
}
