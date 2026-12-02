import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ScriptRunEvent } from '../../shared/types/scripts'
import { ScriptRunner, type TerminalObserver } from './script-runner'

function harness({ fullScreen = false } = {}) {
  const typed: string[] = []
  const events: ScriptRunEvent[] = []
  let observer: TerminalObserver | null = null
  let count = 0
  const runner = new ScriptRunner({
    terminals: {
      write: (_id, data) => typed.push(Buffer.from(data).toString('utf8')),
      observe: (_id, next) => {
        observer = next
        return () => (observer = null)
      },
      isFullScreen: () => fullScreen
    },
    emit: (event) => events.push(event),
    nonce: () => `n${(count += 1)}`
  })
  const output = (text: string): void => observer?.onData(Buffer.from(text))
  const answer = (nonce: number, code: number): void => output(`\x1b]7791;n${nonce};${code}\x07`)
  return { runner, typed, events, output, answer, input: (data: number[]) => observer?.onInput(Uint8Array.from(data)), exit: () => observer?.onExit(), watching: () => observer !== null }
}

describe('ScriptRunner', () => {
  afterEach(() => vi.useRealTimers())

  it('sends each command only after the one before reports 0', () => {
    const h = harness()
    h.runner.start('t', 'update', ['cd app', 'git pull'])
    expect(h.typed).toEqual([`printf '\\033]7791;n1;%d\\007' $?\r`])
    h.answer(1, 1)
    expect(h.typed[1]).toBe(`cd app; printf '\\033]7791;n2;%d\\007' $?\r`)
    expect(h.typed).toHaveLength(2)
    h.answer(2, 0)
    h.answer(3, 0)
    expect(h.typed).toHaveLength(3)
    expect(h.events.at(-1)).toMatchObject({ status: 'succeeded', step: 2, total: 2 })
    expect(h.watching()).toBe(false)
  })

  it('stops at a failed command', () => {
    const h = harness()
    h.runner.start('t', 'update', ['false', 'never'])
    h.answer(1, 0)
    h.answer(2, 7)
    expect(h.typed.join('')).not.toContain('never')
    expect(h.events.at(-1)).toMatchObject({ status: 'failed', step: 1, exitCode: 7 })
  })

  it('reads a report split across chunks, and ignores the echo and stale answers', () => {
    const h = harness()
    h.runner.start('t', 'update', ['a'])
    h.output(`printf '\\033]7791;n1;%d\\007' $?`)
    expect(h.typed).toHaveLength(1)
    h.output('\x1b]7791;n1')
    h.output(';0\x07')
    expect(h.typed).toHaveLength(2)
    h.answer(1, 0)
    expect(h.events.at(-1)?.status).toBe('running')
  })

  it('sends no command when the terminal does not answer', () => {
    vi.useFakeTimers()
    const h = harness()
    h.runner.start('t', 'update', ['rm -rf build'])
    vi.advanceTimersByTime(5_000)
    expect(h.typed.join('')).not.toContain('rm -rf')
    expect(h.events.at(-1)?.status).toBe('refused')
    h.answer(1, 0)
    expect(h.typed).toHaveLength(1)
  })

  it('ends on Ctrl+C, on Stop and when the terminal closes', () => {
    const typedStop = harness()
    typedStop.runner.start('t', 'x', ['a', 'b'])
    typedStop.input([3])
    expect(typedStop.events.at(-1)?.status).toBe('stopped')

    const button = harness()
    button.runner.start('t', 'x', ['a'])
    button.runner.stop('t')
    expect(button.typed.at(-1)).toBe('\x03')

    const closed = harness()
    closed.runner.start('t', 'x', ['a'])
    closed.exit()
    expect(closed.events.at(-1)?.status).toBe('failed')
  })

  it('refuses a second run, and a terminal in a full-screen program', () => {
    const h = harness()
    h.runner.start('t', 'x', ['a'])
    expect(() => h.runner.start('t', 'y', ['b'])).toThrow('already running')
    h.runner.stop('t')
    const full = harness({ fullScreen: true })
    expect(() => full.runner.start('t', 'x', ['a'])).toThrow('full-screen')
    expect(full.typed).toEqual([])
  })
})
