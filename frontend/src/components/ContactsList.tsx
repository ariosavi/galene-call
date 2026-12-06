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
  highlightId?: string | null
}

export default function ContactsList({
  contacts,
  onSelect,
  onRename,
  onRemove,
  highlightId,
}: Props) {
  if (contacts.length === 0) {
    return (
      <div className="empty">
        <span className="empty__mark" aria-hidden="true">
          <IconPerson />
        </span>
        <h3>No contacts yet</h3>
        <p>Tap New contact for a private link. Share it once, then call from here.</p>
      </div>
    )
  }

  return (
    <ul className="contact-list">
      {contacts.map((contact) => (
        <li
          key={contact.id}
          data-contact-id={contact.id}
          className={highlightId === contact.id ? 'contact-list__item is-highlight' : 'contact-list__item'}
        >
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
              {onRemove ? (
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
