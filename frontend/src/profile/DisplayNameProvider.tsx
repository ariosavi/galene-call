import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import { useLocation } from 'react-router-dom'
import { ensureDevice } from '../call/deviceRegistration'
import Dialog from '../components/Dialog'
import { DISPLAY_NAME_MAX, normalizeDisplayName, useDisplayName, writeDisplayName } from './displayName'

const EditNameContext = createContext<() => void>(() => {})

export function useEditDisplayName(): () => void {
  return useContext(EditNameContext)
}

/** Asks for a display name once, then lets the person change it from a profile control. */
export default function DisplayNameProvider({ children }: { children: ReactNode }) {
  const name = useDisplayName()
  const location = useLocation()
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState('')
  const [error, setError] = useState('')

  useEffect(() => {
    if (!name) return
    void ensureDevice(name)
  }, [name])

  function openEditor() {
    setDraft(name)
    setError('')
    setEditing(true)
  }

  function save(raw: string) {
    const next = normalizeDisplayName(raw)
    if (!next) {
      setError('Enter your name.')
      return
    }
    writeDisplayName(next)
    setEditing(false)
    setError('')
  }

  const required = !name && !location.pathname.startsWith('/preview')

  return (
    <EditNameContext.Provider value={openEditor}>
      {children}
      <NameDialog
        open={required}
        title="What's your name?"
        description="People you call will see this name. It stays on this device."
        draft={required ? draft : ''}
        error={required ? error : ''}
        onDraft={setDraft}
        onError={setError}
        onSave={save}
        submitLabel="Continue"
      />
      <NameDialog
        open={!required && editing}
        title="Your name"
        description="This is the name other people see."
        draft={draft}
        error={error}
        onDraft={setDraft}
        onError={setError}
        onSave={save}
        submitLabel="Save"
        onClose={() => {
          setEditing(false)
          setError('')
        }}
      />
    </EditNameContext.Provider>
  )
}

function NameDialog({
  open,
  title,
  description,
  draft,
  error,
  onDraft,
  onError,
  onSave,
  onClose,
  submitLabel,
}: {
  open: boolean
  title: string
  description: string
  draft: string
  error: string
  onDraft: (value: string) => void
  onError: (value: string) => void
  onSave: (value: string) => void
  onClose?: () => void
  submitLabel: string
}) {
  return (
    <Dialog open={open} title={title} description={description} onClose={onClose} testId="display-name-dialog">
      <form
        onSubmit={(event) => {
          event.preventDefault()
          onSave(draft)
        }}
      >
        <div className="field">
          <label htmlFor={onClose ? 'edit-display-name' : 'display-name'}>Name</label>
          <input
            id={onClose ? 'edit-display-name' : 'display-name'}
            name="display-name"
            value={draft}
            maxLength={DISPLAY_NAME_MAX}
            autoComplete="nickname"
            enterKeyHint="done"
            placeholder="e.g. Mostafa"
            aria-invalid={error ? true : undefined}
            onChange={(event) => {
              onDraft(event.target.value)
              if (error) onError('')
            }}
          />
          {error ? <p className="field-error" role="alert">{error}</p> : null}
        </div>
        <div className="dialog__actions">
          {onClose ? (
            <button type="button" className="btn btn--ghost" onClick={onClose}>Cancel</button>
          ) : null}
          <button type="submit" className="btn btn--primary">{submitLabel}</button>
        </div>
      </form>
    </Dialog>
  )
}
