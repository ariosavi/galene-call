import { readUserId } from './auth'

const DEVICE_PREFIX = 'galene-device-'

export function deviceStorageKey(roomKey: string): string {
  return `${DEVICE_PREFIX}${roomKey}`
}

/** True when `callerId` is this browser's user id. Push and call records use user ids, not device ids. */
export function isLocalCaller(callerId: string): boolean {
  if (!callerId) return false
  return readUserId() === callerId
}
