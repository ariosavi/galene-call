import type { Presence } from './PresenceBadge'
import PresenceBadge, { presenceLabel } from './PresenceBadge'
import Avatar from './Avatar'
import { IconPerson } from './icons'

export type ContactListItem = {
  id: string
  name: string
  /** Null when the server has no 1-to-1 peer. The badge is hidden then. */
  presence: Presence | null
  subtitle?: string | null
}

type Props = {
  contacts: ContactListItem[]
  onSelect: (id: string) => void
  onRename?: (id: string) => void
  onRemove?: (id: string) => void
  confirmingId?: string | null
  onConfirmRemove?: (id: string) => void
  onCancelRemove?: () => void
}

export default function ContactsList({
  contacts,
  onSelect,
  onRename,
  onRemove,
  confirmingId,
  onConfirmRemove,
  onCancelRemove,
}: Props) {
  if (contacts.length === 0) {
    return (
      <div className="empty">
        <span className="empty__mark" aria-hidden="true">
          <IconPerson />
        </span>
        <h3>No contacts yet</h3>
        <p>Create a contact to get a private link. Share it once, then call them from here.</p>
      </div>
    )
  }

  return (
    <ul className="contact-list">
      {contacts.map((contact) => (
        <li key={contact.id}>
          <button
            type="button"
            className="contact-row"
            onClick={() => onSelect(contact.id)}
            aria-label={
              contact.presence
                ? `Call ${contact.name}, ${presenceLabel(contact.presence)}`
                : `Call ${contact.name}`
            }
          >
            <Avatar name={contact.name} size="sm" />
            <span className="contact-row__meta">
              <span className="contact-row__name">{contact.name}</span>
              {contact.subtitle ? <span className="contact-row__sub">{contact.subtitle}</span> : null}
              {contact.presence ? <PresenceBadge presence={contact.presence} /> : null}
            </span>
            <span className="contact-row__go">Call</span>
          </button>
          {onRename || onRemove ? (
            <div className="contact-row__links">
              {onRename ? (
                <button type="button" className="text-link" onClick={() => onRename(contact.id)}>
                  Rename
                </button>
              ) : null}
              {confirmingId === contact.id ? (
                <>
                  <span className="contact-row__sub">Remove from this device?</span>
                  <button type="button" className="text-link" onClick={onCancelRemove}>
                    Keep
                  </button>
                  <button type="button" className="text-link" onClick={() => onConfirmRemove?.(contact.id)}>
                    Remove
                  </button>
                </>
              ) : onRemove ? (
                <button type="button" className="text-link" onClick={() => onRemove(contact.id)}>
                  Remove
                </button>
              ) : null}
            </div>
          ) : null}
        </li>
      ))}
    </ul>
  )
}
