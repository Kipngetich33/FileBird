import { IPC } from '../../shared/constants/channels'
import { MAX_SCRIPT_LENGTH, parseScript } from '../../shared/script-steps'
import type { Script, ScriptInput, ScriptTarget } from '../../shared/types/scripts'
import { AppError } from '../errors'
import type { ScriptRunner } from '../scripts/script-runner'
import type { ScriptsService } from '../scripts/scripts.service'
import type { TerminalService } from '../terminal/terminal.service'
import { handle } from './handle'
import { assertBoolean, assertName, assertObject, assertString, assertUuid } from './validate'

function assertInput(value: unknown): ScriptInput {
  const input = assertObject(value, 'script')
  const ids = input['connectionIds']
  if (!Array.isArray(ids) || ids.length > 500) throw new AppError('INVALID_INPUT', 'Expected a list of connections.')
  return {
    name: assertName(input['name']),
    description: assertString(input['description'], 'description', 200),
    body: assertString(input['body'], 'body', MAX_SCRIPT_LENGTH),
    local: assertBoolean(input['local'], 'local'),
    anyServer: assertBoolean(input['anyServer'], 'anyServer'),
    connectionIds: ids.map((id) => assertUuid(id, 'connectionId'))
  }
}

function assertTarget(value: unknown): ScriptTarget {
  const target = assertObject(value, 'target')
  if (target['side'] === 'local') return { side: 'local' }
  if (target['side'] === 'remote') return { side: 'remote', connectionId: assertUuid(target['connectionId'], 'connectionId') }
  throw new AppError('INVALID_INPUT', 'Unknown side.')
}

export interface ScriptsIpcDependencies {
  scripts: ScriptsService
  runner: ScriptRunner
  terminals: TerminalService
  platform: NodeJS.Platform
}

/**
 * Saved scripts. A run names a script and a terminal by id: the renderer never
 * sends the text to be typed, and where the terminal runs is main's own record.
 */
export function registerScriptsIpc({ scripts, runner, terminals, platform }: ScriptsIpcDependencies): void {
  handle<Script[]>(IPC.SCRIPTS_LIST, () => scripts.list())
  handle<Script[]>(IPC.SCRIPTS_LIST_FOR, (target) => scripts.listFor(assertTarget(target)))
  handle<Script>(IPC.SCRIPTS_SAVE, (id, input) => scripts.save(id === null ? null : assertUuid(id, 'id'), assertInput(input)))
  handle<void>(IPC.SCRIPTS_DELETE, (id) => scripts.delete(assertUuid(id, 'id')))

  handle<void>(IPC.SCRIPTS_RUN, async (rawTerminal, rawScript, rawVersion) => {
    const terminalId = assertUuid(rawTerminal, 'terminalId')
    const connectionId = terminals.connectionOf(terminalId)
    if (connectionId === null && platform === 'win32') {
      throw new AppError('NOT_ALLOWED', 'Scripts need a bash, zsh or sh shell, so they can’t run in a Windows terminal.')
    }
    const target: ScriptTarget = connectionId === null ? { side: 'local' } : { side: 'remote', connectionId }
    const script = await scripts.forRun(assertUuid(rawScript, 'scriptId'), assertString(rawVersion, 'updatedAt', 40), target)
    const parsed = parseScript(script.body)
    if (!parsed.ok) throw new AppError('INVALID_INPUT', `Line ${parsed.line}: ${parsed.message}`)
    runner.start(terminalId, script.name, parsed.steps)
  })

  handle<void>(IPC.SCRIPTS_STOP, (terminalId) => runner.stop(assertUuid(terminalId, 'terminalId')))
}
