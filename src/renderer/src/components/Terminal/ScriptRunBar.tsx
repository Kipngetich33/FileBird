import type { JSX } from 'react'
import type { ScriptRunEvent } from '@shared/types/scripts'

function describe({ status, step, total, exitCode, message }: ScriptRunEvent): string {
  switch (status) {
    case 'checking':
      return 'checking the terminal…'
    case 'running':
      return `command ${step} of ${total}…`
    case 'succeeded':
      return `✓ finished, ${total === 1 ? '1 command' : `all ${total} commands`} succeeded`
    case 'failed':
      return `✗ ${message ?? 'failed'}${exitCode === null ? '' : ` (exit ${exitCode})`}`
    case 'stopped':
    case 'refused':
      return message ?? status
  }
}

const TONE: Record<ScriptRunEvent['status'], string> = {
  checking: 'text-zinc-400',
  running: 'text-sky-300',
  succeeded: 'text-emerald-300',
  failed: 'text-red-300',
  stopped: 'text-amber-200',
  refused: 'text-amber-200'
}

/** What a script typed into this terminal is doing, and the way to stop it. */
export function ScriptRunBar({ run, onStop, onDismiss }: { run: ScriptRunEvent; onStop: () => void; onDismiss: () => void }): JSX.Element {
  const busy = run.status === 'checking' || run.status === 'running'
  return (
    <div
      role="status"
      data-testid="script-run"
      data-status={run.status}
      className="flex shrink-0 items-center justify-between gap-3 border-t border-white/[0.06] px-3 py-1.5 text-[11px]"
    >
      <span className={`min-w-0 ${TONE[run.status]}`}>
        <span className="font-mono">{run.name}</span>: {describe(run)}
      </span>
      <button
        type="button"
        data-testid={busy ? 'script-stop' : 'script-dismiss'}
        onClick={busy ? onStop : onDismiss}
        className="shrink-0 rounded border border-white/10 px-2 py-0.5 text-zinc-300 transition hover:border-sky-500/40 hover:text-sky-200"
      >
        {busy ? 'Stop' : 'Dismiss'}
      </button>
    </div>
  )
}
