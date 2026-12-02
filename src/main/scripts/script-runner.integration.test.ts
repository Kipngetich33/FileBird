import { existsSync } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { startSftpServer, type SftpTestServer } from '../../../test/support/sftp-container'
import type { ScriptRunEvent } from '../../shared/types/scripts'
import { Ssh2SftpProvider } from '../sftp/ssh2-provider'
import type { ShellOptions, ShellSession } from '../terminal/shell'
import { TerminalService } from '../terminal/terminal.service'
import { ScriptRunner } from './script-runner'

const pty = createRequire(import.meta.url)('node-pty') as typeof import('node-pty')

/** A terminal service and runner over whatever opens the shell, with the output kept. */
async function harness(open: (options: ShellOptions) => ShellSession | Promise<ShellSession>) {
  let output = ''
  const events: ScriptRunEvent[] = []
  const terminals = new TerminalService({
    openRemoteShell: async (_id, options) => open(options),
    homeDirectory: '/',
    onData: (id, data) => {
      output += data.toString('utf8')
      terminals.acknowledge(id, data.length)
    },
    onExit: () => undefined
  })
  const runner = new ScriptRunner({
    terminals: {
      write: (id, data) => terminals.type(id, data),
      observe: (id, observer) => terminals.observe(id, observer),
      isFullScreen: (id) => terminals.isFullScreen(id)
    },
    emit: (event) => events.push(event)
  })
  const { id } = await terminals.open({ side: 'remote', connectionId: 'c', cwd: null, cols: 200, rows: 40 })
  const finished = async (): Promise<ScriptRunEvent> => {
    for (const deadline = Date.now() + 20_000; Date.now() < deadline; ) {
      const last = events.at(-1)
      if (last !== undefined && last.status !== 'checking' && last.status !== 'running') return last
      await new Promise((resolve) => setTimeout(resolve, 20))
    }
    throw new Error('the run did not finish')
  }
  const run = async (steps: string[]): Promise<ScriptRunEvent> => {
    events.length = 0
    output = ''
    runner.start(id, 'test', steps)
    return finished()
  }
  return { id, terminals, runner, run, finished, events, output: () => output }
}

type Harness = Awaited<ReturnType<typeof harness>>

/** What every shell must do. Markers are built from a variable so the echoed command can't match. */
async function checkShell(h: Harness): Promise<void> {
  const good = await h.run(['M=MARK', 'cd /tmp', 'echo "${M}-in:$(pwd)"'])
  expect(good).toMatchObject({ status: 'succeeded', step: 3 })
  expect(h.output()).toMatch(/MARK-in:(\/private)?\/tmp/)

  // The folder and the variable stay, as when typed by hand.
  const bad = await h.run(['echo "${M}-kept:$(pwd)"', '(exit 3)', 'echo "${M}-never"'])
  expect(bad).toMatchObject({ status: 'failed', step: 2, exitCode: 3 })
  expect(h.output()).toMatch(/MARK-kept:(\/private)?\/tmp/)
  expect(h.output()).not.toContain('MARK-never')

  // A command that asks a question waits for the answer.
  h.events.length = 0
  h.runner.start(h.id, 'ask', ['read answer', 'echo "${M}-got:$answer"'])
  await new Promise((resolve) => setTimeout(resolve, 700))
  h.terminals.write(h.id, Buffer.from('yes\r'))
  expect((await h.finished()).status).toBe('succeeded')
  await new Promise((resolve) => setTimeout(resolve, 200))
  expect(h.output()).toContain('MARK-got:yes')

  h.events.length = 0
  h.runner.start(h.id, 'long', ['sleep 30', 'echo "${M}-after-stop"'])
  await new Promise((resolve) => setTimeout(resolve, 700))
  h.runner.stop(h.id)
  expect((await h.finished()).status).toBe('stopped')

  // The shell survives it all, and the next run works.
  expect((await h.run(['echo "${M}-alive"'])).status).toBe('succeeded')
  expect(h.output()).not.toContain('MARK-after-stop')
}

describe('ScriptRunner in local shells', () => {
  let home: string
  beforeAll(async () => {
    home = await mkdtemp(join(tmpdir(), 'bridgex-sh-'))
  })
  afterAll(() => rm(home, { recursive: true, force: true }))

  const local = (file: string, args: string[]) => (options: ShellOptions): ShellSession => {
    const child = pty.spawn(file, args, { cols: options.cols, rows: options.rows, cwd: home, env: { PATH: '/usr/bin:/bin', HOME: home, TERM: 'xterm-256color' } })
    child.onData((data) => options.handlers.onData(Buffer.from(data)))
    child.onExit(({ exitCode }) => options.handlers.onClose({ code: exitCode, signal: null }))
    return {
      write: (data) => child.write(Buffer.from(data).toString()),
      resize: (cols, rows) => child.resize(cols, rows),
      setFlowing: () => undefined,
      close: () => child.kill()
    }
  }

  it.each([
    ['/bin/zsh', ['-f']],
    ['/bin/bash', ['--norc', '--noprofile']],
    ['/bin/sh', []]
  ])('runs step by step in %s', async (file, args) => {
    if (!existsSync(file)) return
    const h = await harness(local(file, args))
    await checkShell(h)
    h.terminals.closeAll()
  })

  it('sends no command to a terminal busy with another program', async () => {
    const h = await harness(local('/bin/sh', []))
    h.terminals.write(h.id, Buffer.from('cat\r'))
    await new Promise((resolve) => setTimeout(resolve, 500))
    expect((await h.run(['echo should-not-be-typed'])).status).toBe('refused')
    expect(h.output()).not.toContain('should-not-be-typed')
    h.terminals.closeAll()
  })
})

describe('ScriptRunner over SSH', () => {
  let server: SftpTestServer
  beforeAll(async () => {
    server = await startSftpServer('scripts')
  })
  afterAll(async () => {
    await server?.remove()
  })

  it('runs step by step in the server’s login shell', async () => {
    const provider = new Ssh2SftpProvider()
    await provider.connect({
      host: server.host,
      port: server.port,
      username: server.username,
      auth: { type: 'password', password: server.password },
      verifyHostKey: () => true
    })
    const h = await harness((options) => provider.openShell(options))
    await checkShell(h)
    h.terminals.closeAll()
    await provider.disconnect()
  })
})
