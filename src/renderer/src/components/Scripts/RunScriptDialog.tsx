import { useEffect, useState, type JSX } from 'react'
import { parseScript } from '@shared/script-steps'
import type { AppErrorPayload } from '@shared/types/errors'
import type { Script, ScriptTarget } from '@shared/types/scripts'
import { Dialog, PRIMARY_BUTTON, SECONDARY_BUTTON } from '@renderer/components/Connection/Dialog'
import { scriptsService } from '@renderer/services/scripts.service'

interface RunScriptDialogProps {
  target: ScriptTarget
  /** Where it would run, as the user knows it: user@host or this computer. */
  where: string
  onRun: (script: Script) => void
  onManage: () => void
  onCancel: () => void
}

/** Pick a script by name, then confirm exactly what will be typed, and where. */
export function RunScriptDialog({ target, where, onRun, onManage, onCancel }: RunScriptDialogProps): JSX.Element {
  const [scripts, setScripts] = useState<Script[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const [index, setIndex] = useState(0)
  const [chosen, setChosen] = useState<Script | null>(null)

  const connectionId = target.side === 'remote' ? target.connectionId : null
  useEffect(() => {
    void scriptsService
      .listFor(connectionId === null ? { side: 'local' } : { side: 'remote', connectionId })
      .then(setScripts)
      .catch((cause: AppErrorPayload) => setError(cause.message))
  }, [connectionId])

  if (chosen !== null) {
    const parsed = parseScript(chosen.body)
    return (
      <Dialog
        key="confirm"
        wide
        title={`Run "${chosen.name}" on ${where}?`}
        onDismiss={onCancel}
        actions={
          <>
            <button type="button" data-autofocus onClick={onCancel} className={SECONDARY_BUTTON}>
              Cancel
            </button>
            <button type="button" data-testid="script-confirm" disabled={!parsed.ok} onClick={() => onRun(chosen)} className={PRIMARY_BUTTON}>
              Run
            </button>
          </>
        }
      >
        <p>
          These commands will be typed into the terminal, one at a time, stopping if one fails. Make sure the terminal is at a
          prompt, with nothing else running.
        </p>
        <pre
          data-testid="script-preview"
          className="max-h-72 overflow-auto rounded-md border border-white/[0.07] bg-black/30 px-3 py-2 font-mono text-[12px] whitespace-pre-wrap text-zinc-100 select-text"
        >
          {parsed.ok ? parsed.steps.join('\n') : `Line ${parsed.line}: ${parsed.message}`}
        </pre>
      </Dialog>
    )
  }

  const matches = (scripts ?? []).filter((script) => script.name.toLowerCase().includes(query.trim().toLowerCase()))
  const selected = Math.min(index, Math.max(0, matches.length - 1))

  return (
    <Dialog
      key="pick"
      title={`Run a script on ${where}`}
      onDismiss={onCancel}
      actions={
        <>
          <button type="button" data-testid="script-manage" onClick={onManage} className={SECONDARY_BUTTON}>
            Manage Scripts…
          </button>
          <button type="button" onClick={onCancel} className={SECONDARY_BUTTON}>
            Cancel
          </button>
        </>
      }
    >
      <input
        data-autofocus
        data-testid="script-search"
        aria-label="Script name"
        placeholder="Type a script name, then Enter"
        spellCheck={false}
        value={query}
        onChange={(event) => {
          setQuery(event.target.value)
          setIndex(0)
        }}
        onKeyDown={(event) => {
          if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault()
            setIndex(Math.max(0, Math.min(matches.length - 1, selected + (event.key === 'ArrowDown' ? 1 : -1))))
          } else if (event.key === 'Enter') {
            event.preventDefault()
            setChosen(matches[selected] ?? null)
          }
        }}
        className="w-full rounded-md border border-white/10 bg-black/30 px-3 py-1.5 font-mono text-[12px] text-zinc-100 focus:border-sky-500/60 focus:outline-none"
      />
      {error !== null && <p role="alert" className="text-red-300">{error}</p>}
      {scripts !== null && matches.length === 0 && (
        <p>{scripts.length === 0 ? 'No scripts are allowed here yet. Add one in Manage Scripts.' : 'No script has that name.'}</p>
      )}
      <ul className="max-h-60 overflow-y-auto">
        {matches.map((script, position) => (
          <li key={script.id}>
            <button
              type="button"
              data-testid="script-option"
              aria-current={position === selected}
              onClick={() => setChosen(script)}
              className={`w-full rounded px-2 py-1 text-left ${position === selected ? 'bg-sky-500/15 text-sky-100' : 'text-zinc-300 hover:bg-white/5'}`}
            >
              <span className="font-mono">{script.name}</span>
              {script.description !== '' && <span className="ml-2 text-zinc-500">{script.description}</span>}
            </button>
          </li>
        ))}
      </ul>
    </Dialog>
  )
}
