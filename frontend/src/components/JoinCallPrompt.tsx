import { useEffect, useId, useState } from 'react'
import { shortLink } from '../contacts/model'
import { contactsStore } from '../contacts/store'
import { CONTACT_NAME_MAX } from '../contacts/types'

type Props = {
  roomId: string
  code: string
  url: string
  serverName: string | null
  paused: boolean
}

/** Asks for a name the first time this device opens someone else's call link. */
export default function JoinCallPrompt({ roomId, code, url, serverName, paused }: Props) {
  const titleId = useId()
  const fallback = shortLink(`/c/${code}`)
  const [open, setOpen] = useState(false)
  const [name, setName] = useState(fallback)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (!roomId || !code) return
    const result = contactsStore.adoptRoom({
      id: roomId,
      url: url || `/c/${code}`,
      name: serverName,
    })
    if (result.needsName) {
      setName((current) => (current.trim() ? current : fallback))
      setOpen(true)
    } else {
      setOpen(false)
    }
  }, [roomId, code, url, serverName, fallback])

  async function save(raw: string) {
    const next = raw.trim() || fallback
    setSaving(true)
    setError('')
    try {
      await contactsStore.renameContact(roomId, next)
      setOpen(false)
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : 'Could not save the name.')
      setSaving(false)
    }
  }

  if (!open || paused) return null

  return (
    <div className="join-prompt">
      <form
        className="card"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        data-testid="join-call-dialog"
        onSubmit={(event) => {
          event.preventDefault()
          void save(name)
        }}
      >
        <div className="card__head">
          <h2 id={titleId}>Name this call</h2>
          <p>Save a name so you can find this call later. You can rename it any time.</p>
        </div>
        <div className="field">
          <label htmlFor="join-call-name">Name</label>
          <input
            id="join-call-name"
            data-testid="join-call-name"
            value={name}
            maxLength={CONTACT_NAME_MAX}
            autoFocus
            autoComplete="off"
            onChange={(event) => setName(event.target.value)}
          />
        </div>
        {error ? <p className="field-error" role="alert">{error}</p> : null}
        <div className="screen__actions">
          <button
            type="button"
            className="btn btn--ghost"
            disabled={saving}
            onClick={() => {
              contactsStore.dismissNamePrompt(roomId)
              setOpen(false)
            }}
          >
            Not now
          </button>
          <button type="submit" className="btn btn--primary" disabled={saving}>
            {saving ? 'Saving…' : 'Save'}
          </button>
        </div>
      </form>
    </div>
  )
}
