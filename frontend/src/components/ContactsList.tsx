import type { Presence } from './PresenceBadge'
import PresenceBadge, { presenceLabel } from './PresenceBadge'
import Avatar from './Avatar'
import { IconPerson } from './icons'

export type ContactListItem = {
  id: string
  name: string
  presence: Presence
}

type Props = {
  contacts: ContactListItem[]
  onSelect: (id: string) => void
}

export default function ContactsList({ contacts, onSelect }: Props) {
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
            aria-label={`Call ${contact.name}, ${presenceLabel(contact.presence)}`}
          >
            <Avatar name={contact.name} size="sm" />
            <span className="contact-row__meta">
              <span className="contact-row__name">{contact.name}</span>
              <PresenceBadge presence={contact.presence} />
            </span>
            <span className="contact-row__go">Call</span>
          </button>
        </li>
      ))}
    </ul>
  )
}
