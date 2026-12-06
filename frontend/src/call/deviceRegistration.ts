import { apiAuthHeaders, DEVICE_ID_KEY, DEVICE_TOKEN_KEY, USER_ID_KEY, readUserId } from './auth'
import { deviceStorageKey } from './localDevice'

export const DEVICE_READY_EVENT = 'galene-device-ready'

export type DeviceRegistration = {
  id: string
  /** True when the server stored this device and its display name. */
  onServer: boolean
}

const inflight = new Map<string, Promise<DeviceRegistration>>()

export function readSavedDeviceId(): string {
  try {
    return localStorage.getItem(DEVICE_ID_KEY) || ''
  } catch {
    return ''
  }
}

/**
 * Register this browser, or update its display name. Pass a room id to record
 * membership. The same device id is reused across rooms so one heartbeat
 * refreshes presence everywhere.
 */
export function ensureDevice(displayName: string, roomId?: string): Promise<DeviceRegistration> {
  const name = displayName.trim()
  if (!name) return Promise.resolve({ id: '', onServer: false })
  const key = `${roomId ?? ''}::${name}`
  const existing = inflight.get(key)
  if (existing) return existing
  const pending = registerDevice(name, roomId).finally(() => {
    if (inflight.get(key) === pending) inflight.delete(key)
  })
  inflight.set(key, pending)
  return pending
}

async function registerDevice(displayName: string, roomId?: string): Promise<DeviceRegistration> {
  const storedId = roomId
    ? (localStorage.getItem(deviceStorageKey(roomId)) || readSavedDeviceId())
    : readSavedDeviceId()
  const subscription = await pushSubscription()
  try {
    const storedUser = readUserId()
    const res = await fetch('/api/devices', {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json', ...apiAuthHeaders() },
      body: JSON.stringify({
        device_id: storedId || undefined,
        deviceId: storedId || undefined,
        user_id: storedUser || undefined,
        room_id: roomId || undefined,
        roomId: roomId || undefined,
        name: displayName,
        // Omit a missing subscription so a name update does not clear push.
        ...(subscription ? { subscription } : {}),
      }),
    })
    const data = (await res.json()) as {
      deviceId?: string
      device_id?: string
      user_id?: string
      userId?: string
      token?: string
    }
    const newId = data.device_id || data.deviceId || ''
    const newUser = data.user_id || data.userId
    if (newUser) localStorage.setItem(USER_ID_KEY, newUser)
    if (data.token) localStorage.setItem(DEVICE_TOKEN_KEY, data.token)
    if (res.ok && newId) {
      localStorage.setItem(DEVICE_ID_KEY, newId)
      if (roomId) localStorage.setItem(deviceStorageKey(roomId), newId)
      window.dispatchEvent(new Event(DEVICE_READY_EVENT))
      return { id: newId, onServer: true }
    }
  } catch (err) {
    console.warn('Device registration failed', err)
  }
  const fallback = storedId || `local-${Date.now()}`
  if (roomId) localStorage.setItem(deviceStorageKey(roomId), fallback)
  return { id: fallback, onServer: false }
}

async function pushSubscription(): Promise<PushSubscription | null> {
  try {
    const reg = await waitForServiceWorker(3000)
    if (!reg || !('PushManager' in window)) return null
    const vapidRes = await fetch('/api/vapid-public', { credentials: 'include' })
    const body = (await vapidRes.json()) as { publicKey?: string }
    if (!body.publicKey) return null
    const existing = await reg.pushManager.getSubscription()
    if (existing) return existing
    try {
      return await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(body.publicKey) as BufferSource,
      })
    } catch (err) {
      console.warn('Push subscribe failed', err)
      return null
    }
  } catch (err) {
    console.warn('Push setup failed', err)
    return null
  }
}

function waitForServiceWorker(ms: number): Promise<ServiceWorkerRegistration | null> {
  if (!('serviceWorker' in navigator)) return Promise.resolve(null)
  return new Promise((resolve) => {
    const timer = window.setTimeout(() => resolve(null), ms)
    navigator.serviceWorker.ready.then(
      (reg) => {
        window.clearTimeout(timer)
        resolve(reg)
      },
      () => {
        window.clearTimeout(timer)
        resolve(null)
      },
    )
  })
}

function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4)
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/')
  const rawData = window.atob(base64)
  const output = new Uint8Array(rawData.length)
  for (let i = 0; i < rawData.length; ++i) output[i] = rawData.charCodeAt(i)
  return output
}
