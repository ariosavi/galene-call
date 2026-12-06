import { apiAuthHeaders } from './auth'

export interface CallRecord {
  id: string
  room_id: string
  caller_id: string
  callee_id: string | null
  state: string
  created_at: string
  updated_at: string
}

export type CallAction = 'accept' | 'reject' | 'cancel'

export class CallUnavailableError extends Error {
  readonly status: 404 | 409

  constructor(status: 404 | 409) {
    super(status === 409 ? 'Call no longer available' : 'Unknown call')
    this.name = 'CallUnavailableError'
    this.status = status
  }
}

function callHeaders(): HeadersInit {
  return {
    'Content-Type': 'application/json',
    ...apiAuthHeaders(),
  }
}

function textField(data: Record<string, unknown>, keys: string[]): string {
  for (const key of keys) {
    const value = data[key]
    if (typeof value === 'string' && value) return value
  }
  return ''
}

export function parseCallRecord(raw: unknown, fallbackId = ''): CallRecord {
  if (!raw || typeof raw !== 'object') throw new Error('invalid call')
  const data = raw as Record<string, unknown>
  const state = textField(data, ['state', 'status'])
  if (!state) throw new Error('invalid call')
  const callee = data.callee_id
  return {
    id: textField(data, ['id', 'callId']) || fallbackId,
    room_id: textField(data, ['room_id', 'roomId']),
    caller_id: textField(data, ['caller_id', 'callerId']),
    callee_id: typeof callee === 'string' ? callee : null,
    state,
    created_at: typeof data.created_at === 'string' ? data.created_at : '',
    updated_at: typeof data.updated_at === 'string' ? data.updated_at : '',
  }
}

export function parseCreatedCallId(raw: unknown): string {
  if (!raw || typeof raw !== 'object') throw new Error('invalid call')
  const data = raw as Record<string, unknown>
  if (typeof data.id === 'string' && data.id) return data.id
  if (typeof data.callId === 'string' && data.callId) return data.callId
  throw new Error('invalid call')
}

/** Open-tab incoming poll. Accepts the current `{callId,status}` body and the snake_case shape. */
export function parseIncomingPoll(raw: unknown): { callId: string } | null {
  if (!raw || typeof raw !== 'object') return null
  const data = raw as Record<string, unknown>
  const callId = typeof data.call_id === 'string' ? data.call_id : typeof data.callId === 'string' ? data.callId : ''
  if (!callId) return null
  const state = typeof data.state === 'string' ? data.state : typeof data.status === 'string' ? data.status : 'ringing'
  if (state !== 'ringing') return null
  return { callId }
}

async function readCallResponse(res: Response, fallbackId: string): Promise<CallRecord> {
  if (res.status === 409) throw new CallUnavailableError(409)
  if (res.status === 404) throw new CallUnavailableError(404)
  if (!res.ok) throw new Error(`call request failed: ${res.status}`)
  return parseCallRecord(await res.json(), fallbackId)
}

export async function getCall(id: string, fetchImpl: typeof fetch = fetch): Promise<CallRecord> {
  const res = await fetchImpl(`/api/calls/${encodeURIComponent(id)}`, {
    method: 'GET',
    credentials: 'include',
    headers: callHeaders(),
  })
  return readCallResponse(res, id)
}

export async function postCallAction(id: string, action: CallAction, fetchImpl: typeof fetch = fetch): Promise<CallRecord> {
  const res = await fetchImpl(`/api/calls/${encodeURIComponent(id)}/${action}`, {
    method: 'POST',
    credentials: 'include',
    headers: callHeaders(),
    body: '{}',
  })
  return readCallResponse(res, id)
}
