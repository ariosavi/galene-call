/**
 * Client-side display cache for contact names.
 * POST /api/rooms still creates an unnamed room and does not accept a name
 * or presence. Components never read this module; screens receive props.
 * Replace this cache when a contacts API exists.
 */
export type StoredContact = {
  id: string
  code: string
  name: string
  link: string
}

const KEY = 'galene-contacts'

function isContact(value: unknown): value is StoredContact {
  if (!value || typeof value !== 'object') return false
  const item = value as Record<string, unknown>
  return (
    typeof item.id === 'string' &&
    typeof item.code === 'string' &&
    typeof item.name === 'string' &&
    typeof item.link === 'string'
  )
}

export function loadContacts(): StoredContact[] {
  try {
    const raw = localStorage.getItem(KEY)
    if (!raw) return []
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed.filter(isContact)
  } catch {
    return []
  }
}

export function saveContact(contact: StoredContact) {
  const next = [contact, ...loadContacts().filter((item) => item.code !== contact.code)]
  localStorage.setItem(KEY, JSON.stringify(next.slice(0, 50)))
}

export function contactNameForCode(code: string): string | null {
  const match = loadContacts().find((item) => item.code === code)
  return match?.name ?? null
}
