import { apiAuthHeaders } from '../call/auth'

export const HEARTBEAT_MS = 25_000
export const PRESENCE_POLL_MS = 15_000

export type PresenceStatus = 'online' | 'in_call' | 'offline'

export interface RoomDevice {
  device_id: string
  user_id: string
  name: string
  status: PresenceStatus
  last_seen: string
  call_id?: string
}

export interface PeerPresence {
  status: PresenceStatus | 'unknown'
  label: string
  name: string
}

const STATUSES: readonly PresenceStatus[] = ['online', 'in_call', 'offline']

export function presenceLabel(status: PresenceStatus): string {
  switch (status) {
    case 'online':
      return 'Online'
    case 'in_call':
      return 'In call'
    case 'offline':
      return 'Offline'
  }
}

export function parseDevices(raw: unknown): RoomDevice[] {
  if (!Array.isArray(raw)) return []
  const devices: RoomDevice[] = []
  for (const item of raw) {
    const device = parseDevice(item)
    if (device) devices.push(device)
  }
  return devices
}

function parseDevice(raw: unknown): RoomDevice | null {
  if (!raw || typeof raw !== 'object') return null
  const data = raw as Record<string, unknown>
  if (typeof data.device_id !== 'string' || typeof data.user_id !== 'string') return null
  if (typeof data.name !== 'string' || typeof data.last_seen !== 'string') return null
  if (typeof data.status !== 'string' || !STATUSES.includes(data.status as PresenceStatus)) return null
  const device: RoomDevice = {
    device_id: data.device_id,
    user_id: data.user_id,
    name: data.name,
    status: data.status as PresenceStatus,
    last_seen: data.last_seen,
  }
  if (typeof data.call_id === 'string' && data.call_id) device.call_id = data.call_id
  return device
}

const RANK: Record<PresenceStatus, number> = { in_call: 0, online: 1, offline: 2 }

/**
 * The other party in a 1-to-1 room. Prefers in-call, then online, then the latest last_seen.
 * Devices for this user are skipped: the server marks the caller of a ringing call `in_call`
 * and leaves the callee on heartbeat status until they accept.
 */
export function selectOtherParty(devices: RoomDevice[], selfDeviceId: string, selfUserId = ''): RoomDevice | null {
  const others = devices.filter(device => {
    if (device.device_id === selfDeviceId) return false
    if (selfUserId && device.user_id === selfUserId) return false
    return true
  })
  if (others.length === 0) return null
  others.sort((a, b) => {
    const rank = RANK[a.status] - RANK[b.status]
    if (rank !== 0) return rank
    return b.last_seen.localeCompare(a.last_seen)
  })
  return others[0]
}

export function peerFromDevices(devices: RoomDevice[] | null, selfDeviceId: string, selfUserId = ''): PeerPresence {
  if (!devices) return { status: 'unknown', label: '', name: '' }
  const other = selectOtherParty(devices, selfDeviceId, selfUserId)
  if (!other) return { status: 'offline', label: 'Offline', name: '' }
  return { status: other.status, label: presenceLabel(other.status), name: other.name }
}

/** Empty POST. The server updates last_seen and derives in_call from the room's calls. */
export async function sendHeartbeat(deviceId: string, fetchImpl: typeof fetch = fetch): Promise<void> {
  const res = await fetchImpl(`/api/devices/${encodeURIComponent(deviceId)}/heartbeat`, {
    method: 'POST',
    credentials: 'include',
    headers: { ...apiAuthHeaders() },
  })
  if (!res.ok) throw new Error(`heartbeat failed: ${res.status}`)
}

export async function fetchDevices(roomId: string, fetchImpl: typeof fetch = fetch): Promise<RoomDevice[]> {
  const res = await fetchImpl(`/api/rooms/${encodeURIComponent(roomId)}/devices`, {
    method: 'GET',
    credentials: 'include',
    headers: { ...apiAuthHeaders() },
  })
  if (!res.ok) throw new Error(`devices failed: ${res.status}`)
  return parseDevices(await res.json())
}

export interface VisibilitySource {
  visibilityState: DocumentVisibilityState
  addEventListener(type: 'visibilitychange', listener: () => void): void
  removeEventListener(type: 'visibilitychange', listener: () => void): void
}

export function startPresence(options: {
  deviceId: string
  roomId: string
  onDevices: (devices: RoomDevice[]) => void
  fetchImpl?: typeof fetch
  heartbeatMs?: number
  pollMs?: number
  visibility?: VisibilitySource
}): { stop: () => void; refresh: () => void } {
  if (!options.deviceId || !options.roomId) return { stop: () => {}, refresh: () => {} }
  const fetchImpl = options.fetchImpl ?? fetch
  const heartbeatMs = options.heartbeatMs ?? HEARTBEAT_MS
  const pollMs = options.pollMs ?? PRESENCE_POLL_MS
  const visibility = options.visibility ?? document
  let stopped = false

  const beat = () => {
    sendHeartbeat(options.deviceId, fetchImpl).catch(() => {})
  }
  const poll = () => {
    fetchDevices(options.roomId, fetchImpl)
      .then(devices => {
        if (!stopped) options.onDevices(devices)
      })
      .catch(() => {})
  }

  beat()
  poll()
  const heartbeatTimer = setInterval(beat, heartbeatMs)
  const pollTimer = setInterval(poll, pollMs)
  const onVisible = () => {
    if (visibility.visibilityState === 'visible') beat()
  }
  visibility.addEventListener('visibilitychange', onVisible)

  return {
    refresh: poll,
    stop: () => {
      stopped = true
      clearInterval(heartbeatTimer)
      clearInterval(pollTimer)
      visibility.removeEventListener('visibilitychange', onVisible)
    },
  }
}

/**
 * Heartbeat while the app is open and the tab is visible. The room page
 * still runs its own presence loop; this covers the contacts list, so the
 * other person can see online / offline without the call screen staying open.
 * Hidden tabs pause, and last_seen ages out into offline.
 */
export function startAppHeartbeat(options: {
  deviceId: string
  fetchImpl?: typeof fetch
  heartbeatMs?: number
  visibility?: VisibilitySource
}): { stop: () => void } {
  if (!options.deviceId) return { stop() {} }
  const fetchImpl = options.fetchImpl ?? fetch
  const heartbeatMs = options.heartbeatMs ?? HEARTBEAT_MS
  const visibility = options.visibility ?? document
  let stopped = false
  let timer: ReturnType<typeof setInterval> | null = null

  const beat = () => {
    if (stopped || visibility.visibilityState === 'hidden') return
    sendHeartbeat(options.deviceId, fetchImpl).catch(() => {})
  }
  const arm = () => {
    if (timer !== null) {
      clearInterval(timer)
      timer = null
    }
    if (stopped || visibility.visibilityState === 'hidden') return
    beat()
    timer = setInterval(beat, heartbeatMs)
  }
  const onVisible = () => arm()
  visibility.addEventListener('visibilitychange', onVisible)
  arm()
  return {
    stop() {
      stopped = true
      if (timer !== null) clearInterval(timer)
      visibility.removeEventListener('visibilitychange', onVisible)
    },
  }
}
