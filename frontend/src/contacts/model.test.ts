import { describe, expect, it } from 'vitest'
import {
  applyServerSnapshot,
  callPathFromRoom,
  codeFromUrl,
  contactPath,
  contactsListPath,
  createMemoryStorage,
  loadContactsState,
  mergeNames,
  normalizeContactName,
  otherPartyName,
  parseCreatedRoom,
  parseServerList,
  readKnownDeviceId,
  shortLink,
  toView,
  visibleContacts,
} from './model'
import { CONTACTS_POLL_MS, CONTACTS_STORAGE_KEY, type ContactsState, type ServerContact, type StoredContact } from './types'

function stored(overrides: Partial<StoredContact> = {}): StoredContact {
  return {
    id: 'abc12345',
    url: '/c/abc12345',
    role: 'creator',
    lastActivity: '2026-01-01T00:00:00.000Z',
    serverName: null,
    pendingName: null,
    peer: null,
    creatorName: null,
    localName: null,
    synced: false,
    prompted: false,
    ...overrides,
  }
}

function remote(overrides: Partial<ServerContact> = {}): ServerContact {
  return {
    id: 'abc12345',
    name: null,
    creatorName: null,
    url: '/c/abc12345',
    role: 'creator',
    lastActivity: '2026-01-02T00:00:00.000Z',
    peer: null,
    ...overrides,
  }
}

describe('normalizeContactName', () => {
  it('trims and rejects blank names', () => {
    expect(normalizeContactName('  Ada  ')).toBe('Ada')
    expect(normalizeContactName('   ')).toBeNull()
    expect(normalizeContactName('')).toBeNull()
  })

  it('keeps at most 64 characters', () => {
    const long = `${'a'.repeat(70)}`
    expect(normalizeContactName(long)).toBe('a'.repeat(64))
    expect(normalizeContactName(`  ${'b'.repeat(64)}  `)).toBe('b'.repeat(64))
  })
})

describe('links', () => {
  it('reads a code from a path or absolute url', () => {
    expect(codeFromUrl('/c/abc12345')).toBe('abc12345')
    expect(codeFromUrl('https://calls.example/c/abc12345?x=1')).toBe('abc12345')
    expect(shortLink('/c/abc12345')).toBe('abc12345')
    expect(shortLink('/c/ab12cd34ef567890')).toBe('ab12cd34ef567890')
    expect(shortLink('/c/abcdefghijklmnopqrstuvwxyz')).toBe('abcdefghijklmnop')
    expect(shortLink('')).toBe('Call')
    expect(contactPath('/c/ab12cd34ef567890')).toBe('/c/ab12cd34ef567890')
    expect(contactPath('/room/ab12cd34ef567890?call=1')).toBe('/room/ab12cd34ef567890')
    expect(contactPath('https://calls.example/c/abc')).toBe('/c/abc')
    expect(callPathFromRoom({ url: '/c/abc' }, undefined, 'abc')).toBe('/c/abc')
    expect(callPathFromRoom({}, undefined, 'abc')).toBe('/room/abc')
    expect(callPathFromRoom({}, 'abc', undefined)).toBe('/c/abc')
  })
})

describe('contacts list path', () => {
  it('uses the signed-in user list', () => {
    expect(contactsListPath()).toBe('/api/me/rooms')
  })

  it('polls on a 15 to 25 second interval', () => {
    expect(CONTACTS_POLL_MS).toBeGreaterThanOrEqual(15_000)
    expect(CONTACTS_POLL_MS).toBeLessThanOrEqual(25_000)
  })
})

describe('contact titles follow the other person', () => {
  it('shows a placeholder to the creator until someone joins', () => {
    const view = toView(stored({
      role: 'creator',
      serverName: 'Ali',
      creatorName: 'Mostafa',
    }), 'Mostafa')
    expect(view.title).toBe('New contact')
    expect(view.subtitle).toBe('Waiting for someone to join · Jan 1')
  })

  it('shows the peer display name to the creator after they join', () => {
    const view = toView(stored({
      role: 'creator',
      serverName: 'Ali',
      creatorName: 'Mostafa',
      peer: peer('Ali', 'online'),
    }), 'Mostafa')
    expect(view.title).toBe('Ali')
    expect(view.status).toBe('online')
  })

  it('shows the creator display name to the recipient, not the room label', () => {
    const view = toView(stored({
      role: 'joined',
      serverName: 'Ali',
      creatorName: 'Mostafa',
    }), 'Ali')
    expect(view.title).toBe('Mostafa')
    expect(view.title).not.toBe('Ali')
  })

  it('prefers the peer display name once both have registered', () => {
    const view = toView(stored({
      role: 'joined',
      serverName: 'Ali',
      creatorName: 'Mostafa',
      peer: peer('Mostafa', 'offline'),
    }), 'Ali')
    expect(view.title).toBe('Mostafa')
    expect(view.subtitle).toBe('abc12345')
    expect(view.status).toBe('offline')
  })

  it('lets an explicit local rename win for that user only', () => {
    const creator = toView(stored({
      role: 'creator',
      localName: 'Mum',
      peer: peer('Sara', 'online'),
    }), 'Mostafa')
    expect(creator.title).toBe('Mum')
    expect(creator.subtitle).toBe('Sara')
    const joiner = toView(stored({
      role: 'joined',
      localName: 'Boss',
      creatorName: 'Mostafa',
      peer: peer('Mostafa', 'online'),
    }), 'Ali')
    expect(joiner.title).toBe('Boss')
    expect(joiner.subtitle).toBe('Mostafa')
  })

  it('does not show someone their own display name', () => {
    const view = toView(stored({
      role: 'joined',
      creatorName: 'Ali',
      peer: peer('Ali', 'online'),
    }), 'Ali')
    expect(view.title).toBe('abc12345')
  })

  it('picks the other person on a call screen', () => {
    expect(otherPartyName({
      callerName: '',
      peerName: 'Ali',
      contactTitle: 'New contact',
      creatorName: 'Mostafa',
      selfName: 'Mostafa',
      code: 'abc12345',
    })).toBe('Ali')
    expect(otherPartyName({
      contactTitle: 'abc12345',
      creatorName: 'Mostafa',
      selfName: 'Ali',
      code: 'abc12345',
    })).toBe('Mostafa')
    expect(otherPartyName({ selfName: 'Mostafa', creatorName: 'Mostafa' })).toBe('New contact')
  })
})

describe('merge', () => {
  it('shows no presence when there is no 1-to-1 peer', () => {
    expect(toView(stored()).status).toBeNull()
    expect(toView(stored({ peer: null, serverName: 'Ada' })).title).toBe('New contact')
  })

  it('clears a room label and still prefers the peer, then the placeholder', () => {
    expect(toView(stored({ serverName: 'Ada', pendingName: '', peer: peer('Bea', 'online') })).title).toBe('Bea')
    expect(toView(stored({ serverName: 'Ada', pendingName: '' })).title).toBe('New contact')
    expect(mergeNames(stored({ serverName: 'Ada', pendingName: '' }), 'Ada')).toEqual({
      serverName: 'Ada',
      pendingName: '',
    })
    expect(mergeNames(stored({ serverName: 'Ada', pendingName: '' }), null)).toEqual({
      serverName: null,
      pendingName: null,
    })
  })

  it('keeps a local name when the server name is unset', () => {
    expect(mergeNames(stored({ serverName: 'Ada' }), null)).toEqual({
      serverName: 'Ada',
      pendingName: null,
    })
  })

  it('lets a pending rename win until the server echoes it', () => {
    expect(mergeNames(stored({ serverName: 'Ada', pendingName: 'Bea' }), 'Ada')).toEqual({
      serverName: 'Ada',
      pendingName: 'Bea',
    })
    expect(mergeNames(stored({ serverName: 'Ada', pendingName: 'Bea' }), 'Bea')).toEqual({
      serverName: 'Bea',
      pendingName: null,
    })
  })

  it('lets the server name win when nothing is pending', () => {
    expect(mergeNames(stored({ serverName: 'Ada' }), 'Bea')).toEqual({
      serverName: 'Bea',
      pendingName: null,
    })
  })

  it('keeps joined links the server does not list, and drops synced ones it stopped listing', () => {
    const state: ContactsState = {
      version: 1,
      hiddenIds: [],
      contacts: [
        stored({ id: 'server-old', synced: true, serverName: 'Old' }),
        stored({ id: 'local-join', url: '/c/local-join', role: 'joined', synced: false, serverName: 'Sam' }),
      ],
    }
    const next = applyServerSnapshot(state, [
      remote({
        id: 'server-new',
        name: 'Ada',
        url: '/c/server-new',
        lastActivity: '2026-05-01T00:00:00.000Z',
        peer: peer('Bea', 'online'),
      }),
    ])
    const ids = next.contacts.map(contact => contact.id)
    expect(ids).toContain('server-new')
    expect(ids).toContain('local-join')
    expect(ids).not.toContain('server-old')
    const added = next.contacts.find(contact => contact.id === 'server-new')
    expect(added?.peer?.status).toBe('online')
    expect(added?.synced).toBe(true)
  })

  it('hides removed contacts and sorts by last activity', () => {
    const state: ContactsState = {
      version: 1,
      hiddenIds: ['hidden'],
      contacts: [
        stored({ id: 'older', serverName: 'Older', lastActivity: '2026-01-01T00:00:00.000Z' }),
        stored({ id: 'newer', url: '/c/newer', serverName: 'Newer', lastActivity: '2026-06-01T00:00:00.000Z' }),
        stored({ id: 'hidden', serverName: 'Hidden' }),
      ],
    }
    const visible = visibleContacts(applyServerSnapshot(state, [
      remote({ id: 'hidden', name: 'Hidden', lastActivity: '2026-07-01T00:00:00.000Z' }),
      remote({ id: 'older', name: null, lastActivity: '2026-01-01T00:00:00.000Z' }),
    ]))
    expect(visible.map(contact => contact.id)).toEqual(['newer', 'older'])
  })
})

describe('parsing', () => {
  it('parses the contacts payload and skips broken rows', () => {
    const list = parseServerList([
      {
        id: 'abc',
        name: '  Ada  ',
        url: '/c/abc',
        role: 'joined',
        last_activity: '2026-03-01T00:00:00.000Z',
        peer: {
          user_id: 'user-1',
          name: 'Bea',
          status: 'online',
          last_seen: '2026-03-01T00:00:00.000Z',
          call_id: 'call-9',
        },
      },
      { id: '', name: 'nope' },
      { name: 'missing id' },
      {
        id: 'def',
        name: null,
        url: '/c/def',
        role: 'creator',
        last_activity: '2026-02-01T00:00:00.000Z',
        peer: { status: 'away' },
      },
    ])
    expect(list).toHaveLength(2)
    expect(list?.[0]).toMatchObject({
      id: 'abc',
      name: 'Ada',
      role: 'joined',
      peer: { userId: 'user-1', name: 'Bea', status: 'online', callId: 'call-9' },
    })
    expect(list?.[1].peer).toBeNull()
  })

  it('rejects a payload that is not a list', () => {
    expect(parseServerList({ rooms: [] })).toBeNull()
    expect(parseServerList(null)).toBeNull()
  })

  it('reads a created call, including a missing name', () => {
    expect(parseCreatedRoom({
      id: 'abc12345',
      code: 'abc12345',
      link: '/c/abc12345',
      name: null,
    }, 'Ada')).toMatchObject({ id: 'abc12345', code: 'abc12345', url: '/c/abc12345', name: null })

    expect(parseCreatedRoom({
      id: 'abc12345',
      code: 'abc12345',
      link: '/room/abc12345',
    }, 'Ada')).toMatchObject({ url: '/room/abc12345', name: 'Ada' })

    expect(parseCreatedRoom({
      id: 'abc12345',
      code: 'abc12345',
      link: '/c/abc12345',
      name: 'From server',
    }, 'Ada').name).toBe('From server')
  })

  it('ignores corrupt local storage', () => {
    const storage = createMemoryStorage({
      [CONTACTS_STORAGE_KEY]: '{not json',
    })
    expect(loadContactsState(storage).contacts).toEqual([])

    const wrongVersion = createMemoryStorage({
      [CONTACTS_STORAGE_KEY]: JSON.stringify({ version: 2, contacts: [], hiddenIds: [] }),
    })
    expect(loadContactsState(wrongVersion).contacts).toEqual([])
  })

  it('reads a stored device id', () => {
    const storage = createMemoryStorage({ 'galene-device-abc12345': 'device-1' })
    expect(readKnownDeviceId(storage)).toBe('device-1')
    storage.setItem('galene-device-id', 'device-global')
    expect(readKnownDeviceId(storage)).toBe('device-global')
  })
})

function peer(name: string, status: 'online' | 'in_call' | 'offline') {
  return { userId: 'user-1', name, status, lastSeen: null, callId: null }
}
