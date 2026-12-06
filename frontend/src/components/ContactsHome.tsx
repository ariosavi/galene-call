import Brand from './Brand'
import ContactsList, { type ContactListItem } from './ContactsList'
import { IconPlus } from './icons'

type Props = {
  selfName: string
  onEditName?: () => void
  onNewContact: () => void
  creating?: boolean
  contacts: ContactListItem[]
  onSelect: (id: string) => void
  onRename?: (id: string) => void
  onRemove?: (id: string) => void
  highlightId?: string | null
}

export default function ContactsHome({
  selfName,
  onEditName,
  onNewContact,
  creating = false,
  contacts,
  onSelect,
  onRename,
  onRemove,
  highlightId,
}: Props) {
  return (
    <div className="home">
      <header className="topbar">
        <Brand asHeading subtitle="Private 1-to-1 calls" />
        {selfName && onEditName ? (
          <button
            type="button"
            className="profile-chip"
            onClick={onEditName}
            aria-label={`Your name, ${selfName}. Edit`}
            title="Edit your name"
          >
            <span className="profile-chip__name">{selfName}</span>
          </button>
        ) : null}
      </header>
      <main className="home__main">
        <section className="home__contacts" aria-labelledby="contacts-heading">
          <div className="section-head">
            <h2 id="contacts-heading">Contacts</h2>
            <div className="section-head__actions">
              <span className="section-head__count">{contacts.length}</span>
              <button
                type="button"
                className="text-btn"
                onClick={onNewContact}
                disabled={creating || !selfName}
              >
                <IconPlus />
                {creating ? 'Creating…' : 'New contact'}
              </button>
            </div>
          </div>
          <ContactsList
            contacts={contacts}
            onSelect={onSelect}
            onRename={onRename}
            onRemove={onRemove}
            highlightId={highlightId}
          />
        </section>
      </main>
    </div>
  )
}
