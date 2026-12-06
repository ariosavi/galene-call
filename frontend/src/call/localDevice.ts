const DEVICE_PREFIX = 'galene-device-'

export function deviceStorageKey(roomKey: string): string {
  return `${DEVICE_PREFIX}${roomKey}`
}

/** True when this browser registered the device id that placed the call. */
export function isLocalCaller(roomId: string, callerId: string): boolean {
  if (!callerId) return false
  try {
    if (localStorage.getItem(deviceStorageKey(roomId)) === callerId) return true
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i)
      if (!key || !key.startsWith(DEVICE_PREFIX)) continue
      if (localStorage.getItem(key) === callerId) return true
    }
  } catch {
    return false
  }
  return false
}
