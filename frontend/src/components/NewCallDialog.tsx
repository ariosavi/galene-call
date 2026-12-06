import { useEffect, useId, useState } from 'react'
import { CONTACT_NAME_MAX } from '../contacts/types'

type Props = {
  onClose: () => void
  onCreate: (name: string) => Promise<void>
}

export default function NewCallDialog({ onClose, onCreate }: Props) {
  const titleId = useId()
  const [name, setName] = useState('')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !saving) onClose()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onClose, saving])

  async function submit() {
    setSaving(true)
    setError('')
    try {
      await onCreate(name)
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : 'Could not create the call.')
      setSaving(false)
    }
  }

  return (
    <div className="dialog-backdrop" onClick={() => { if (!saving) onClose() }}>
      <form
        className="dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        data-testid="new-call-dialog"
        onClick={event => event.stopPropagation()}
        onSubmit={event => {
          event.preventDefault()
          void submit()
        }}
      >
        <h2 id={titleId}>New call</h2>
        <p>Name this call, then share the link with the other person.</p>
        <label htmlFor="new-call-name">Name</label>
        <input
          id="new-call-name"
          data-testid="new-call-name"
          value={name}
          maxLength={CONTACT_NAME_MAX}
          autoFocus
          autoComplete="off"
          placeholder="Alex"
          onChange={event => setName(event.target.value)}
        />
        <p className="dialog-hint">{name.trim().length}/{CONTACT_NAME_MAX}</p>
        {error && <p className="dialog-error" role="alert">{error}</p>}
        <div className="dialog-actions">
          <button type="button" className="secondary" onClick={onClose} disabled={saving}>Cancel</button>
          <button type="submit" data-testid="create-call" disabled={saving}>
            {saving ? 'Creating…' : 'Create call'}
          </button>
        </div>
      </form>
    </div>
  )
}
