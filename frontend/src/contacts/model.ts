import {
  CONTACT_NAME_MAX,
  CONTACTS_STORAGE_KEY,
  type ContactPeer,
  type ContactView,
  type ContactsState,
  type CreatedRoom,
  type PeerStatus,
  type ServerContact,
  type StorageLike,
  type StoredContact,
} from './types'

export function emptyContactsState(): ContactsState {
  return { version: 1, contacts: [], hiddenIds: [] }
}

export function createMemoryStorage(initial: Record<string, string> = {}): StorageLike {
  const data = new Map(Object.entries(initial))
  return {
    getItem: key => data.get(key) ?? null,
    setItem: (key, value) => {
      data.set(key, value)
    },
    key: index => Array.from(data.keys())[index] ?? null,
    get length() {
      return data.size
    },
  }
}

/** Trim, and keep at most 64 characters. Blank becomes null. */
export function normalizeContactName(input: string): string | null {
  const trimmed = input.trim()
  if (!trimmed) return null
  const limited = trimmed.length <= CONTACT_NAME_MAX ? trimmed : trimmed.slice(0, CONTACT_NAME_MAX).trim()
  return limited || null
}

export function codeFromUrl(url: string): string {
  const trimmed = url.trim()
  if (!trimmed) return ''
  const withoutOrigin = trimmed.replace(/^[a-z][a-z0-9+.-]*:\/\/[^/]+/i, '')
  const path = withoutOrigin.split(/[?#]/)[0]
  const parts = path.split('/').filter(Boolean)
  const last = parts[parts.length - 1]
  if (!last) return ''
  try {
    return decodeURIComponent(last)
  } catch {
    return last
  }
}

/** Short label for a call link. Room codes are 16 hex characters and stay whole. */
export function shortLink(url: string): string {
  const code = codeFromUrl(url)
  if (!code) return 'Call'
  if (code.length <= 16) return code
  return code.slice(0, 16)
}

/** In-app path for a contact. Keeps `/c/...` or `/room/...` as the room data sent it. */
export function contactPath(url: string): string {
  const trimmed = url.trim()
  if (!trimmed) return '/'
  const withoutOrigin = trimmed.replace(/^[a-z][a-z0-9+.-]*:\/\/[^/]+/i, '')
  const path = withoutOrigin.split(/[?#]/)[0]
  if (path.startsWith('/c/') || path.startsWith('/room/')) return path
  const code = codeFromUrl(trimmed)
  return code ? `/c/${code}` : '/'
}

/** GET /api/me/rooms. The HttpOnly gc_token cookie authorizes it. */
export function contactsListPath(): string {
  return '/api/me/rooms'
}

/** Prefer the path on the room payload. Otherwise keep the route that was opened. */
export function callPathFromRoom(
  room: { url?: unknown, link?: unknown } | null | undefined,
  codeParam?: string,
  roomIdParam?: string,
): string {
  const fromRoom = typeof room?.url === 'string' ? room.url : typeof room?.link === 'string' ? room.link : ''
  const canonical = contactPath(fromRoom)
  if (canonical !== '/' && (canonical.startsWith('/c/') || canonical.startsWith('/room/'))) return canonical
  if (codeParam) return `/c/${codeParam}`
  if (roomIdParam) return `/room/${roomIdParam}`
  return '/'
}

export function readKnownDeviceId(storage: StorageLike): string | null {
  const direct = storage.getItem('galene-device-id')
  if (direct) return direct
  if (typeof storage.key !== 'function' || typeof storage.length !== 'number') return null
  for (let index = 0; index < storage.length; index += 1) {
    const key = storage.key(index)
    if (!key || !key.startsWith('galene-device-')) continue
    const value = storage.getItem(key)
    if (value) return value
  }
  return null
}

/** Null when the name was cleared or never set. */
export function resolvedName(contact: { pendingName: string | null, serverName: string | null }): string | null {
  if (contact.pendingName === '') return null
  return contact.pendingName || contact.serverName
}

export const NEW_CONTACT_TITLE = 'New contact'
export const WAITING_SUBTITLE = 'Waiting for someone to join'

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/** Stable short date (UTC) for the waiting subtitle. */
export function formatContactDate(iso: string): string | null {
  const time = Date.parse(iso)
  if (Number.isNaN(time)) return null
  const date = new Date(time)
  return `${MONTHS[date.getUTCMonth()]} ${date.getUTCDate()}`
}

function differentFromSelf(value: string, selfName: string): string {
  const name = value.trim()
  if (!name) return ''
  if (selfName.trim() && name === selfName.trim()) return ''
  return name
}

/**
 * Contact title precedence (simple model):
 * 1. Explicit local rename on this device (`localName`).
 * 2. The other person's display name (`peer.name`).
 * 3. For someone who opened a link, the creator's display name (`creatorName`).
 * 4. For the creator, before anyone joins: "New contact".
 * The shared room label (`serverName`) is never the title.
 */
export function toView(contact: StoredContact, selfName = ''): ContactView {
  const link = shortLink(contact.url)
  const peerName = differentFromSelf(contact.peer?.name ?? '', selfName)
  const creatorName = differentFromSelf(contact.creatorName ?? '', selfName)
  const local = contact.localName?.trim() ?? ''
  const dated = formatContactDate(contact.lastActivity)
  const waiting = dated ? `${WAITING_SUBTITLE} · ${dated}` : WAITING_SUBTITLE

  let title = link || 'Call'
  let subtitle: string | null = null
  if (local) {
    title = local
    if (peerName && peerName !== local) subtitle = peerName
    else if (!peerName && contact.role === 'creator') subtitle = waiting
    else if (link && link !== local) subtitle = link
  } else if (peerName) {
    title = peerName
    subtitle = link && link !== peerName ? link : null
  } else if (contact.role === 'joined' && creatorName) {
    title = creatorName
    subtitle = link && link !== creatorName ? link : null
  } else if (contact.role === 'creator') {
    title = NEW_CONTACT_TITLE
    subtitle = waiting
  }

  return {
    id: contact.id,
    url: contact.url,
    code: codeFromUrl(contact.url) || contact.id,
    role: contact.role,
    title,
    name: resolvedName(contact),
    localName: local || null,
    subtitle,
    status: contact.peer?.status ?? null,
    lastActivity: contact.lastActivity,
  }
}

/** Name shown on a call screen. Skips this user's own name and empty placeholders. */
export function otherPartyName(input: {
  callerName?: string
  peerName?: string
  contactTitle?: string
  creatorName?: string
  selfName?: string
  code?: string
}): string {
  const self = input.selfName?.trim() ?? ''
  const code = input.code?.trim() ?? ''
  const skip = new Set(['', 'Call', NEW_CONTACT_TITLE, self, code])
  for (const candidate of [input.callerName, input.peerName, input.contactTitle, input.creatorName]) {
    const value = (candidate ?? '').trim()
    if (skip.has(value)) continue
    return value
  }
  return NEW_CONTACT_TITLE
}

export function titleFor(state: ContactsState, id: string | undefined, code: string | undefined, selfName = ''): string {
  const match = state.contacts.find(contact => {
    if (id && contact.id === id) return true
    return Boolean(code) && codeFromUrl(contact.url) === code
  })
  if (match) return toView(match, selfName).title
  if (code) return shortLink(`/c/${code}`)
  return 'Call'
}

function activityTime(value: string): number {
  const time = Date.parse(value)
  return Number.isNaN(time) ? 0 : time
}

export function visibleContacts(state: ContactsState, selfName = ''): ContactView[] {
  const hidden = new Set(state.hiddenIds)
  return state.contacts
    .filter(contact => !hidden.has(contact.id))
    .map(contact => toView(contact, selfName))
    .sort((a, b) => activityTime(b.lastActivity) - activityTime(a.lastActivity) || a.title.localeCompare(b.title))
}

export function mergeNames(
  local: StoredContact | undefined,
  serverName: string | null,
): { serverName: string | null, pendingName: string | null } {
  if (local?.pendingName === '') {
    if (!serverName) return { serverName: null, pendingName: null }
    return { serverName: local.serverName, pendingName: '' }
  }
  if (local?.pendingName) {
    if (serverName && serverName === local.pendingName) {
      return { serverName, pendingName: null }
    }
    return {
      serverName: serverName ?? local.serverName,
      pendingName: local.pendingName,
    }
  }
  if (serverName) return { serverName, pendingName: null }
  return { serverName: local?.serverName ?? null, pendingName: null }
}

export function applyServerSnapshot(state: ContactsState, server: ServerContact[]): ContactsState {
  const localById = new Map(state.contacts.map(contact => [contact.id, contact]))
  const next: StoredContact[] = []
  const seen = new Set<string>()

  for (const remote of server) {
    if (seen.has(remote.id)) continue
    seen.add(remote.id)
    const local = localById.get(remote.id)
    const names = mergeNames(local, remote.name)
    next.push({
      id: remote.id,
      url: remote.url || local?.url || `/c/${remote.id}`,
      role: remote.role,
      lastActivity: remote.lastActivity || local?.lastActivity || new Date(0).toISOString(),
      serverName: names.serverName,
      pendingName: names.pendingName,
      peer: remote.peer,
      creatorName: remote.creatorName ?? local?.creatorName ?? null,
      localName: local?.localName ?? null,
      synced: true,
      prompted: local?.prompted === true,
    })
  }

  for (const local of state.contacts) {
    if (seen.has(local.id)) continue
    if (local.synced) continue
    next.push(local)
  }

  return { version: 1, contacts: next, hiddenIds: state.hiddenIds }
}

const PEER_STATUSES: readonly PeerStatus[] = ['online', 'in_call', 'offline']

function isPeerStatus(value: unknown): value is PeerStatus {
  return typeof value === 'string' && PEER_STATUSES.includes(value as PeerStatus)
}

export function parseServerPeer(value: unknown): ContactPeer | null {
  if (!value || typeof value !== 'object') return null
  const peer = value as Record<string, unknown>
  if (!isPeerStatus(peer.status)) return null
  return {
    userId: typeof peer.user_id === 'string' ? peer.user_id : '',
    name: typeof peer.name === 'string' ? peer.name.trim() : '',
    status: peer.status,
    lastSeen: typeof peer.last_seen === 'string' ? peer.last_seen : null,
    callId: typeof peer.call_id === 'string' ? peer.call_id : null,
  }
}

function parseStoredPeer(value: unknown): ContactPeer | null {
  if (!value || typeof value !== 'object') return null
  const peer = value as Record<string, unknown>
  if (!isPeerStatus(peer.status)) return null
  return {
    userId: typeof peer.userId === 'string' ? peer.userId : '',
    name: typeof peer.name === 'string' ? peer.name.trim() : '',
    status: peer.status,
    lastSeen: typeof peer.lastSeen === 'string' ? peer.lastSeen : null,
    callId: typeof peer.callId === 'string' ? peer.callId : null,
  }
}

function parseServerContact(value: unknown): ServerContact | null {
  if (!value || typeof value !== 'object') return null
  const item = value as Record<string, unknown>
  if (typeof item.id !== 'string' || !item.id.trim()) return null
  const id = item.id.trim()
  const url = typeof item.url === 'string' && item.url.trim() ? item.url.trim() : `/c/${id}`
  const role = item.role === 'creator' || item.role === 'joined' ? item.role : 'joined'
  const lastActivity = typeof item.last_activity === 'string' && item.last_activity
    ? item.last_activity
    : new Date(0).toISOString()
  const name = typeof item.name === 'string' ? normalizeContactName(item.name) : null
  const creatorName = typeof item.creator_name === 'string' ? normalizeContactName(item.creator_name) : null
  return {
    id,
    name,
    creatorName,
    url,
    role,
    lastActivity,
    peer: parseServerPeer(item.peer),
  }
}

/** Null when the payload is not a list, so the caller keeps the local copy. */
export function parseServerList(data: unknown): ServerContact[] | null {
  if (!Array.isArray(data)) return null
  const contacts: ServerContact[] = []
  for (const item of data) {
    const parsed = parseServerContact(item)
    if (parsed) contacts.push(parsed)
  }
  return contacts
}

export function parseCreatedRoom(data: unknown, requestedName: string | null): CreatedRoom {
  if (!data || typeof data !== 'object') {
    throw new Error('Could not create the call.')
  }
  const body = data as Record<string, unknown>
  const id = typeof body.id === 'string' && body.id.trim() ? body.id.trim() : ''
  if (!id) throw new Error('Could not create the call.')
  const link = typeof body.link === 'string' ? body.link : typeof body.url === 'string' ? body.url : ''
  const code = typeof body.code === 'string' && body.code.trim() ? body.code.trim() : codeFromUrl(link) || id
  const url = contactPath(link) !== '/' ? contactPath(link) : `/c/${code}`
  const name = Object.prototype.hasOwnProperty.call(body, 'name')
    ? (typeof body.name === 'string' ? normalizeContactName(body.name) : null)
    : requestedName
  const creatorName = typeof body.creator_name === 'string' ? normalizeContactName(body.creator_name) : null
  return {
    id,
    code,
    url,
    name,
    creatorName,
  }
}

function parseStoredContact(value: unknown): StoredContact | null {
  if (!value || typeof value !== 'object') return null
  const item = value as Record<string, unknown>
  if (typeof item.id !== 'string' || !item.id) return null
  const url = typeof item.url === 'string' && item.url ? item.url : `/c/${item.id}`
  const role = item.role === 'creator' || item.role === 'joined' ? item.role : 'joined'
  return {
    id: item.id,
    url,
    role,
    lastActivity: typeof item.lastActivity === 'string' ? item.lastActivity : new Date(0).toISOString(),
    serverName: typeof item.serverName === 'string' ? normalizeContactName(item.serverName) : null,
    pendingName: item.pendingName === ''
      ? ''
      : typeof item.pendingName === 'string' ? normalizeContactName(item.pendingName) : null,
    peer: parseStoredPeer(item.peer),
    creatorName: typeof item.creatorName === 'string' ? normalizeContactName(item.creatorName) : null,
    localName: typeof item.localName === 'string' ? normalizeContactName(item.localName) : null,
    synced: item.synced === true,
    prompted: item.prompted === true,
  }
}

export function parseStored(raw: unknown): ContactsState {
  if (!raw || typeof raw !== 'object') return emptyContactsState()
  const record = raw as Record<string, unknown>
  if (record.version !== 1 || !Array.isArray(record.contacts)) return emptyContactsState()
  const contacts: StoredContact[] = []
  const seen = new Set<string>()
  for (const item of record.contacts) {
    const parsed = parseStoredContact(item)
    if (!parsed || seen.has(parsed.id)) continue
    seen.add(parsed.id)
    contacts.push(parsed)
  }
  const hiddenIds = Array.isArray(record.hiddenIds)
    ? record.hiddenIds.filter((id): id is string => typeof id === 'string' && id.length > 0)
    : []
  return { version: 1, contacts, hiddenIds }
}

export function loadContactsState(storage: StorageLike | null): ContactsState {
  if (!storage) return emptyContactsState()
  let raw: string | null
  try {
    raw = storage.getItem(CONTACTS_STORAGE_KEY)
  } catch {
    return emptyContactsState()
  }
  if (!raw) return emptyContactsState()
  try {
    return parseStored(JSON.parse(raw))
  } catch {
    return emptyContactsState()
  }
}

export function serializeContactsState(state: ContactsState): string {
  return JSON.stringify({ version: 1, contacts: state.contacts, hiddenIds: state.hiddenIds })
}
