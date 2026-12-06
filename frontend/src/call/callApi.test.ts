import { describe, expect, it, vi } from 'vitest'
import { DEVICE_TOKEN_KEY, pageAuthHeaders, serviceWorkerAuthHeaders } from './auth'
import { CallUnavailableError, getCall, parseCallRecord, parseCreatedCallId, parseIncomingPoll, postCallAction } from './callApi'
import { noticeForTerminalState, viewForCall } from './callState'

const record = {
  id: 'call1',
  room_id: 'room1',
  caller_id: 'caller',
  callee_id: 'callee',
  state: 'accepted',
  created_at: '2026-12-06T11:00:00Z',
  updated_at: '2026-12-06T11:00:02Z',
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

describe('call API contract', () => {
  it('parses the confirmed call record', () => {
    expect(parseCallRecord(record)).toEqual(record)
  })

  it('reads a legacy status field when state is absent', () => {
    expect(parseCallRecord({ status: 'ringing' }, 'call1')).toMatchObject({
      id: 'call1',
      state: 'ringing',
      callee_id: null,
    })
  })

  it('prefers state and id, and still accepts status and callId', () => {
    expect(parseCallRecord({
      id: 'new',
      callId: 'old',
      state: 'accepted',
      status: 'ringing',
      caller_id: 'user-1',
    })).toMatchObject({ id: 'new', state: 'accepted', caller_id: 'user-1' })
    expect(parseCallRecord({ callId: 'legacy', status: 'missed' })).toMatchObject({
      id: 'legacy',
      state: 'missed',
    })
  })

  it('reads id or callId from the create response', () => {
    expect(parseCreatedCallId({ id: 'a' })).toBe('a')
    expect(parseCreatedCallId({ callId: 'b' })).toBe('b')
  })

  it('parses the open-tab incoming poll in either shape', () => {
    expect(parseIncomingPoll({ callId: 'c', status: 'ringing' })).toEqual({ callId: 'c' })
    expect(parseIncomingPoll({ call_id: 'd', state: 'ringing' })).toEqual({ callId: 'd' })
    expect(parseIncomingPoll({ callId: 'e', status: 'accepted' })).toBeNull()
    expect(parseIncomingPoll({})).toBeNull()
  })

  it('posts accept and returns the record', async () => {
    const fetchImpl = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => json(record))
    const result = await postCallAction('call1', 'accept', fetchImpl)
    expect(result).toEqual(record)
    const [url, init] = fetchImpl.mock.calls[0]
    expect(url).toBe('/api/calls/call1/accept')
    expect(init?.method).toBe('POST')
    expect(init?.credentials).toBe('include')
    expect(init?.body).toBe('{}')
  })

  it('treats 409 as call no longer available and 404 as unknown', async () => {
    const denied = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => new Response('no', { status: 409 }))
    await expect(postCallAction('call1', 'cancel', denied)).rejects.toBeInstanceOf(CallUnavailableError)
    await expect(postCallAction('call1', 'cancel', denied)).rejects.toMatchObject({
      status: 409,
      message: 'Call no longer available',
    })

    const missing = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => new Response('no', { status: 404 }))
    await expect(getCall('missing', missing)).rejects.toMatchObject({
      status: 404,
      message: 'Unknown call',
    })
    expect(String(missing.mock.calls[0][0])).toBe('/api/calls/missing')
  })

  it('lets the page send Bearer and leaves service-worker headers empty', async () => {
    const store = new Map<string, string>()
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => { store.set(key, value) },
      removeItem: (key: string) => { store.delete(key) },
      clear: () => { store.clear() },
    })
    expect(serviceWorkerAuthHeaders()).toEqual({})
    expect(pageAuthHeaders()).toEqual({})
    localStorage.setItem(DEVICE_TOKEN_KEY, 'device-token')
    expect(pageAuthHeaders()).toEqual({ Authorization: 'Bearer device-token' })
    const fetchImpl = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => json(record))
    await postCallAction('call1', 'accept', fetchImpl)
    expect(fetchImpl.mock.calls[0][1]?.headers).toMatchObject({ Authorization: 'Bearer device-token' })
    expect(fetchImpl.mock.calls[0][1]?.credentials).toBe('include')
    vi.unstubAllGlobals()
  })

  it('maps a call record onto the screen the room should show', () => {
    const ringing = { ...record, state: 'ringing', caller_id: 'user-caller', callee_id: null }
    expect(viewForCall(ringing, 'user-caller').kind).toBe('calling')
    expect(viewForCall(ringing, 'user-callee').kind).toBe('incoming')
    expect(viewForCall({ ...record, state: 'accepted' }, 'user-callee').kind).toBe('active')
    expect(viewForCall({ ...record, state: 'cancelled' }, 'user-callee')).toEqual({
      kind: 'ended',
      notice: 'Call cancelled',
    })
    expect(noticeForTerminalState('missed')).toBe('Missed call')
    expect(noticeForTerminalState('whatever')).toBe('Call no longer available')
  })
})
