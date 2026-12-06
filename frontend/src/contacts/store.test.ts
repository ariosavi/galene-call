import { describe, expect, it, vi } from 'vitest'
import { createMemoryStorage, visibleContacts } from './model'
import { createContactsStore } from './store'
import { CONTACTS_STORAGE_KEY } from './types'

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

function titles(store: ReturnType<typeof createContactsStore>): string[] {
  return visibleContacts(store.getSnapshot()).map(contact => contact.title)
}

describe('contacts store', () => {
  it('creates a contact without a name and does not title it with the creator', async () => {
    let body = ''
    const fetchFn = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      body = String(init?.body ?? '')
      return jsonResponse({
        id: 'abc12345',
        code: 'abc12345',
        link: '/c/abc12345',
        name: null,
        creator_name: 'Mostafa',
      })
    })
    const storage = createMemoryStorage()
    const store = createContactsStore({ storage, fetchFn, now: () => '2026-04-01T00:00:00.000Z' })

    const created = await store.createContact()

    expect(JSON.parse(body)).toEqual({})
    expect(fetchFn.mock.calls[0][1]).toMatchObject({ credentials: 'include' })
    expect(created).toMatchObject({ id: 'abc12345', code: 'abc12345', url: '/c/abc12345' })
    expect(visibleContacts(store.getSnapshot(), 'Mostafa')[0]).toMatchObject({
      title: 'New contact',
      subtitle: 'Waiting for someone to join · Apr 1',
    })
    expect(storage.getItem(CONTACTS_STORAGE_KEY)).toContain('"creatorName":"Mostafa"')
  })

  it('renames only on this device and can clear back to the peer name', async () => {
    const calls: string[] = []
    const fetchFn = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      calls.push(`${init?.method ?? 'GET'} ${String(input)}`)
      if (init?.method === 'POST') {
        return jsonResponse({ id: 'abc12345', code: 'abc12345', link: '/c/abc12345', creator_name: 'Mostafa' })
      }
      if (String(input) === '/api/me/rooms') {
        return jsonResponse([{
          id: 'abc12345',
          name: 'Ali',
          creator_name: 'Mostafa',
          url: '/c/abc12345',
          role: 'creator',
          last_activity: '2026-04-01T00:00:00.000Z',
          peer: { user_id: 'u', name: 'Sara', status: 'online', last_seen: null },
        }])
      }
      return jsonResponse({}, 500)
    })
    const store = createContactsStore({ storage: createMemoryStorage(), fetchFn, now: () => '2026-04-01T00:00:00.000Z' })
    await store.createContact()
    expect(await store.renameContact('abc12345', '  Mum ')).toBe('local')
    expect(titles(store)).toEqual(['Mum'])
    expect(calls).toEqual(['POST /api/rooms'])

    await store.syncFromServer()
    expect(visibleContacts(store.getSnapshot(), 'Mostafa')[0]).toMatchObject({
      title: 'Mum',
      subtitle: 'Sara',
    })

    expect(await store.renameContact('abc12345', '   ')).toBe('local')
    expect(visibleContacts(store.getSnapshot(), 'Mostafa')[0].title).toBe('Sara')
  })

  it('hides a removed contact on this device even when the server still lists it', async () => {
    const fetchFn = vi.fn(async (input: RequestInfo | URL) => {
      if (String(input) === '/api/me/rooms') {
        return jsonResponse([
          {
            id: 'abc12345',
            name: 'Ada',
            url: '/c/abc12345',
            role: 'creator',
            last_activity: '2026-05-01T00:00:00.000Z',
            peer: { user_id: 'u', name: 'Bea', status: 'online', last_seen: '2026-05-01T00:00:00.000Z' },
          },
        ])
      }
      return jsonResponse({}, 404)
    })
    const store = createContactsStore({ storage: createMemoryStorage(), fetchFn })
    await store.syncFromServer()
    expect(visibleContacts(store.getSnapshot())[0]).toMatchObject({
      title: 'Bea',
      subtitle: 'abc12345',
      status: 'online',
    })

    store.removeContact('abc12345')
    expect(titles(store)).toEqual([])

    await store.syncFromServer()
    expect(titles(store)).toEqual([])
  })

  it('merges server presence with a joined link the server does not know yet', async () => {
    const paths: string[] = []
    const fetchFn = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      paths.push(url)
      expect(init?.credentials).toBe('include')
      if (url === '/api/me/rooms') {
        return jsonResponse([
          {
            id: 'server-1',
            name: null,
            url: '/room/server-1',
            role: 'creator',
            last_activity: '2026-05-02T00:00:00.000Z',
            peer: { user_id: 'u', name: 'Bea', status: 'in_call', last_seen: null, call_id: 'call-1' },
          },
        ])
      }
      return jsonResponse({}, 404)
    })
    const store = createContactsStore({ storage: createMemoryStorage(), fetchFn, now: () => '2026-05-03T00:00:00.000Z' })
    store.adoptRoom({ id: 'joined-1', url: '/c/joined-1', name: 'Ali', creatorName: 'Mostafa' })
    expect(titles(store)).toEqual(['Mostafa'])
    await store.renameContact('joined-1', 'Sam')

    paths.length = 0
    await store.syncFromServer()

    expect(paths).toEqual(['/api/me/rooms'])
    expect(visibleContacts(store.getSnapshot()).map(contact => ({
      title: contact.title,
      url: contact.url,
      status: contact.status,
      subtitle: contact.subtitle,
    }))).toEqual([
      { title: 'Sam', url: '/c/joined-1', status: null, subtitle: 'joined-1' },
      { title: 'Bea', url: '/room/server-1', status: 'in_call', subtitle: 'server-1' },
    ])
  })

  it('shows the creator display name to the joiner, then the peer name after sync', async () => {
    const fetchFn = vi.fn(async (input: RequestInfo | URL) => {
      if (String(input) === '/api/me/rooms') {
        return jsonResponse([{
          id: 'joined-1',
          name: 'Ali',
          creator_name: 'Mostafa',
          url: '/c/joined-1',
          role: 'joined',
          last_activity: '2026-05-04T00:00:00.000Z',
          peer: { user_id: 'u', name: 'Mostafa', status: 'online', last_seen: null },
        }])
      }
      return jsonResponse({}, 404)
    })
    const store = createContactsStore({ storage: createMemoryStorage(), fetchFn, now: () => '2026-05-03T00:00:00.000Z' })
    store.adoptRoom({ id: 'joined-1', url: '/c/joined-1', name: 'Ali', creatorName: 'Mostafa' })
    expect(visibleContacts(store.getSnapshot(), 'Ali')[0].title).toBe('Mostafa')

    await store.syncFromServer()
    expect(visibleContacts(store.getSnapshot(), 'Ali')[0]).toMatchObject({
      title: 'Mostafa',
      status: 'online',
      subtitle: 'joined-1',
    })
  })

  it('sends a stored device token as a bearer and still includes cookies', async () => {
    const storage = createMemoryStorage({ gc_token: 'secret-token' })
    let authorization = ''
    let credentials = ''
    const fetchFn = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      authorization = new Headers(init?.headers).get('Authorization') ?? ''
      credentials = init?.credentials ?? ''
      return jsonResponse([])
    })
    const store = createContactsStore({ storage, fetchFn })
    await store.syncFromServer()
    expect(authorization).toBe('Bearer secret-token')
    expect(credentials).toBe('include')
  })

  it('keeps the local list when the contacts endpoint is offline', async () => {
    const fetchFn = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      if (init?.method === 'POST') {
        return jsonResponse({ id: 'abc12345', code: 'abc12345', link: '/c/abc12345', name: 'Ada' })
      }
      throw new TypeError('offline')
    })
    const store = createContactsStore({ storage: createMemoryStorage(), fetchFn })
    await store.createContact()
    await store.syncFromServer()
    expect(titles(store)).toEqual(['New contact'])
  })

  it('loads a previously saved list', () => {
    const storage = createMemoryStorage({
      [CONTACTS_STORAGE_KEY]: JSON.stringify({
        version: 1,
        hiddenIds: [],
        contacts: [{
          id: 'abc12345',
          url: '/c/abc12345',
          role: 'joined',
          lastActivity: '2026-01-01T00:00:00.000Z',
          serverName: 'Ali',
          pendingName: null,
          peer: null,
          creatorName: 'Ada',
          localName: null,
          synced: false,
        }],
      }),
    })
    const store = createContactsStore({ storage, fetchFn: vi.fn() })
    expect(titles(store)).toEqual(['Ada'])
  })
})
