import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  HEARTBEAT_MS,
  PRESENCE_POLL_MS,
  fetchDevices,
  parseDevices,
  peerFromDevices,
  selectOtherParty,
  sendHeartbeat,
  startAppHeartbeat,
  startPresence,
  type RoomDevice,
  type VisibilitySource,
} from './presence'

const ada: RoomDevice = {
  device_id: 'ada',
  user_id: 'user-ada',
  name: 'Ada',
  status: 'online',
  last_seen: '2026-12-06T11:00:00Z',
}

const grace: RoomDevice = {
  device_id: 'grace',
  user_id: 'user-grace',
  name: 'Grace',
  status: 'in_call',
  last_seen: '2026-12-06T11:00:30Z',
  call_id: 'call9',
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

describe('presence contract', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('parses devices and keeps call_id only when the server sends one', () => {
    const devices = parseDevices([
      ada,
      grace,
      { device_id: 'bad', status: 'away' },
      null,
    ])
    expect(devices).toEqual([ada, grace])
    expect(devices[1].call_id).toBe('call9')
  })

  it('shows the other party, preferring in-call over online', () => {
    expect(selectOtherParty([ada, grace, { ...ada, device_id: 'self', user_id: 'me' }], 'self', 'me')?.device_id).toBe('grace')
    const ringingCaller = { ...grace, device_id: 'caller', user_id: 'caller-user', status: 'in_call' as const }
    const callee = { ...ada, device_id: 'callee', user_id: 'callee-user', status: 'online' as const }
    expect(selectOtherParty([callee, ringingCaller], 'callee', 'callee-user')?.device_id).toBe('caller')
    expect(peerFromDevices([ada], 'self')).toEqual({ status: 'online', label: 'Online', name: 'Ada' })
    expect(peerFromDevices([{ ...ada, device_id: 'self', status: 'offline' }], 'self')).toEqual({
      status: 'offline',
      label: 'Offline',
      name: '',
    })
    expect(peerFromDevices(null, 'self').status).toBe('unknown')
    expect(peerFromDevices([grace], 'self').label).toBe('In call')
  })

  it('posts an empty heartbeat and lets the server derive in_call', async () => {
    const fetchImpl = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => new Response(null, { status: 204 }))
    await sendHeartbeat('dev 1', fetchImpl)
    expect(String(fetchImpl.mock.calls[0][0])).toBe('/api/devices/dev%201/heartbeat')
    const init = fetchImpl.mock.calls[0][1]
    expect(init?.method).toBe('POST')
    expect(init?.credentials).toBe('include')
    expect(init?.body).toBeUndefined()
  })

  it('loads the room device list', async () => {
    const fetchImpl = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => json([ada]))
    await expect(fetchDevices('room1', fetchImpl)).resolves.toEqual([ada])
    expect(String(fetchImpl.mock.calls[0][0])).toBe('/api/rooms/room1/devices')
  })

  it('heartbeats immediately, on the interval, and when the tab becomes visible', async () => {
    vi.useFakeTimers()
    const calls: { url: string; body?: string }[] = []
    const fetchImpl = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      calls.push({ url: String(input), body: typeof init?.body === 'string' ? init.body : undefined })
      if (String(input).includes('/devices')) return json([ada])
      return new Response(null, { status: 204 })
    })
    const listeners = new Set<() => void>()
    const visibility: VisibilitySource = {
      visibilityState: 'hidden',
      addEventListener(_type, listener) { listeners.add(listener) },
      removeEventListener(_type, listener) { listeners.delete(listener) },
    }
    const seen: RoomDevice[][] = []
    const presence = startPresence({
      deviceId: 'self',
      roomId: 'room1',
      onDevices: devices => seen.push(devices),
      fetchImpl,
      visibility,
    })

    await vi.advanceTimersByTimeAsync(0)
    expect(calls.some(call => call.url.endsWith('/heartbeat'))).toBe(true)
    expect(seen.length).toBeGreaterThan(0)
    expect(calls.find(call => call.url.endsWith('/heartbeat'))?.body).toBeUndefined()

    const heartbeats = () => calls.filter(call => call.url.endsWith('/heartbeat')).length
    const before = heartbeats()
    await vi.advanceTimersByTimeAsync(HEARTBEAT_MS)
    expect(heartbeats()).toBe(before + 1)

    visibility.visibilityState = 'visible'
    listeners.forEach(listener => listener())
    await vi.advanceTimersByTimeAsync(0)
    expect(heartbeats()).toBe(before + 2)
    presence.stop()
    expect(HEARTBEAT_MS).toBe(25_000)
    expect(PRESENCE_POLL_MS).toBe(15_000)
  })

  it('heartbeats from the contacts list only while the tab is visible', async () => {
    vi.useFakeTimers()
    const calls: string[] = []
    const fetchImpl = vi.fn(async (input: RequestInfo | URL) => {
      calls.push(String(input))
      return new Response(null, { status: 204 })
    })
    const listeners = new Set<() => void>()
    const visibility: VisibilitySource = {
      visibilityState: 'hidden',
      addEventListener(_type, listener) { listeners.add(listener) },
      removeEventListener(_type, listener) { listeners.delete(listener) },
    }
    const heartbeat = startAppHeartbeat({
      deviceId: 'self',
      fetchImpl,
      visibility,
    })
    await vi.advanceTimersByTimeAsync(HEARTBEAT_MS)
    expect(calls).toEqual([])

    visibility.visibilityState = 'visible'
    listeners.forEach(listener => listener())
    await vi.advanceTimersByTimeAsync(0)
    expect(calls.some(url => url.endsWith('/heartbeat'))).toBe(true)

    const before = calls.length
    await vi.advanceTimersByTimeAsync(HEARTBEAT_MS)
    expect(calls.length).toBe(before + 1)

    visibility.visibilityState = 'hidden'
    listeners.forEach(listener => listener())
    await vi.advanceTimersByTimeAsync(HEARTBEAT_MS * 2)
    expect(calls.length).toBe(before + 1)
    heartbeat.stop()
  })
})
