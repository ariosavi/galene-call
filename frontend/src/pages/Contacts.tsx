import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { autoCallState } from '../callNavigation'
import NewCallDialog from '../components/NewCallDialog'
import PresenceBadge from '../components/PresenceBadge'
import RenameContactDialog from '../components/RenameContactDialog'
import { contactPath } from '../contacts/model'
import { useContacts } from '../hooks/useContacts'
import type { ContactView } from '../contacts/types'
import '../contacts.css'

export default function Contacts() {
  const navigate = useNavigate()
  const { contacts, createContact, renameContact, removeContact } = useContacts({ poll: true })
  const [creating, setCreating] = useState(false)
  const [renaming, setRenaming] = useState<ContactView | null>(null)

  useEffect(() => {
    document.title = 'Contacts · Galene Call'
    return () => {
      document.title = 'Galene Call'
    }
  }, [])

  return (
    <div className="container contacts" data-testid="contacts-page">
      <header className="contacts-bar">
        <div>
          <h1>Contacts</h1>
          <p className="lede">Calls you have created or joined.</p>
        </div>
        <button type="button" data-testid="new-call-button" onClick={() => setCreating(true)}>
          New call
        </button>
      </header>

      {contacts.length === 0 ? (
        <div className="empty-state" data-testid="contacts-empty">
          <p>No contacts yet.</p>
          <p className="lede">Create a call and share the link. It will be saved here.</p>
          <button type="button" onClick={() => setCreating(true)}>New call</button>
        </div>
      ) : (
        <ul className="contact-list">
          {contacts.map(contact => (
            <ContactRow
              key={contact.id}
              contact={contact}
              onOpen={() => {
                const path = contactPath(contact.url)
                if (path === '/') return
                navigate(path, { state: autoCallState() })
              }}
              onRename={() => setRenaming(contact)}
              onRemove={() => removeContact(contact.id)}
            />
          ))}
        </ul>
      )}

      {creating && (
        <NewCallDialog
          onClose={() => setCreating(false)}
          onCreate={async name => {
            const created = await createContact(name)
            setCreating(false)
            navigate(contactPath(created.url))
          }}
        />
      )}

      {renaming && (
        <RenameContactDialog
          initialName={renaming.name ?? ''}
          onClose={() => setRenaming(null)}
          onRename={async name => {
            await renameContact(renaming.id, name)
            setRenaming(null)
          }}
        />
      )}
    </div>
  )
}

function ContactRow({
  contact,
  onOpen,
  onRename,
  onRemove,
}: {
  contact: ContactView
  onOpen: () => void
  onRename: () => void
  onRemove: () => void
}) {
  const [confirming, setConfirming] = useState(false)

  return (
    <li className="contact-row" data-testid="contact-row">
      <button type="button" className="contact-open" onClick={onOpen}>
        <span className="contact-title">{contact.title}</span>
        {contact.subtitle && <span className="contact-subtitle">{contact.subtitle}</span>}
      </button>
      {contact.status && <PresenceBadge status={contact.status} />}
      <div className="contact-actions">
        {confirming ? (
          <>
            <span className="confirm-copy">Remove from this device?</span>
            <button type="button" className="ghost" onClick={() => setConfirming(false)}>Cancel</button>
            <button type="button" className="danger" data-testid="confirm-remove" onClick={onRemove}>Remove</button>
          </>
        ) : (
          <>
            <button type="button" className="ghost" onClick={onRename}>Rename</button>
            <button type="button" className="ghost" onClick={() => setConfirming(true)}>Remove</button>
          </>
        )}
      </div>
    </li>
  )
}
