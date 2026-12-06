import {
  applyServerSnapshot,
  contactsListPath,
  loadContactsState,
  normalizeContactName,
  parseCreatedRoom,
  parseServerList,
  serializeContactsState,
} from './model'
import { CONTACTS_STORAGE_KEY, type ServerContact, type StorageLike, type ContactsState } from './types'

type FetchLike = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>

export type ContactsStore = {
  getSnapshot: () => ContactsState
  subscribe: (listener: () => void) => () => void
  syncFromServer: () => Promise<void>
  createContact: (rawName: string) => Promise<{ id: string, code: string, url: string }>
  renameContact: (id: string, rawName: string) => Promise<'saved' | 'local'>
  removeContact: (id: string) => void
  adoptRoom: (input: { id: string, url: string, name: string | null }) => { needsName: boolean }
  dismissNamePrompt: (id: string) => void
}

const KEEP_LOCAL = new Set([401, 403, 404, 405])

/**
 * Match the call API: `credentials: 'include'` sends the HttpOnly `gc_token` cookie.
 * If the registration token was also stored as `gc_token`, send it as a bearer.
 */
export function contactRequestInit(storage: StorageLike, init: RequestInit = {}): RequestInit {
  const headers = new Headers(init.headers)
  if (init.body && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json')
  const token = readDeviceToken(storage)
  if (token && !headers.has('Authorization')) headers.set('Authorization', `Bearer ${token}`)
  return { ...init, credentials: 'include', headers }
}

function readDeviceToken(storage: StorageLike): string | null {
  try {
    const token = storage.getItem('galene-device-token') || storage.getItem('gc_token')
    return token && token.trim() ? token.trim() : null
  } catch {
    return null
  }
}

function browserStorage(): StorageLike {
  try {
    if (typeof localStorage === 'undefined') {
      return { getItem: () => null, setItem: () => {} }
    }
    return localStorage
  } catch {
    return { getItem: () => null, setItem: () => {} }
  }
}

async function readList(fetchFn: FetchLike, storage: StorageLike, path: string): Promise<ServerContact[] | 'missing' | 'unavailable'> {
  const response = await fetchFn(path, contactRequestInit(storage))
  if (KEEP_LOCAL.has(response.status)) return 'missing'
  if (!response.ok) return 'unavailable'
  try {
    const parsed = parseServerList(await response.json())
    if (!parsed) return 'unavailable'
    return parsed
  } catch {
    return 'unavailable'
  }
}

export function createContactsStore(options: {
  storage: StorageLike
  fetchFn?: FetchLike
  now?: () => string
}): ContactsStore {
  const fetchFn = options.fetchFn ?? ((input, init) => fetch(input, init))
  const now = options.now ?? (() => new Date().toISOString())
  let snapshot = loadContactsState(options.storage)
  let serialized = serializeContactsState(snapshot)
  const listeners = new Set<() => void>()
  let syncSeq = 0

  function persist(next: ContactsState) {
    const encoded = serializeContactsState(next)
    if (encoded === serialized) return
    snapshot = next
    serialized = encoded
    try {
      options.storage.setItem(CONTACTS_STORAGE_KEY, encoded)
    } catch {
      // Storage can be full or blocked. The in-memory list still updates.
    }
    listeners.forEach(listener => listener())
  }

  function commit(recipe: (current: ContactsState) => ContactsState) {
    const next = recipe(snapshot)
    if (next === snapshot) return
    persist(next)
  }

  return {
    getSnapshot: () => snapshot,
    subscribe: listener => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    async syncFromServer() {
      const seq = ++syncSeq
      try {
        const result = await readList(fetchFn, options.storage, contactsListPath())
        if (seq !== syncSeq || result === 'missing' || result === 'unavailable') return
        commit(current => applyServerSnapshot(current, result))
      } catch {
        return
      }
    },
    async createContact(rawName) {
      const name = normalizeContactName(rawName)
      let response: Response
      try {
        response = await fetchFn('/api/rooms', contactRequestInit(options.storage, {
          method: 'POST',
          body: JSON.stringify(name ? { name } : {}),
        }))
      } catch {
        throw new Error('Could not create the call. Check your connection and try again.')
      }
      if (!response.ok) {
        throw new Error('Could not create the call. Check your connection and try again.')
      }
      let payload: unknown
      try {
        payload = await response.json()
      } catch {
        throw new Error('Could not create the call.')
      }
      const created = parseCreatedRoom(payload, name)
      commit(current => ({
        version: 1,
        hiddenIds: current.hiddenIds.filter(id => id !== created.id),
        contacts: [
          {
            id: created.id,
            url: created.url,
            role: 'creator',
            lastActivity: now(),
            serverName: created.name,
            pendingName: null,
            peer: null,
            synced: false,
            prompted: true,
          },
          ...current.contacts.filter(contact => contact.id !== created.id),
        ],
      }))
      return { id: created.id, code: created.code, url: created.url }
    },
    async renameContact(id, rawName) {
      const name = normalizeContactName(rawName)
      let saved = false
      try {
        const response = await fetchFn(`/api/rooms/${encodeURIComponent(id)}`, contactRequestInit(options.storage, {
          method: 'PATCH',
          body: JSON.stringify({ name: name ?? '' }),
        }))
        if (response.ok) saved = true
        else if (response.status === 400 || response.status === 422) {
          throw new Error('That name could not be saved.')
        }
      } catch (error) {
        if (error instanceof Error && error.message === 'That name could not be saved.') throw error
      }
      commit(current => ({
        ...current,
        contacts: current.contacts.map(contact => {
          if (contact.id !== id) return contact
          return {
            ...contact,
            serverName: saved ? name : contact.serverName,
            pendingName: saved ? null : (name ?? ''),
          }
        }),
      }))
      return saved ? 'saved' : 'local'
    },
    removeContact(id) {
      commit(current => {
        if (current.hiddenIds.includes(id)) return current
        return { ...current, hiddenIds: [...current.hiddenIds, id] }
      })
    },
    dismissNamePrompt(id) {
      commit(current => ({
        ...current,
        contacts: current.contacts.map(contact => contact.id === id
          ? { ...contact, prompted: true }
          : contact),
      }))
    },
    adoptRoom(input) {
      const name = input.name ? normalizeContactName(input.name) : null
      let needsName = false
      commit(current => {
        const existing = current.contacts.find(contact => contact.id === input.id)
        if (!existing) {
          needsName = !name
          return {
            version: 1,
            hiddenIds: current.hiddenIds.filter(id => id !== input.id),
            contacts: [
              ...current.contacts,
              {
                id: input.id,
                url: input.url,
                role: 'joined',
                lastActivity: now(),
                serverName: name,
                pendingName: null,
                peer: null,
                synced: false,
                prompted: false,
              },
            ],
          }
        }
        const serverName = existing.pendingName ? existing.serverName : (name ?? existing.serverName)
        needsName = !(existing.pendingName || serverName || existing.prompted)
        const hiddenIds = current.hiddenIds.filter(id => id !== input.id)
        const unchanged = existing.serverName === serverName
          && existing.url === (input.url || existing.url)
          && hiddenIds.length === current.hiddenIds.length
        if (unchanged) return current
        return {
          version: 1,
          hiddenIds,
          contacts: current.contacts.map(contact => contact.id === input.id
            ? { ...contact, url: input.url || contact.url, serverName }
            : contact),
        }
      })
      return { needsName }
    },
  }
}

export const contactsStore = createContactsStore({ storage: browserStorage() })
