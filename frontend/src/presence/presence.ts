import { serviceWorkerAuthHeaders } from '../call/auth'

export const HEARTBEAT_MS = 25_000
export const PRESENCE_POLL_MS = 20_000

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

export interface HeartbeatBody {
  room_id: string
  in_call: boolean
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

/** The other party in a 1-to-1 room. Prefers in-call, then online, then the latest last_seen. */
export function selectOtherParty(devices: RoomDevice[], selfId: string): RoomDevice | null {
  const others = devices.filter(device => device.device_id !== selfId)
  if (others.length === 0) return null
  others.sort((a, b) => {
    const rank = RANK[a.status] - RANK[b.status]
    if (rank !== 0) return rank
    return b.last_seen.localeCompare(a.last_seen)
  })
  return others[0]
}

export function peerFromDevices(devices: RoomDevice[] | null, selfId: string): PeerPresence {
  if (!devices) return { status: 'unknown', label: '', name: '' }
  const other = selectOtherParty(devices, selfId)
  if (!other) return { status: 'offline', label: 'Offline', name: '' }
  return { status: other.status, label: presenceLabel(other.status), name: other.name }
}

export async function sendHeartbeat(
  deviceId: string,
  roomId: string,
  inCall: boolean,
  fetchImpl: typeof fetch = fetch,
): Promise<void> {
  const body: HeartbeatBody = { room_id: roomId, in_call: inCall }
  const res = await fetchImpl(`/api/devices/${encodeURIComponent(deviceId)}/heartbeat`, {
    method: 'POST',
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      ...serviceWorkerAuthHeaders(),
    },
    body: JSON.stringify(body),
  })
  if (!res.ok) throw new Error(`heartbeat failed: ${res.status}`)
}

export async function fetchDevices(roomId: string, fetchImpl: typeof fetch = fetch): Promise<RoomDevice[]> {
  const res = await fetchImpl(`/api/rooms/${encodeURIComponent(roomId)}/devices`, {
    method: 'GET',
    credentials: 'include',
    headers: { ...serviceWorkerAuthHeaders() },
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
  inCall: () => boolean
  onDevices: (devices: RoomDevice[]) => void
  fetchImpl?: typeof fetch
  heartbeatMs?: number
  pollMs?: number
  visibility?: VisibilitySource
}): () => void {
  if (!options.deviceId || !options.roomId) return () => {}
  const fetchImpl = options.fetchImpl ?? fetch
  const heartbeatMs = options.heartbeatMs ?? HEARTBEAT_MS
  const pollMs = options.pollMs ?? PRESENCE_POLL_MS
  const visibility = options.visibility ?? document
  let stopped = false

  const beat = () => {
    sendHeartbeat(options.deviceId, options.roomId, options.inCall(), fetchImpl).catch(() => {})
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

  return () => {
    stopped = true
    clearInterval(heartbeatTimer)
    clearInterval(pollTimer)
    visibility.removeEventListener('visibilitychange', onVisible)
  }
}
