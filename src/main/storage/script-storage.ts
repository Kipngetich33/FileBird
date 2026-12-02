import type { Script } from '../../shared/types/scripts'
import { createLogger } from '../logger'
import { JsonDocument } from './json-document'

const log = createLogger('storage')

interface StoreFile {
  version: 1
  scripts: Script[]
}

const isString = (value: unknown): value is string => typeof value === 'string'

function toStoredScript(value: unknown): Script | null {
  if (typeof value !== 'object' || value === null) return null
  const { id, name, description, body, local, anyServer, connectionIds, createdAt, updatedAt } = value as Record<string, unknown>
  if (
    !isString(id) || !isString(name) || !isString(description) || !isString(body) ||
    typeof local !== 'boolean' || typeof anyServer !== 'boolean' ||
    !Array.isArray(connectionIds) || !connectionIds.every(isString) ||
    !isString(createdAt) || !isString(updatedAt)
  ) {
    return null
  }
  return { id, name, description, body, local, anyServer, connectionIds: [...connectionIds], createdAt, updatedAt }
}

function parseStore(value: unknown): StoreFile {
  const list = (value as { scripts?: unknown } | null)?.scripts
  if (!Array.isArray(list)) throw new Error('missing "scripts"')
  const scripts: Script[] = []
  for (const entry of list) {
    const script = toStoredScript(entry)
    if (script === null) log.warn('Skipped a malformed saved script')
    else scripts.push(script)
  }
  return { version: 1, scripts }
}

/** scripts.json: the user's saved scripts, as plain text, on this computer only. */
export class ScriptStorage {
  private readonly document: JsonDocument<StoreFile>

  constructor(filePath: string) {
    this.document = new JsonDocument({ path: filePath, empty: () => ({ version: 1, scripts: [] }), parse: parseStore })
  }

  async list(): Promise<Script[]> {
    return (await this.document.read()).scripts
  }

  /** `change` sees the current list inside the write queue, so checks can't race. */
  async update(change: (scripts: Script[]) => Script[]): Promise<void> {
    await this.document.update((store) => ({ ...store, scripts: change(store.scripts) }))
  }
}
