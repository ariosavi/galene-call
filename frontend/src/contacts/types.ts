export const CONTACTS_STORAGE_KEY = 'galene-call.contacts.v1'
export const CONTACT_NAME_MAX = 64
/** Poll the contacts list while it is on screen. The window is 15–25s. */
export const CONTACTS_POLL_MS = 20_000

export type PeerStatus = 'online' | 'in_call' | 'offline'
export type ContactRole = 'creator' | 'joined'

export type ContactPeer = {
  userId: string
  name: string
  status: PeerStatus
  lastSeen: string | null
  callId: string | null
}

/** Contact as returned by GET /api/me/rooms. */
export type ServerContact = {
  id: string
  name: string | null
  /** Creator's display name. Independent of `name`, which is only a label. */
  creatorName: string | null
  url: string
  role: ContactRole
  lastActivity: string
  peer: ContactPeer | null
}

export type StoredContact = {
  id: string
  url: string
  role: ContactRole
  lastActivity: string
  /** Name last confirmed by a room response, or chosen on this device before the server had one. */
  serverName: string | null
  /**
   * Rename the server has not echoed yet.
   * Empty string means the name was cleared and must not fall back to serverName.
   */
  pendingName: string | null
  peer: ContactPeer | null
  /** Creator's display name from the server. Joiners use this until peer.name exists. */
  creatorName: string | null
  /**
   * Nickname set on this device only. It wins over peer.name and is never sent
   * as the shared room name, so the other person still sees a real display name.
   */
  localName: string | null
  /** True after the contacts list has included this call. Local-only joins stay false. */
  synced: boolean
  /** True after this device has already asked for a name. */
  prompted: boolean
}

export type ContactsState = {
  version: 1
  contacts: StoredContact[]
  hiddenIds: string[]
}

export type ContactView = {
  id: string
  url: string
  code: string
  role: ContactRole
  title: string
  /** Room label only. Not the contact title. Null when unset. */
  name: string | null
  /** Explicit nickname on this device. Null when the title comes from the other person. */
  localName: string | null
  subtitle: string | null
  /** Null when there is no 1-to-1 peer. The server sets in_call for a ringing caller; the callee stays online or offline until they accept. */
  status: PeerStatus | null
  lastActivity: string
}

export type CreatedRoom = {
  id: string
  code: string
  url: string
  name: string | null
  creatorName: string | null
}

export type StorageLike = {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
  key?(index: number): string | null
  readonly length?: number
}
