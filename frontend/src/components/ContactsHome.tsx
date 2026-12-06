import Brand from './Brand'
import NewContactForm from './NewContactForm'
import ContactsList, { type ContactListItem } from './ContactsList'

type Props = {
  selfName: string
  onSelfNameChange: (value: string) => void
  onSelfNameBlur: () => void
  contactName: string
  onContactNameChange: (value: string) => void
  onCreate: () => void
  submitting?: boolean
  error?: string
  fieldError?: string
  contacts: ContactListItem[]
  onSelect: (id: string) => void
  onRename?: (id: string) => void
  onRemove?: (id: string) => void
  confirmingId?: string | null
  onConfirmRemove?: (id: string) => void
  onCancelRemove?: () => void
}

export default function ContactsHome({
  selfName,
  onSelfNameChange,
  onSelfNameBlur,
  contactName,
  onContactNameChange,
  onCreate,
  submitting = false,
  error,
  fieldError,
  contacts,
  onSelect,
  onRename,
  onRemove,
  confirmingId,
  onConfirmRemove,
  onCancelRemove,
}: Props) {
  return (
    <div className="home">
      <header className="topbar">
        <Brand asHeading subtitle="Private 1-to-1 calls" />
      </header>
      <main className="home__main">
        <div className="field">
          <label htmlFor="self-name">Your name</label>
          <input
            id="self-name"
            name="self-name"
            value={selfName}
            onChange={(event) => onSelfNameChange(event.target.value)}
            onBlur={onSelfNameBlur}
            maxLength={40}
            placeholder="How you appear"
            autoComplete="nickname"
            enterKeyHint="done"
          />
          <p className="hint">Saved on this device and used when you join a call.</p>
        </div>
        <NewContactForm
          name={contactName}
          onNameChange={onContactNameChange}
          onSubmit={onCreate}
          submitting={submitting}
          error={error}
          fieldError={fieldError}
        />
        <section className="home__contacts" aria-labelledby="contacts-heading">
          <div className="section-head">
            <h2 id="contacts-heading">Contacts</h2>
            <span className="section-head__count">{contacts.length}</span>
          </div>
          <ContactsList
            contacts={contacts}
            onSelect={onSelect}
            onRename={onRename}
            onRemove={onRemove}
            confirmingId={confirmingId}
            onConfirmRemove={onConfirmRemove}
            onCancelRemove={onCancelRemove}
          />
        </section>
      </main>
    </div>
  )
}
