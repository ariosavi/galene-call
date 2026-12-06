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
  it('creates a named call and keeps the name when the server omits it', async () => {
    let body = ''
    const fetchFn = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      body = String(init?.body ?? '')
      return jsonResponse({ id: 'abc12345', code: 'abc12345', link: '/c/abc12345' })
    })
    const storage = createMemoryStorage()
    const store = createContactsStore({ storage, fetchFn, now: () => '2026-04-01T00:00:00.000Z' })

    const created = await store.createContact('  Ada  ')

    expect(JSON.parse(body)).toEqual({ name: 'Ada' })
    expect(fetchFn.mock.calls[0][1]).toMatchObject({ credentials: 'include' })
    expect(created).toMatchObject({ id: 'abc12345', code: 'abc12345', url: '/c/abc12345' })
    expect(titles(store)).toEqual(['Ada'])
    expect(storage.getItem(CONTACTS_STORAGE_KEY)).toContain('"serverName":"Ada"')
  })

  it('omits the name when the field is blank', async () => {
    let body = ''
    const fetchFn = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      body = String(init?.body ?? '')
      return jsonResponse({ id: 'abc12345', code: 'abc12345', link: '/c/abc12345' })
    })
    const store = createContactsStore({ storage: createMemoryStorage(), fetchFn })
    await store.createContact('   ')
    expect(JSON.parse(body)).toEqual({})
    expect(titles(store)).toEqual(['abc12345'])
  })

  it('renames on the server, and falls back locally on a network error or 404', async () => {
    const storage = createMemoryStorage()
    const fetchFn = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url === '/api/rooms' && init?.method === 'POST') {
        return jsonResponse({ id: 'abc12345', code: 'abc12345', link: '/c/abc12345', name: 'Ada' })
      }
      if (init?.method === 'PATCH' && url === '/api/rooms/abc12345') {
        return jsonResponse({ name: 'Bea' })
      }
      return jsonResponse({}, 404)
    })
    const store = createContactsStore({ storage, fetchFn, now: () => '2026-04-01T00:00:00.000Z' })
    await store.createContact('Ada')

    expect(await store.renameContact('abc12345', '  Bea ')).toBe('saved')
    expect(titles(store)).toEqual(['Bea'])

    fetchFn.mockImplementation(async () => {
      throw new TypeError('offline')
    })
    expect(await store.renameContact('abc12345', 'Cara')).toBe('local')
    expect(titles(store)).toEqual(['Cara'])

    fetchFn.mockImplementation(async () => jsonResponse({ error: 'missing' }, 404))
    expect(await store.renameContact('abc12345', 'Dee')).toBe('local')
    expect(titles(store)).toEqual(['Dee'])
  })

  it('does not keep a rejected name', async () => {
    const fetchFn = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      if (init?.method === 'PATCH') return jsonResponse({ error: 'bad' }, 400)
      return jsonResponse({ id: 'abc12345', code: 'abc12345', link: '/c/abc12345', name: 'Ada' })
    })
    const store = createContactsStore({ storage: createMemoryStorage(), fetchFn })
    await store.createContact('Ada')
    await expect(store.renameContact('abc12345', 'nope')).rejects.toThrow('That name could not be saved.')
    expect(titles(store)).toEqual(['Ada'])
  })

  it('clears a name with a blank patch and falls back to the link', async () => {
    let body = ''
    const fetchFn = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      if (init?.method === 'PATCH') {
        body = String(init.body ?? '')
        return jsonResponse({ id: 'abc12345', name: null })
      }
      return jsonResponse({ id: 'abc12345', code: 'abc12345', link: '/c/abc12345', name: 'Ada' })
    })
    const store = createContactsStore({ storage: createMemoryStorage(), fetchFn })
    await store.createContact('Ada')
    expect(await store.renameContact('abc12345', '   ')).toBe('saved')
    expect(JSON.parse(body)).toEqual({ name: '' })
    expect(titles(store)).toEqual(['abc12345'])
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
      title: 'Ada',
      subtitle: 'Bea',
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
    expect(store.adoptRoom({ id: 'joined-1', url: '/c/joined-1', name: null }).needsName).toBe(true)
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

  it('leaves the name unset when the prompt is dismissed, so a peer name can show later', async () => {
    const fetchFn = vi.fn(async (input: RequestInfo | URL) => {
      if (String(input) === '/api/me/rooms') {
        return jsonResponse([{
          id: 'joined-1',
          name: null,
          url: '/c/joined-1',
          role: 'joined',
          last_activity: '2026-05-04T00:00:00.000Z',
          peer: { user_id: 'u', name: 'Bea', status: 'online', last_seen: null },
        }])
      }
      return jsonResponse({}, 404)
    })
    const store = createContactsStore({ storage: createMemoryStorage(), fetchFn, now: () => '2026-05-03T00:00:00.000Z' })
    expect(store.adoptRoom({ id: 'joined-1', url: '/c/joined-1', name: null }).needsName).toBe(true)
    store.dismissNamePrompt('joined-1')
    expect(store.adoptRoom({ id: 'joined-1', url: '/c/joined-1', name: null }).needsName).toBe(false)
    expect(titles(store)).toEqual(['joined-1'])

    await store.syncFromServer()
    expect(visibleContacts(store.getSnapshot())[0]).toMatchObject({
      title: 'Bea',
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
    await store.createContact('Ada')
    await store.syncFromServer()
    expect(titles(store)).toEqual(['Ada'])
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
          serverName: 'Ada',
          pendingName: null,
          peer: null,
          synced: false,
        }],
      }),
    })
    const store = createContactsStore({ storage, fetchFn: vi.fn() })
    expect(titles(store)).toEqual(['Ada'])
  })
})
