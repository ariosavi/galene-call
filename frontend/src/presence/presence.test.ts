import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  HEARTBEAT_MS,
  fetchDevices,
  parseDevices,
  peerFromDevices,
  selectOtherParty,
  sendHeartbeat,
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
    expect(selectOtherParty([ada, grace, { ...ada, device_id: 'self' }], 'self')?.device_id).toBe('grace')
    expect(peerFromDevices([ada], 'self')).toEqual({ status: 'online', label: 'Online', name: 'Ada' })
    expect(peerFromDevices([{ ...ada, device_id: 'self', status: 'offline' }], 'self')).toEqual({
      status: 'offline',
      label: 'Offline',
      name: '',
    })
    expect(peerFromDevices(null, 'self').status).toBe('unknown')
    expect(peerFromDevices([grace], 'self').label).toBe('In call')
  })

  it('posts a heartbeat with room_id and in_call', async () => {
    const fetchImpl = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => new Response(null, { status: 204 }))
    await sendHeartbeat('dev 1', 'room 1', true, fetchImpl)
    expect(String(fetchImpl.mock.calls[0][0])).toBe('/api/devices/dev%201/heartbeat')
    const init = fetchImpl.mock.calls[0][1]
    expect(init?.method).toBe('POST')
    expect(init?.credentials).toBe('include')
    expect(JSON.parse(String(init?.body))).toEqual({ room_id: 'room 1', in_call: true })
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
    let inCall = false
    const stop = startPresence({
      deviceId: 'self',
      roomId: 'room1',
      inCall: () => inCall,
      onDevices: devices => seen.push(devices),
      fetchImpl,
      visibility,
    })

    await vi.advanceTimersByTimeAsync(0)
    expect(calls.some(call => call.url.endsWith('/heartbeat'))).toBe(true)
    expect(seen.length).toBeGreaterThan(0)
    expect(JSON.parse(calls.find(call => call.url.endsWith('/heartbeat'))?.body ?? '{}')).toEqual({
      room_id: 'room1',
      in_call: false,
    })

    const heartbeats = () => calls.filter(call => call.url.endsWith('/heartbeat')).length
    const before = heartbeats()
    await vi.advanceTimersByTimeAsync(HEARTBEAT_MS)
    expect(heartbeats()).toBe(before + 1)

    inCall = true
    visibility.visibilityState = 'visible'
    listeners.forEach(listener => listener())
    await vi.advanceTimersByTimeAsync(0)
    expect(heartbeats()).toBe(before + 2)
    const heartbeatsSoFar = calls.filter(call => call.url.endsWith('/heartbeat'))
    const latest = heartbeatsSoFar[heartbeatsSoFar.length - 1]
    expect(JSON.parse(latest?.body ?? '{}').in_call).toBe(true)
    stop()
    expect(HEARTBEAT_MS).toBe(25_000)
  })
})
