/**
 * Same-origin service-worker fetches authenticate with the HttpOnly cookie
 * `gc_token`. The browser attaches it when `credentials` is `include`.
 * Do not add Authorization here: the worker cannot read that cookie, and the
 * token must not be copied into the push payload.
 */
export function serviceWorkerAuthHeaders(): Record<string, string> {
  return {}
}

export const DEVICE_TOKEN_KEY = 'galene-device-token'
export const USER_ID_KEY = 'galene-user-id'
export const DEVICE_ID_KEY = 'galene-device-id'

function readStorage(key: string): string {
  try {
    return localStorage.getItem(key) ?? ''
  } catch {
    return ''
  }
}

export function readDeviceToken(): string {
  return readStorage(DEVICE_TOKEN_KEY)
}

export function readUserId(): string {
  return readStorage(USER_ID_KEY)
}

/**
 * The page sends Bearer when registration stored a token. The cookie is also
 * sent via credentials: 'include'. Either one satisfies the API. The service
 * worker never reaches this: localStorage is unavailable there, so it relies
 * on the cookie alone.
 */
export function pageAuthHeaders(): Record<string, string> {
  const token = readDeviceToken()
  if (!token) return {}
  return { Authorization: `Bearer ${token}` }
}

export function apiAuthHeaders(): Record<string, string> {
  return {
    ...serviceWorkerAuthHeaders(),
    ...pageAuthHeaders(),
  }
}
