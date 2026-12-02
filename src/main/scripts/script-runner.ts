import { randomBytes } from 'node:crypto'
import type { ScriptRunEvent, ScriptRunStatus } from '../../shared/types/scripts'
import { AppError } from '../errors'
import { createLogger } from '../logger'

const log = createLogger('scripts')

/** How long a terminal has to answer before it is taken not to be at a prompt. */
const PROBE_TIMEOUT_MS = 5_000
const INTERRUPT = 3

export interface TerminalObserver {
  onData: (chunk: Buffer) => void
  onInput: (data: Uint8Array) => void
  onExit: () => void
}

/** What the runner needs of the terminal service. */
export interface RunnerTerminals {
  write: (id: string, data: Uint8Array) => void
  observe: (id: string, observer: TerminalObserver) => () => void
  isFullScreen: (id: string) => boolean
}

export interface ScriptRunnerOptions {
  terminals: RunnerTerminals
  emit: (event: ScriptRunEvent) => void
  probeTimeoutMs?: number
  nonce?: () => string
}

interface Run {
  terminalId: string
  name: string
  steps: string[]
  /** 0 while checking that the shell answers. */
  step: number
  marker: RegExp | null
  /** The end of the output so far, in case a report is split across chunks. */
  tail: string
  timer: ReturnType<typeof setTimeout> | null
  stopWatching: () => void
}

/**
 * Types a script into a running shell one command at a time (Milestone 12).
 *
 * After each command, on the same line, the shell is asked to print an
 * invisible escape sequence carrying its exit status. The echo of that request
 * is plain text, so only the shell's actual answer matches. The next command is
 * sent only when the last one answered 0. Nothing here logs what is typed or
 * printed.
 */
export class ScriptRunner {
  private readonly runs = new Map<string, Run>()

  constructor(private readonly options: ScriptRunnerOptions) {}

  start(terminalId: string, name: string, steps: string[]): void {
    if (this.runs.has(terminalId)) throw new AppError('NOT_ALLOWED', 'A script is already running in this terminal.')
    if (this.options.terminals.isFullScreen(terminalId)) {
      throw new AppError('NOT_ALLOWED', 'A full-screen program is open in this terminal. Close it first.')
    }
    const run: Run = { terminalId, name, steps, step: 0, marker: null, tail: '', timer: null, stopWatching: () => undefined }
    run.stopWatching = this.options.terminals.observe(terminalId, {
      onData: (chunk) => this.read(run, chunk),
      // Ctrl+C aborts the whole line, report included, so the run ends with it.
      onInput: (data) => {
        if (data.includes(INTERRUPT)) this.finish(run, 'stopped', null, 'Stopped with Ctrl+C.')
      },
      onExit: () => this.finish(run, 'failed', null, 'The terminal closed before the script finished.')
    })
    this.runs.set(terminalId, run)
    log.info('Script started', { steps: steps.length })
    this.emit(run, 'checking')
    run.timer = setTimeout(
      () => this.finish(run, 'refused', null, "The terminal didn't answer, so no command was sent. It needs to be at a bash, zsh or sh prompt."),
      this.options.probeTimeoutMs ?? PROBE_TIMEOUT_MS
    )
    this.send(run, null)
  }

  /** Interrupts the command that is running and sends no more. */
  stop(terminalId: string): void {
    const run = this.runs.get(terminalId)
    if (run === undefined) return
    this.finish(run, 'stopped', null, 'Stopped.')
    this.options.terminals.write(terminalId, Uint8Array.of(INTERRUPT))
  }

  private send(run: Run, command: string | null): void {
    const nonce = (this.options.nonce ?? (() => randomBytes(6).toString('hex')))()
    run.marker = new RegExp(`\\x1b\\]7791;${nonce};(\\d+)\\x07`)
    run.tail = ''
    const report = `printf '\\033]7791;${nonce};%d\\007' $?`
    const line = command === null ? report : `${command}; ${report}`
    this.options.terminals.write(run.terminalId, Buffer.from(`${line}\r`, 'utf8'))
  }

  private read(run: Run, chunk: Buffer): void {
    if (run.marker === null) return
    const text = run.tail + chunk.toString('latin1')
    const found = run.marker.exec(text)
    if (found === null) {
      run.tail = text.slice(-64)
      return
    }
    run.marker = null
    const code = Number(found[1])
    if (run.timer !== null) clearTimeout(run.timer)
    run.timer = null
    // The probe reports whatever came before it, so any number means "ready".
    if (run.step > 0 && code !== 0) {
      this.finish(run, 'failed', code, `Command ${run.step} failed. The rest were not sent.`)
      return
    }
    if (run.step === run.steps.length) {
      this.finish(run, 'succeeded', 0, null)
      return
    }
    run.step += 1
    this.emit(run, 'running')
    this.send(run, run.steps[run.step - 1] as string)
  }

  private finish(run: Run, status: ScriptRunStatus, exitCode: number | null, message: string | null): void {
    if (this.runs.get(run.terminalId) !== run) return
    this.runs.delete(run.terminalId)
    if (run.timer !== null) clearTimeout(run.timer)
    run.marker = null
    run.stopWatching()
    log.info('Script ended', { status, step: run.step, exitCode })
    this.emit(run, status, exitCode, message)
  }

  private emit(run: Run, status: ScriptRunStatus, exitCode: number | null = null, message: string | null = null): void {
    this.options.emit({ terminalId: run.terminalId, name: run.name, status, step: run.step, total: run.steps.length, exitCode, message })
  }
}
