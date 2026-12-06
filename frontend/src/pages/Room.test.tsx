/** @vitest-environment jsdom */
import { cleanup, fireEvent, render, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { RING_VIBRATE_PATTERN } from '../alerting/vibration'
import { PUSH_EVENT } from '../push/useClientPush'
import Room from './Room'

interface Played {
  frequency: number
  start: number
  stop: number
}

class FakeContext {
  state: AudioContextState = 'suspended'
  currentTime = 3
  destination = {}
  oscillators: Played[] = []
  static instances: FakeContext[] = []

  constructor() {
    FakeContext.instances.push(this)
  }

  resume = vi.fn(async () => {
    this.state = 'running'
  })

  close = vi.fn(async () => {
    this.state = 'closed'
  })

  createOscillator() {
    const played: Played = { frequency: 0, start: 0, stop: 0 }
    this.oscillators.push(played)
    return {
      type: 'sine',
      frequency: { setValueAtTime: (value: number) => { played.frequency = value } },
      connect() {},
      start(when: number) { played.start = when },
      stop(when: number) { played.stop = when },
    }
  }

  createGain() {
    return {
      gain: {
        setValueAtTime() {},
        exponentialRampToValueAtTime() {},
      },
      connect() {},
    }
  }
}

const call = {
  id: 'call1',
  room_id: 'room1',
  caller_id: 'device-caller',
  callee_id: null as string | null,
  state: 'ringing',
  created_at: '2026-12-06T11:00:00Z',
  updated_at: '2026-12-06T11:00:00Z',
}

const devices = [{
  device_id: 'device-caller',
  user_id: 'user-caller',
  name: 'Ada',
  status: 'online',
  last_seen: '2026-12-06T11:00:00Z',
}]

function pathname(input: RequestInfo | URL): string {
  return new URL(String(input), 'http://localhost').pathname
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

function LocationProbe() {
  const location = useLocation()
  return <div data-testid="location">{location.pathname}{location.search}</div>
}

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <LocationProbe />
      <Routes>
        <Route path="/room/:roomId" element={<Room />} />
        <Route path="/c/:code" element={<Room />} />
      </Routes>
    </MemoryRouter>,
  )
}

describe('Room alerting and presence', () => {
  const requests: { url: string; init?: RequestInit }[] = []
  let acceptStatus = 200

  beforeEach(() => {
    localStorage.setItem('displayName', 'Ada')
    requests.length = 0
    acceptStatus = 200
    FakeContext.instances = []
    vi.stubGlobal('AudioContext', FakeContext)
    vi.stubGlobal('alert', vi.fn())
    Object.defineProperty(navigator, 'vibrate', { configurable: true, value: vi.fn(() => true) })
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: { getUserMedia: vi.fn().mockRejectedValue(new Error('no devices in test')) },
    })
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const path = pathname(input)
      requests.push({ url: path, init })
      if (path.endsWith('/heartbeat')) return new Response(null, { status: 204 })
      if (path.endsWith('/devices') && init?.method === 'POST') return json({ deviceId: 'device-callee' })
      if (path.endsWith('/devices')) return json(devices)
      if (path.endsWith('/incoming')) return json({})
      if (path === '/api/rooms/room1') return json({ id: 'room1', code: 'room1', galeneGroup: 'call-room1' })
      if (path === '/api/vapid-public') return json({ publicKey: '' })
      if (path === '/api/calls' && init?.method === 'POST') return json({ callId: 'call2' })
      if (path === '/api/calls/call1/accept') {
        if (acceptStatus === 409) return new Response('gone', { status: 409 })
        return json({ ...call, state: 'accepted', callee_id: 'device-callee' })
      }
      if (path === '/api/calls/call1/reject' || path === '/api/calls/call2/cancel' || path === '/api/calls/call2/reject') {
        return json({ ...call, id: path.split('/')[3], state: path.endsWith('/reject') ? 'rejected' : 'cancelled' })
      }
      if (path === '/api/calls/call1' || path === '/api/calls/call2') {
        return json(path.endsWith('call2') ? { ...call, id: 'call2', caller_id: 'device-callee' } : call)
      }
      return new Response('not found', { status: 404 })
    }))
  })

  afterEach(() => {
    cleanup()
    localStorage.clear()
    vi.unstubAllGlobals()
  })

  it('rings and vibrates for ?call=, shows the other party online, and declines', async () => {
    renderAt('/room/room1?call=call1')
    await waitFor(() => {
      expect(document.querySelector('[data-call-status="incoming"]')).not.toBeNull()
      expect(document.querySelector('[data-testid="location"]')?.textContent).toBe('/c/room1?call=call1')
      expect(document.querySelector('[data-presence="online"]')?.getAttribute('data-peer-name')).toBe('Ada')
    })
    await waitFor(() => {
      const tones = FakeContext.instances.flatMap(ctx => ctx.oscillators)
      expect(tones.map(tone => tone.frequency)).toEqual([523.25, 1046.5, 659.25, 1318.5])
    })
    expect(navigator.vibrate).toHaveBeenCalledWith(RING_VIBRATE_PATTERN)
    expect(FakeContext.instances[0].resume).toHaveBeenCalled()
    expect(requests.some(request => request.url === '/api/devices/device-callee/heartbeat' && request.init?.method === 'POST' && request.init.body == null)).toBe(true)

    fireEvent.click(document.querySelector('[data-action="decline"]') as HTMLButtonElement)
    await waitFor(() => {
      expect(document.querySelector('[data-call-status="idle"]')).not.toBeNull()
    })
    expect(requests.some(request => request.url === '/api/calls/call1/reject' && request.init?.method === 'POST')).toBe(true)
    expect(navigator.vibrate).toHaveBeenCalledWith(0)
  })

  it('stops the in-app ring when a push says the call was cancelled', async () => {
    renderAt('/room/room1?call=call1')
    await waitFor(() => {
      expect(document.querySelector('[data-call-status="incoming"]')).not.toBeNull()
    })
    window.dispatchEvent(new CustomEvent(PUSH_EVENT, {
      detail: {
        type: 'call_cancelled',
        call_id: 'call1',
        room_id: 'room1',
        caller: { id: 'device-caller', name: 'Ada' },
        url: '/room/room1?call=call1',
        created_at: '2026-12-06T11:00:00Z',
        expires_at: '2099-01-01T00:00:00Z',
      },
    }))
    await waitFor(() => {
      expect(document.querySelector('[data-call-status="ended"]')).not.toBeNull()
      expect(document.querySelector('[data-call-notice="Call cancelled"]')).not.toBeNull()
    })
    expect(navigator.vibrate).toHaveBeenCalledWith(0)
  })

  it('stops ringing and says the call is no longer available on 409', async () => {
    acceptStatus = 409
    renderAt('/room/room1?call=call1')
    await waitFor(() => {
      expect(document.querySelector('[data-action="accept"]')).not.toBeNull()
    })
    fireEvent.click(document.querySelector('[data-action="accept"]') as HTMLButtonElement)
    await waitFor(() => {
      expect(document.querySelector('[data-call-notice="Call no longer available"]')).not.toBeNull()
      expect(document.querySelector('[data-call-status="ended"]')).not.toBeNull()
    })
  })

  it('plays ringback for the caller and cancels with the cancel action', async () => {
    renderAt('/c/room1')
    await waitFor(() => {
      expect(document.querySelector('button:not([disabled])')).not.toBeNull()
    })
    const callButton = Array.from(document.querySelectorAll('button')).find(button => button.textContent?.includes('Call'))
    fireEvent.click(callButton as HTMLButtonElement)
    await waitFor(() => {
      expect(document.querySelector('[data-call-status="calling"]')).not.toBeNull()
      const tones = FakeContext.instances.flatMap(ctx => ctx.oscillators)
      expect(tones.length).toBeGreaterThanOrEqual(2)
      expect(tones[0].stop - tones[0].start).toBeCloseTo(1.53)
    })
    fireEvent.click(document.querySelector('[data-action="cancel"]') as HTMLButtonElement)
    await waitFor(() => {
      expect(document.querySelector('[data-call-status="idle"]')).not.toBeNull()
    })
    expect(requests.some(request => request.url === '/api/calls/call2/cancel' && request.init?.method === 'POST')).toBe(true)
  })
})
