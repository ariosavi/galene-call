import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { autoCallState } from '../callNavigation'
import { ensureDevice } from '../call/deviceRegistration'
import ContactsHome from '../components/ContactsHome'
import type { ContactListItem } from '../components/ContactsList'
import Dialog from '../components/Dialog'
import type { Presence } from '../components/PresenceBadge'
import { contactPath } from '../contacts/model'
import { useContacts } from '../hooks/useContacts'
import { useDisplayName } from '../profile/displayName'
import { useEditDisplayName } from '../profile/DisplayNameProvider'
import { CONTACT_NAME_MAX, type ContactView } from '../contacts/types'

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

function absoluteUrl(url: string): string {
  const path = contactPath(url)
  return new URL(path === '/' ? '/c' : path, window.location.origin).toString()
}

export default function Contacts() {
  const navigate = useNavigate()
  const selfName = useDisplayName()
  const editName = useEditDisplayName()
  const { contacts, createContact, renameContact, removeContact } = useContacts({ poll: true })
  const [creating, setCreating] = useState(false)
  const [highlightId, setHighlightId] = useState<string | null>(null)
  const [shareUrl, setShareUrl] = useState('')
  const [copied, setCopied] = useState(false)
  const [error, setError] = useState('')
  const [renaming, setRenaming] = useState<ContactView | null>(null)
  const [renameValue, setRenameValue] = useState('')
  const [removing, setRemoving] = useState<ContactView | null>(null)

  useEffect(() => {
    if (!highlightId) return
    const node = document.querySelector(`[data-contact-id="${highlightId}"]`)
    node?.scrollIntoView({ block: 'nearest' })
    const timer = window.setTimeout(() => setHighlightId(current => current === highlightId ? null : current), 8000)
    return () => window.clearTimeout(timer)
  }, [highlightId])

  async function onCreate() {
    if (!selfName || creating) return
    setCreating(true)
    setError('')
    try {
      const device = await ensureDevice(selfName)
      if (!device.onServer) throw new Error('Could not register this device. Check your connection and try again.')
      const created = await createContact()
      setHighlightId(created.id)
      setCopied(false)
      setShareUrl(absoluteUrl(created.url))
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create the contact.')
    } finally {
      setCreating(false)
    }
  }

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(shareUrl)
      setCopied(true)
    } catch {
      setCopied(false)
    }
  }

  async function shareLink() {
    if (!navigator.share) {
      await copyLink()
      return
    }
    try {
      await navigator.share({ title: 'Galene Call', text: 'Join me on Galene Call', url: shareUrl })
    } catch {
      /* The person dismissed the share sheet. */
    }
  }

  return (
    <>
      <ContactsHome
        selfName={selfName}
        onEditName={editName}
        onNewContact={() => void onCreate()}
        creating={creating}
        contacts={contacts.map(toListItem)}
        highlightId={highlightId}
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
          setRenameValue(contact.localName ?? '')
        }}
        onRemove={(id) => {
          const contact = contacts.find((item) => item.id === id)
          if (contact) setRemoving(contact)
        }}
      />
      <Dialog
        open={Boolean(shareUrl)}
        title="Contact ready"
        description="Send this link once. They will see your name. You will see theirs after they open it."
        onClose={() => setShareUrl('')}
        testId="share-contact-dialog"
      >
        <div className="share">
          <label htmlFor="new-contact-link">Call link</label>
          <div className="share__row">
            <input id="new-contact-link" readOnly value={shareUrl} onFocus={(event) => event.currentTarget.select()} />
            <button type="button" className="btn btn--ghost share__copy" onClick={() => void copyLink()}>
              {copied ? 'Copied' : 'Copy'}
            </button>
          </div>
        </div>
        <div className="dialog__actions">
          {typeof navigator.share === 'function' ? (
            <button type="button" className="btn btn--ghost" onClick={() => void shareLink()}>Share</button>
          ) : null}
          <button type="button" className="btn btn--primary" onClick={() => setShareUrl('')}>Done</button>
        </div>
      </Dialog>
      <Dialog
        open={Boolean(error)}
        title="Could not create the contact"
        description={error}
        onClose={() => setError('')}
      >
        <button type="button" className="btn btn--primary" onClick={() => setError('')}>Close</button>
      </Dialog>
      <Dialog
        open={Boolean(renaming)}
        title="Rename contact"
        description="Only you see this name. The other person still sees your name."
        onClose={() => setRenaming(null)}
      >
        <form
          onSubmit={(event) => {
            event.preventDefault()
            if (!renaming) return
            void renameContact(renaming.id, renameValue).then(() => setRenaming(null))
          }}
        >
          <div className="field">
            <label htmlFor="rename-contact">Name on this device</label>
            <input
              id="rename-contact"
              value={renameValue}
              maxLength={CONTACT_NAME_MAX}
              placeholder={renaming?.title === 'New contact' ? 'Their name' : renaming?.title}
              onChange={(event) => setRenameValue(event.target.value)}
            />
            <p className="hint">Leave blank to use their name.</p>
          </div>
          <div className="dialog__actions">
            <button type="button" className="btn btn--ghost" onClick={() => setRenaming(null)}>Cancel</button>
            <button type="submit" className="btn btn--primary">Save</button>
          </div>
        </form>
      </Dialog>
      <Dialog
        open={Boolean(removing)}
        title="Remove contact?"
        description={removing ? `${removing.title} will be removed from this device. The call link still works.` : undefined}
        onClose={() => setRemoving(null)}
        testId="remove-contact-dialog"
      >
        <div className="dialog__actions">
          <button type="button" className="btn btn--ghost" onClick={() => setRemoving(null)}>Keep</button>
          <button
            type="button"
            className="btn btn--danger"
            onClick={() => {
              if (removing) removeContact(removing.id)
              setRemoving(null)
            }}
          >
            Remove
          </button>
        </div>
      </Dialog>
    </>
  )
}
