import type { CallRecord } from './callApi'

export function noticeForTerminalState(state: string): string {
  switch (state) {
    case 'missed':
      return 'Missed call'
    case 'rejected':
      return 'Call declined'
    case 'cancelled':
      return 'Call cancelled'
    case 'failed':
      return 'Call failed'
    default:
      return 'Call no longer available'
  }
}

export type CallView =
  | { kind: 'calling'; callId: string }
  | { kind: 'incoming'; callId: string }
  | { kind: 'active'; callId: string }
  | { kind: 'ended'; notice: string }

/** `userId` is the signed-in user. `caller_id` on a call is a user id, not a device id. */
export function viewForCall(call: CallRecord, userId: string): CallView {
  if (call.state === 'ringing') {
    if (call.caller_id && call.caller_id === userId) {
      return { kind: 'calling', callId: call.id }
    }
    return { kind: 'incoming', callId: call.id }
  }
  if (call.state === 'accepted') return { kind: 'active', callId: call.id }
  return { kind: 'ended', notice: noticeForTerminalState(call.state) }
}
