import { RING_VIBRATE_PATTERN } from '../alerting/vibration'

export type ServerPushType = 'incoming_call' | 'call_cancelled' | 'call_missed'
export type ClientEventType = ServerPushType | 'call_unavailable' | 'call_accepted'

export interface CallParty {
  id: string
  name: string
}

export interface ClientMessage {
  type: ClientEventType
  call_id: string
  room_id: string
  caller: CallParty
  url: string
  created_at: string
  expires_at: string
}

export interface OutgoingNotification {
  title: string
  body: string
  tag: string
  requireInteraction: boolean
  renotify: boolean
  vibrate?: number[]
  data: ClientMessage
  actions?: { action: string; title: string }[]
}

export type PushPlan =
  | { type: 'ignore' }
  | { type: 'drop'; tag: string; message: ClientMessage }
  | { type: 'notify'; notification: OutgoingNotification; message: ClientMessage }

const SERVER_TYPES: readonly ServerPushType[] = ['incoming_call', 'call_cancelled', 'call_missed']
const CLIENT_TYPES: readonly ClientEventType[] = [
  'incoming_call',
  'call_cancelled',
  'call_missed',
  'call_unavailable',
  'call_accepted',
]

export function isPushExpired(message: { expires_at: string }, now = Date.now()): boolean {
  const expires = Date.parse(message.expires_at)
  if (Number.isNaN(expires)) return false
  return expires <= now
}

export function parseClientMessage(raw: unknown): ClientMessage | null {
  if (!raw || typeof raw !== 'object') return null
  const data = raw as Record<string, unknown>
  if (typeof data.type !== 'string' || !CLIENT_TYPES.includes(data.type as ClientEventType)) return null
  if (typeof data.call_id !== 'string' || !data.call_id) return null
  if (typeof data.room_id !== 'string' || !data.room_id) return null
  const callerRaw = data.caller
  const caller = callerRaw && typeof callerRaw === 'object' ? (callerRaw as Record<string, unknown>) : null
  const callerId = caller && typeof caller.id === 'string' ? caller.id : ''
  const callerName = caller && typeof caller.name === 'string' ? caller.name : ''
  if (!caller || typeof caller.id !== 'string') return null
  return {
    type: data.type as ClientEventType,
    call_id: data.call_id,
    room_id: data.room_id,
    caller: { id: callerId, name: callerName },
    url: typeof data.url === 'string' ? data.url : `/room/${data.room_id}?call=${data.call_id}`,
    created_at: typeof data.created_at === 'string' ? data.created_at : '',
    expires_at: typeof data.expires_at === 'string' ? data.expires_at : '',
  }
}

export function parsePushPayload(raw: unknown): ClientMessage | null {
  const message = parseClientMessage(raw)
  if (!message) return null
  if (!SERVER_TYPES.includes(message.type as ServerPushType)) return null
  return message
}

export function planPush(raw: unknown, now = Date.now()): PushPlan {
  const message = parsePushPayload(raw)
  if (!message) return { type: 'ignore' }
  if (isPushExpired(message, now)) {
    return {
      type: 'drop',
      tag: message.call_id,
      message: { ...message, type: 'call_unavailable' },
    }
  }
  if (message.type === 'incoming_call') {
    const name = message.caller.name.trim()
    return {
      type: 'notify',
      message,
      notification: {
        title: 'Incoming call',
        body: name ? `${name} is calling` : 'You have an incoming call',
        tag: message.call_id,
        requireInteraction: true,
        renotify: true,
        vibrate: RING_VIBRATE_PATTERN,
        data: message,
        actions: [
          { action: 'accept', title: 'Accept' },
          { action: 'reject', title: 'Decline' },
        ],
      },
    }
  }
  const missed = message.type === 'call_missed'
  return {
    type: 'notify',
    message,
    notification: {
      title: missed ? 'Missed call' : 'Call cancelled',
      body: missed ? 'You missed a call' : 'The call was cancelled',
      tag: message.call_id,
      requireInteraction: false,
      renotify: false,
      data: message,
    },
  }
}

export function sameDestination(currentPath: string, url: string): boolean {
  try {
    const target = new URL(url, 'http://local')
    const next = `${target.pathname}${target.search}`
    return currentPath === next
  } catch {
    return currentPath === url
  }
}

export function pushNavigationDecision(
  currentPath: string,
  message: ClientMessage,
  localCaller: boolean,
): { navigateTo?: string; forward?: ClientMessage } {
  if (message.type === 'incoming_call' && isPushExpired(message)) {
    return { forward: { ...message, type: 'call_unavailable' } }
  }
  if (message.type === 'incoming_call') {
    if (localCaller) return {}
    if (sameDestination(currentPath, message.url)) return { forward: message }
    return { navigateTo: message.url }
  }
  if (message.type === 'call_accepted') {
    if (sameDestination(currentPath, message.url)) return { forward: message }
    return { navigateTo: message.url }
  }
  return { forward: message }
}

/** Index of the client a notification click should focus, or -1 to open a new window. */
export function clientToFocus(clients: { url: string }[], targetUrl: string, origin: string): number {
  let targetPath = targetUrl
  try {
    targetPath = new URL(targetUrl, origin).pathname
  } catch {
    /* keep the raw value */
  }
  const exact = clients.findIndex(client => {
    try {
      return new URL(client.url).pathname === targetPath
    } catch {
      return false
    }
  })
  if (exact >= 0) return exact
  return clients.length > 0 ? 0 : -1
}
