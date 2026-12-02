import { useCallback, useEffect, useState, type JSX } from 'react'
import type { ConnectionInfo } from '@shared/types/connection'
import type { ConnectionSummary } from '@shared/types/connections'
import type { AppErrorPayload } from '@shared/types/errors'
import type { Script, ScriptInput } from '@shared/types/scripts'
import { Dialog, PRIMARY_BUTTON, SECONDARY_BUTTON } from '@renderer/components/Connection/Dialog'
import { connectionsService } from '@renderer/services/connections.service'
import { scriptsService } from '@renderer/services/scripts.service'

const FIELD =
  'w-full rounded-md border border-white/10 bg-black/30 px-3 py-1.5 text-[12px] text-zinc-100 focus:border-sky-500/60 focus:outline-none'

interface Draft extends ScriptInput {
  /** Null for a script not saved yet. */
  id: string | null
}

const toDraft = ({ id, name, description, body, local, anyServer, connectionIds }: Script): Draft => ({
  id,
  name,
  description,
  body,
  local,
  anyServer,
  connectionIds
})

/** The saved scripts: a list on the left, the one being edited on the right. */
export function ScriptsDialog({ connection, onClose }: { connection: ConnectionInfo | null; onClose: () => void }): JSX.Element {
  const [scripts, setScripts] = useState<Script[]>([])
  const [profiles, setProfiles] = useState<ConnectionSummary[]>([])
  const [draft, setDraft] = useState<Draft | null>(null)
  const [message, setMessage] = useState<{ text: string; failed: boolean } | null>(null)
  const [confirmingDelete, setConfirmingDelete] = useState(false)

  const fail = (cause: unknown): void => setMessage({ text: (cause as AppErrorPayload).message, failed: true })
  const reload = useCallback(() => scriptsService.list().then(setScripts).catch(fail), [])

  useEffect(() => {
    void reload()
    void connectionsService.list().then(setProfiles).catch(fail)
  }, [reload])

  const edit = (next: Draft | null): void => {
    setDraft(next)
    setMessage(null)
    setConfirmingDelete(false)
  }
  const change = (part: Partial<Draft>): void => {
    setDraft((current) => (current === null ? null : { ...current, ...part }))
    setMessage(null)
  }

  /** A new script starts allowed only on the server connected now, if it is saved. */
  const startNew = (): void => {
    const here = profiles.filter(
      (p) => connection !== null && p.host === connection.host && p.port === connection.port && p.username === connection.username
    )
    edit({ id: null, name: '', description: '', body: '', local: false, anyServer: false, connectionIds: here.map((p) => p.id) })
  }

  async function save(): Promise<void> {
    if (draft === null) return
    const { id, ...input } = draft
    // Connections deleted since the script was saved are dropped.
    input.connectionIds = input.connectionIds.filter((wanted) => profiles.some((p) => p.id === wanted))
    try {
      const saved = await scriptsService.save(id, input)
      await reload()
      setDraft(toDraft(saved))
      setMessage({ text: 'Saved.', failed: false })
    } catch (cause) {
      fail(cause)
    }
  }

  async function remove(id: string): Promise<void> {
    if (!confirmingDelete) return setConfirmingDelete(true)
    try {
      await scriptsService.remove(id)
      edit(null)
      await reload()
    } catch (cause) {
      fail(cause)
    }
  }

  const checkbox = (label: string, checked: boolean, onChange: (next: boolean) => void, testId: string, disabled = false): JSX.Element => (
    <label className={`flex items-center gap-2 ${disabled ? 'text-zinc-600' : 'text-zinc-300'}`}>
      <input type="checkbox" data-testid={testId} checked={checked} disabled={disabled} onChange={(event) => onChange(event.target.checked)} />
      {label}
    </label>
  )

  return (
    <Dialog
      wide
      title="Scripts"
      onDismiss={onClose}
      actions={
        <button type="button" data-testid="scripts-close" onClick={onClose} className={SECONDARY_BUTTON}>
          Close
        </button>
      }
    >
      <div className="flex min-h-80 gap-4">
        <div className="flex w-48 shrink-0 flex-col gap-1">
          <button type="button" data-autofocus data-testid="script-new" onClick={startNew} className={SECONDARY_BUTTON}>
            New script
          </button>
          <ul className="max-h-96 overflow-y-auto">
            {scripts.map((script) => (
              <li key={script.id}>
                <button
                  type="button"
                  data-testid="script-item"
                  onClick={() => edit(toDraft(script))}
                  className={`w-full truncate rounded px-2 py-1 text-left font-mono ${
                    draft?.id === script.id ? 'bg-sky-500/15 text-sky-100' : 'text-zinc-300 hover:bg-white/5'
                  }`}
                >
                  {script.name}
                </button>
              </li>
            ))}
          </ul>
        </div>

        {draft === null ? (
          <p className="flex-1">
            Save the commands you run often, then run them in a terminal with Cmd/Ctrl+Shift+R. Scripts are kept on this computer.
          </p>
        ) : (
          <form
            className="min-w-0 flex-1 space-y-3"
            onSubmit={(event) => {
              event.preventDefault()
              void save()
            }}
          >
            <input
              data-testid="script-name"
              aria-label="Name"
              placeholder="Name, e.g. update_services"
              spellCheck={false}
              value={draft.name}
              onChange={(event) => change({ name: event.target.value })}
              className={`${FIELD} font-mono`}
            />
            <input
              data-testid="script-description"
              aria-label="Description"
              placeholder="Description (optional)"
              maxLength={200}
              value={draft.description}
              onChange={(event) => change({ description: event.target.value })}
              className={FIELD}
            />
            <textarea
              data-testid="script-body"
              aria-label="Commands"
              placeholder={'One command per line, e.g.\ncd ~/frappe-bench/apps/myapp\ngit pull --ff-only\nbench migrate'}
              spellCheck={false}
              rows={8}
              value={draft.body}
              onChange={(event) => change({ body: event.target.value })}
              className={`${FIELD} font-mono`}
            />
            <p className="text-zinc-500">Stored as plain text: don’t put passwords or keys in a script.</p>
            <fieldset className="space-y-1">
              <legend className="mb-1 text-zinc-500">Where it can run</legend>
              {checkbox('This computer', draft.local, (local) => change({ local }), 'script-local')}
              {checkbox('All servers', draft.anyServer, (anyServer) => change({ anyServer }), 'script-any-server')}
              <div className="max-h-32 space-y-1 overflow-y-auto pl-5">
                {profiles.map((profile) => (
                  <div key={profile.id}>
                    {checkbox(
                      `${profile.name} (${profile.username}@${profile.host})`,
                      draft.anyServer || draft.connectionIds.includes(profile.id),
                      (on) =>
                        change({
                          connectionIds: on
                            ? [...draft.connectionIds, profile.id]
                            : draft.connectionIds.filter((id) => id !== profile.id)
                        }),
                      'script-server',
                      draft.anyServer
                    )}
                  </div>
                ))}
                {profiles.length === 0 && <p className="text-zinc-600">No saved connections yet.</p>}
              </div>
            </fieldset>
            {message !== null && (
              <p role={message.failed ? 'alert' : 'status'} data-testid="script-message" className={message.failed ? 'text-red-300' : 'text-emerald-300'}>
                {message.text}
              </p>
            )}
            <div className="flex gap-2">
              <button type="submit" data-testid="script-save" className={PRIMARY_BUTTON}>
                Save
              </button>
              {draft.id !== null && (
                <button type="button" data-testid="script-delete" onClick={() => void remove(draft.id as string)} className={SECONDARY_BUTTON}>
                  {confirmingDelete ? 'Click again to delete' : 'Delete'}
                </button>
              )}
            </div>
          </form>
        )}
      </div>
    </Dialog>
  )
}
