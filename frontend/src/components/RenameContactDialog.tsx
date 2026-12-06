import { useEffect, useId, useState } from 'react'
import { CONTACT_NAME_MAX } from '../contacts/types'

type Props = {
  initialName: string
  onClose: () => void
  onRename: (name: string) => Promise<void>
}

export default function RenameContactDialog({ initialName, onClose, onRename }: Props) {
  const titleId = useId()
  const [name, setName] = useState(initialName)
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
      await onRename(name)
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : 'Could not save the name.')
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
        data-testid="rename-dialog"
        onClick={event => event.stopPropagation()}
        onSubmit={event => {
          event.preventDefault()
          void submit()
        }}
      >
        <h2 id={titleId}>Rename contact</h2>
        <p>Leave the name blank to clear it.</p>
        <label htmlFor="rename-call-name">Name</label>
        <input
          id="rename-call-name"
          data-testid="rename-name"
          value={name}
          maxLength={CONTACT_NAME_MAX}
          autoFocus
          autoComplete="off"
          onChange={event => setName(event.target.value)}
        />
        <p className="dialog-hint">{name.trim().length}/{CONTACT_NAME_MAX}</p>
        {error && <p className="dialog-error" role="alert">{error}</p>}
        <div className="dialog-actions">
          <button type="button" className="secondary" onClick={onClose} disabled={saving}>Cancel</button>
          <button type="submit" disabled={saving}>{saving ? 'Saving…' : 'Save'}</button>
        </div>
      </form>
    </div>
  )
}
