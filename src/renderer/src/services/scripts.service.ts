import type { Script, ScriptInput, ScriptRunEvent, ScriptTarget } from '@shared/types/scripts'
import { toAppError } from './errors'

async function call<T>(invoke: () => Promise<T>): Promise<T> {
  try {
    return await invoke()
  } catch (error) {
    throw toAppError(error)
  }
}

export const scriptsService = {
  list: (): Promise<Script[]> => call(() => window.api.scripts.list()),
  listFor: (target: ScriptTarget): Promise<Script[]> => call(() => window.api.scripts.listFor(target)),
  save: (id: string | null, input: ScriptInput): Promise<Script> => call(() => window.api.scripts.save(id, input)),
  remove: (id: string): Promise<void> => call(() => window.api.scripts.delete(id)),
  run: (terminalId: string, script: Script): Promise<void> => call(() => window.api.scripts.run(terminalId, script.id, script.updatedAt)),
  stop: (terminalId: string): Promise<void> => call(() => window.api.scripts.stop(terminalId)),
  /** Returns an unsubscribe function. */
  onRun: (listener: (event: ScriptRunEvent) => void): (() => void) => window.api.scripts.onRun(listener)
}
