import { describe, expect, it, vi } from 'vitest'
import { RING_VIBRATE_PATTERN } from '../alerting/vibration'
import { CallUnavailableError } from '../call/callApi'
import { performNotificationAction, type NotificationActions } from './notificationAction'
import {
  clientToFocus,
  isPushExpired,
  planPush,
  pushNavigationDecision,
  type ClientMessage,
} from './payload'

const incoming: ClientMessage = {
  type: 'incoming_call',
  call_id: 'call1',
  room_id: 'room1',
  caller: { id: 'ada', name: 'Ada' },
  url: '/room/room1?call=call1',
  created_at: '2026-12-06T11:00:00Z',
  expires_at: '2099-01-01T00:00:00Z',
}

function actions(partial: Partial<NotificationActions> = {}): NotificationActions {
  return {
    accept: vi.fn(async () => ({})),
    reject: vi.fn(async () => ({})),
    broadcast: vi.fn(async () => {}),
    focus: vi.fn(async () => {}),
    ...partial,
  }
}

describe('push payload', () => {
  it('shows an incoming call with vibrate, a stable tag, and accept/reject actions', () => {
    const plan = planPush(incoming, Date.parse('2026-12-06T11:00:30Z'))
    expect(plan.type).toBe('notify')
    if (plan.type !== 'notify') return
    expect(plan.notification).toMatchObject({
      title: 'Incoming call',
      body: 'Ada is calling',
      tag: 'call1',
      requireInteraction: true,
      renotify: true,
      vibrate: RING_VIBRATE_PATTERN,
    })
    expect(plan.notification.actions).toEqual([
      { action: 'accept', title: 'Accept' },
      { action: 'reject', title: 'Reject' },
    ])
    expect(plan.notification.vibrate).toEqual([200, 100, 200, 100, 200])
    expect(plan.message).toEqual(incoming)
  })

  it('replaces the ringing notification when the call is cancelled or missed', () => {
    const cancelled = planPush({ ...incoming, type: 'call_cancelled' }, Date.parse('2026-12-06T11:00:30Z'))
    const missed = planPush({ ...incoming, type: 'call_missed' }, Date.parse('2026-12-06T11:00:30Z'))
    expect(cancelled.type).toBe('notify')
    expect(missed.type).toBe('notify')
    if (cancelled.type !== 'notify' || missed.type !== 'notify') return
    expect(cancelled.notification.tag).toBe('call1')
    expect(cancelled.notification.requireInteraction).toBe(false)
    expect(cancelled.notification.actions).toBeUndefined()
    expect(cancelled.notification.title).toBe('Call cancelled')
    expect(missed.notification.title).toBe('Missed call')
  })

  it('drops expired calls instead of ringing', () => {
    expect(isPushExpired(incoming, Date.parse('2099-01-01T00:00:00Z'))).toBe(true)
    const plan = planPush(incoming, Date.parse('2099-06-01T00:00:00Z'))
    expect(plan).toMatchObject({
      type: 'drop',
      tag: 'call1',
      message: { type: 'call_unavailable', call_id: 'call1' },
    })
  })

  it('ignores a payload that is not a call event', () => {
    expect(planPush({ type: 'chat', call_id: 'x' }).type).toBe('ignore')
    expect(planPush(null).type).toBe('ignore')
  })

  it('opens the room url unless this browser placed the call', () => {
    expect(pushNavigationDecision('/c/room1', incoming, false)).toEqual({ navigateTo: incoming.url })
    expect(pushNavigationDecision(incoming.url, incoming, false)).toEqual({ forward: incoming })
    expect(pushNavigationDecision('/room/room1', incoming, true)).toEqual({})
    const cancelled: ClientMessage = { ...incoming, type: 'call_cancelled' }
    expect(pushNavigationDecision('/room/room1', cancelled, false)).toEqual({ forward: cancelled })
  })

  it('focuses a client already on the room path', () => {
    const clients = [{ url: 'https://app.example/' }, { url: 'https://app.example/room/room1?x=1' }]
    expect(clientToFocus(clients, '/room/room1?call=call1', 'https://app.example')).toBe(1)
    expect(clientToFocus([], '/room/room1?call=call1', 'https://app.example')).toBe(-1)
    expect(clientToFocus([{ url: 'https://app.example/' }], '/room/room1', 'https://app.example')).toBe(0)
  })
})

describe('notification actions', () => {
  it('accepts, tells open clients, and focuses the room', async () => {
    const deps = actions()
    await performNotificationAction('accept', incoming, deps)
    expect(deps.accept).toHaveBeenCalledWith('call1')
    expect(deps.reject).not.toHaveBeenCalled()
    expect(deps.broadcast).toHaveBeenCalledWith(expect.objectContaining({ type: 'call_accepted', call_id: 'call1' }))
    expect(deps.focus).toHaveBeenCalledWith(incoming.url)
  })

  it('rejects without opening the room', async () => {
    const deps = actions()
    await performNotificationAction('reject', incoming, deps)
    expect(deps.reject).toHaveBeenCalledWith('call1')
    expect(deps.focus).not.toHaveBeenCalled()
    expect(deps.broadcast).toHaveBeenCalledWith(expect.objectContaining({ type: 'call_cancelled' }))
  })

  it('stops ringing on 409 and does not open the room', async () => {
    const deps = actions({
      accept: vi.fn(async () => {
        throw new CallUnavailableError(409)
      }),
    })
    await performNotificationAction('accept', incoming, deps)
    expect(deps.broadcast).toHaveBeenCalledWith(expect.objectContaining({ type: 'call_unavailable' }))
    expect(deps.focus).not.toHaveBeenCalled()
  })

  it('drops an expired notification click', async () => {
    const deps = actions()
    const expired = { ...incoming, expires_at: '2020-01-01T00:00:00Z' }
    await performNotificationAction('accept', expired, deps)
    expect(deps.accept).not.toHaveBeenCalled()
    expect(deps.focus).not.toHaveBeenCalled()
    expect(deps.broadcast).toHaveBeenCalledWith(expect.objectContaining({ type: 'call_unavailable' }))
  })

  it('body click opens the incoming screen without accepting', async () => {
    const deps = actions()
    await performNotificationAction('', incoming, deps)
    expect(deps.accept).not.toHaveBeenCalled()
    expect(deps.broadcast).toHaveBeenCalledWith(incoming)
    expect(deps.focus).toHaveBeenCalledWith(incoming.url)
  })
})
