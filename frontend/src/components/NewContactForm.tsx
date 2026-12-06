import { useEffect, useRef } from 'react'

export function normalizeContactName(name: string) {
  return name.trim().replace(/\s+/g, ' ')
}

export function contactNameError(name: string): string | null {
  const trimmed = normalizeContactName(name)
  if (!trimmed) return 'Enter a name for this contact.'
  if (trimmed.length > 40) return 'Keep the name to 40 characters.'
  return null
}

type Props = {
  name: string
  onNameChange: (value: string) => void
  onSubmit: () => void
  submitting?: boolean
  error?: string
  fieldError?: string
}

export default function NewContactForm({
  name,
  onNameChange,
  onSubmit,
  submitting = false,
  error,
  fieldError,
}: Props) {
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (fieldError) inputRef.current?.focus()
  }, [fieldError])

  return (
    <form
      className="card"
      noValidate
      onSubmit={(event) => {
        event.preventDefault()
        if (!submitting) onSubmit()
      }}
    >
      <div className="card__head">
        <h2>New contact</h2>
        <p>Name the person, then share the link. The same link is used for every call.</p>
      </div>
      <div className="field">
        <label htmlFor="contact-name">Name</label>
        <input
          ref={inputRef}
          id="contact-name"
          name="contact-name"
          value={name}
          onChange={(event) => onNameChange(event.target.value)}
          maxLength={40}
          placeholder="e.g. Alex Rivera"
          autoComplete="off"
          enterKeyHint="done"
          aria-invalid={fieldError ? true : undefined}
          aria-describedby={fieldError ? 'contact-name-error' : undefined}
          disabled={submitting}
        />
        {fieldError ? (
          <p id="contact-name-error" className="field-error" role="alert">
            {fieldError}
          </p>
        ) : null}
      </div>
      {error ? (
        <p className="banner" role="alert">
          {error}
        </p>
      ) : null}
      <button type="submit" className="btn btn--primary" disabled={submitting}>
        {submitting ? 'Creating…' : 'Create contact'}
      </button>
    </form>
  )
}
