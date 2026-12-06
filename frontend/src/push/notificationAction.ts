import { CallUnavailableError, postCallAction } from '../call/callApi'
import { isPushExpired, parseClientMessage, type ClientMessage } from './payload'

export interface NotificationActions {
  accept(callId: string): Promise<unknown>
  reject(callId: string): Promise<unknown>
  broadcast(message: ClientMessage): Promise<void>
  focus(url: string): Promise<void>
}

export function actionsFromFetch(fetchImpl: typeof fetch = fetch): Pick<NotificationActions, 'accept' | 'reject'> {
  return {
    accept: id => postCallAction(id, 'accept', fetchImpl),
    reject: id => postCallAction(id, 'reject', fetchImpl),
  }
}

/**
 * Notification click behavior. `action` is '' for a body click, 'accept', or 'reject'.
 * 409 and 404 stop ringing via a call_unavailable message and do not open the room.
 */
export async function performNotificationAction(
  action: string,
  raw: unknown,
  deps: NotificationActions,
): Promise<void> {
  const message = parseClientMessage(raw)
  if (!message || message.type !== 'incoming_call') return
  if (isPushExpired(message)) {
    await deps.broadcast({ ...message, type: 'call_unavailable' })
    return
  }
  if (action === 'reject') {
    try {
      await deps.reject(message.call_id)
      await deps.broadcast({ ...message, type: 'call_cancelled' })
    } catch (error) {
      if (error instanceof CallUnavailableError) {
        await deps.broadcast({ ...message, type: 'call_unavailable' })
        return
      }
      throw error
    }
    return
  }
  if (action === 'accept') {
    try {
      await deps.accept(message.call_id)
      const accepted: ClientMessage = { ...message, type: 'call_accepted' }
      await deps.broadcast(accepted)
      await deps.focus(message.url)
    } catch (error) {
      if (error instanceof CallUnavailableError) {
        await deps.broadcast({ ...message, type: 'call_unavailable' })
        return
      }
      await deps.broadcast(message)
      await deps.focus(message.url)
    }
    return
  }
  await deps.broadcast(message)
  await deps.focus(message.url)
}
