import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { autoCallState } from '../callNavigation'
import ContactsHome from '../components/ContactsHome'
import type { ContactListItem } from '../components/ContactsList'
import type { Presence } from '../components/PresenceBadge'
import { contactPath } from '../contacts/model'
import { useContacts } from '../hooks/useContacts'
import type { ContactView } from '../contacts/types'

function readSelfName() {
  return localStorage.getItem('displayName') ?? ''
}

function badge(status: ContactView['status']): Presence | null {
  if (status === 'in_call') return 'in-call'
  if (status === 'online' || status === 'offline') return status
  return null
}

function toListItem(contact: ContactView): ContactListItem {
  return {
    id: contact.id,
    name: contact.title,
    presence: badge(contact.status),
    subtitle: contact.subtitle,
  }
}

export default function Contacts() {
  const navigate = useNavigate()
  const { contacts, createContact, renameContact, removeContact } = useContacts({ poll: true })
  const [selfName, setSelfName] = useState(readSelfName)
  const [contactName, setContactName] = useState('')
  const [fieldError, setFieldError] = useState('')
  const [error, setError] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [renaming, setRenaming] = useState<ContactView | null>(null)
  const [renameValue, setRenameValue] = useState('')
  const [confirmingId, setConfirmingId] = useState<string | null>(null)

  function persistSelfName(value: string) {
    const trimmed = value.trim().replace(/\s+/g, ' ')
    setSelfName(trimmed)
    if (trimmed) localStorage.setItem('displayName', trimmed)
    else localStorage.removeItem('displayName')
  }

  async function onCreate() {
    persistSelfName(selfName)
    const trimmed = contactName.trim().replace(/\s+/g, ' ')
    if (trimmed.length > 64) {
      setFieldError('Keep the name to 64 characters.')
      return
    }
    setFieldError('')
    setError('')
    setSubmitting(true)
    try {
      const created = await createContact(trimmed)
      setContactName('')
      navigate(contactPath(created.url))
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create the call.')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <>
      <ContactsHome
        selfName={selfName}
        onSelfNameChange={setSelfName}
        onSelfNameBlur={() => persistSelfName(selfName)}
        contactName={contactName}
        onContactNameChange={(value) => {
          setContactName(value)
          if (fieldError) setFieldError('')
        }}
        onCreate={() => void onCreate()}
        submitting={submitting}
        error={error}
        fieldError={fieldError}
        contacts={contacts.map(toListItem)}
        onSelect={(id) => {
          const contact = contacts.find((item) => item.id === id)
          if (!contact) return
          const path = contactPath(contact.url)
          if (path === '/') return
          navigate(path, { state: autoCallState() })
        }}
        onRename={(id) => {
          const contact = contacts.find((item) => item.id === id)
          if (!contact) return
          setRenaming(contact)
          setRenameValue(contact.name ?? '')
        }}
        onRemove={setConfirmingId}
        confirmingId={confirmingId}
        onCancelRemove={() => setConfirmingId(null)}
        onConfirmRemove={(id) => {
          removeContact(id)
          setConfirmingId(null)
        }}
      />
      {renaming ? (
        <form
          className="card rename-card"
          onSubmit={(event) => {
            event.preventDefault()
            void renameContact(renaming.id, renameValue).then(() => setRenaming(null))
          }}
        >
          <div className="card__head">
            <h2>Rename</h2>
            <p>A blank name shows the link instead.</p>
          </div>
          <div className="field">
            <label htmlFor="rename-call">Name</label>
            <input
              id="rename-call"
              value={renameValue}
              maxLength={64}
              onChange={(event) => setRenameValue(event.target.value)}
            />
          </div>
          <div className="screen__actions">
            <button type="button" className="btn btn--ghost" onClick={() => setRenaming(null)}>Cancel</button>
            <button type="submit" className="btn btn--primary">Save</button>
          </div>
        </form>
      ) : null}
    </>
  )
}
