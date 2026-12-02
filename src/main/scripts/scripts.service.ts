import { randomUUID } from 'node:crypto'
import { parseScript } from '../../shared/script-steps'
import type { ConnectionProfile } from '../../shared/types/connections'
import type { Script, ScriptInput, ScriptTarget } from '../../shared/types/scripts'
import { AppError } from '../errors'
import type { ScriptStorage } from '../storage/script-storage'

export interface ScriptsServiceOptions {
  storage: ScriptStorage
  profiles: () => Promise<ConnectionProfile[]>
  /** Who a live connection is to, or null once it has closed. */
  serverOf: (connectionId: string) => { host: string; port: number; username: string } | null
  now?: () => Date
}

const NAME = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/

/** Saved scripts, and which pane may run which. */
export class ScriptsService {
  constructor(private readonly options: ScriptsServiceOptions) {}

  async list(): Promise<Script[]> {
    return (await this.options.storage.list()).sort((a, b) => a.name.localeCompare(b.name))
  }

  /** Creates a script (id null) or replaces one. */
  async save(id: string | null, input: ScriptInput): Promise<Script> {
    if (!NAME.test(input.name)) {
      throw new AppError('INVALID_INPUT', 'A name uses letters, numbers, "_" and "-", with no spaces.')
    }
    const parsed = parseScript(input.body)
    if (!parsed.ok) throw new AppError('INVALID_INPUT', `Line ${parsed.line}: ${parsed.message}`)

    const now = (this.options.now ?? (() => new Date()))().toISOString()
    let saved: Script | null = null
    await this.options.storage.update((scripts) => {
      const previous = scripts.find((script) => script.id === id)
      if (id !== null && previous === undefined) throw new AppError('NOT_FOUND', 'That script no longer exists.')
      if (scripts.some((script) => script.id !== id && script.name.toLowerCase() === input.name.toLowerCase())) {
        throw new AppError('ALREADY_EXISTS', `There is already a script named "${input.name}".`)
      }
      const next: Script = { ...input, id: previous?.id ?? randomUUID(), createdAt: previous?.createdAt ?? now, updatedAt: now }
      saved = next
      return previous === undefined ? [...scripts, next] : scripts.map((script) => (script.id === id ? next : script))
    })
    return saved as unknown as Script
  }

  async delete(id: string): Promise<void> {
    await this.options.storage.update((scripts) => scripts.filter((script) => script.id !== id))
  }

  /** The scripts a pane offers. */
  async listFor(target: ScriptTarget): Promise<Script[]> {
    const scripts = await this.list()
    if (target.side === 'local') return scripts.filter((script) => script.local)
    const here = await this.profileIdsFor(target.connectionId)
    if (here === null) return []
    return scripts.filter((script) => script.anyServer || script.connectionIds.some((id) => here.has(id)))
  }

  /**
   * The script to run, checked against the pane it would run in. `updatedAt`
   * is the version the user confirmed: an edit since then must be seen first.
   */
  async forRun(id: string, updatedAt: string, target: ScriptTarget): Promise<Script> {
    const script = (await this.listFor(target)).find((candidate) => candidate.id === id)
    if (script === undefined) throw new AppError('NOT_ALLOWED', "That script isn't allowed here.")
    if (script.updatedAt !== updatedAt) throw new AppError('NOT_ALLOWED', 'The script changed after you confirmed it. Run it again.')
    return script
  }

  /** The saved connections that are this live server: same host, port and user. */
  private async profileIdsFor(connectionId: string): Promise<Set<string> | null> {
    const server = this.options.serverOf(connectionId)
    if (server === null) return null
    const profiles = await this.options.profiles()
    return new Set(
      profiles
        .filter((p) => p.host === server.host && p.port === server.port && p.username === server.username)
        .map((p) => p.id)
    )
  }
}
