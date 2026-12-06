import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import ContactsHome from '../components/ContactsHome'
import { contactNameError, normalizeContactName } from '../components/NewContactForm'
import type { ContactListItem } from '../components/ContactsList'
import { loadContacts, saveContact, type StoredContact } from '../contactStore'
import type { Presence } from '../components/PresenceBadge'

function readSelfName() {
  return localStorage.getItem('displayName') ?? ''
}

function toListItem(contact: StoredContact): ContactListItem {
  return {
    id: contact.id,
    name: contact.name,
    presence: 'offline' satisfies Presence,
  }
}

export default function Home() {
  const navigate = useNavigate()
  const [selfName, setSelfName] = useState(readSelfName)
  const [contactName, setContactName] = useState('')
  const [contacts, setContacts] = useState(() => loadContacts().map(toListItem))
  const [stored, setStored] = useState<StoredContact[]>(() => loadContacts())
  const [fieldError, setFieldError] = useState('')
  const [error, setError] = useState('')
  const [submitting, setSubmitting] = useState(false)

  function persistSelfName(value: string) {
    const trimmed = normalizeContactName(value)
    setSelfName(trimmed)
    if (trimmed) localStorage.setItem('displayName', trimmed)
    else localStorage.removeItem('displayName')
  }

  async function createContact() {
    persistSelfName(selfName)
    const problem = contactNameError(contactName)
    if (problem) {
      setFieldError(problem)
      setError('')
      return
    }
    const trimmed = normalizeContactName(contactName)
    setFieldError('')
    setError('')
    setSubmitting(true)
    try {
      const res = await fetch('/api/rooms', { method: 'POST' })
      if (!res.ok) throw new Error('create failed')
      const data = await res.json()
      const code = String(data.code || '')
      const link = String(data.link || (code ? `/c/${code}` : ''))
      if (!code || !link) throw new Error('bad response')
      const contact: StoredContact = {
        id: String(data.id || code),
        code,
        name: trimmed,
        link,
      }
      saveContact(contact)
      const next = loadContacts()
      setStored(next)
      setContacts(next.map(toListItem))
      setContactName('')
      navigate(contact.link)
    } catch {
      setError("Couldn't create this contact. Check your connection and try again.")
    } finally {
      setSubmitting(false)
    }
  }

  function openContact(id: string) {
    const contact = stored.find((item) => item.id === id)
    if (contact) navigate(contact.link)
  }

  return (
    <ContactsHome
      selfName={selfName}
      onSelfNameChange={setSelfName}
      onSelfNameBlur={() => persistSelfName(selfName)}
      contactName={contactName}
      onContactNameChange={(value) => {
        setContactName(value)
        if (fieldError) setFieldError('')
      }}
      onCreate={createContact}
      submitting={submitting}
      error={error}
      fieldError={fieldError}
      contacts={contacts}
      onSelect={openContact}
    />
  )
}
