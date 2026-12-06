import { useEffect, useState } from 'react'

export const DISPLAY_NAME_KEY = 'displayName'
export const DISPLAY_NAME_MAX = 40
export const DISPLAY_NAME_EVENT = 'galene-display-name'

export function normalizeDisplayName(value: string): string {
  const trimmed = value.trim().replace(/\s+/g, ' ')
  if (!trimmed) return ''
  const chars = Array.from(trimmed)
  if (chars.length <= DISPLAY_NAME_MAX) return trimmed
  return chars.slice(0, DISPLAY_NAME_MAX).join('').trim()
}

function safeStorage(): Storage | null {
  try {
    if (typeof localStorage === 'undefined') return null
    return localStorage
  } catch {
    return null
  }
}

export function readDisplayName(storage: Pick<Storage, 'getItem'> | null = safeStorage()): string {
  if (!storage) return ''
  try {
    return normalizeDisplayName(storage.getItem(DISPLAY_NAME_KEY) ?? '')
  } catch {
    return ''
  }
}

export function writeDisplayName(
  value: string,
  storage: Pick<Storage, 'setItem' | 'removeItem'> | null = safeStorage(),
): string {
  const name = normalizeDisplayName(value)
  if (storage) {
    try {
      if (name) storage.setItem(DISPLAY_NAME_KEY, name)
      else storage.removeItem(DISPLAY_NAME_KEY)
    } catch {
      /* The in-memory name still updates. */
    }
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(DISPLAY_NAME_EVENT, { detail: name }))
  }
  return name
}

/** The saved display name. Updates when this tab, or another, writes it. */
export function useDisplayName(): string {
  const [name, setName] = useState(() => readDisplayName())
  useEffect(() => {
    const sync = () => setName(readDisplayName())
    window.addEventListener(DISPLAY_NAME_EVENT, sync)
    window.addEventListener('storage', sync)
    return () => {
      window.removeEventListener(DISPLAY_NAME_EVENT, sync)
      window.removeEventListener('storage', sync)
    }
  }, [])
  return name
}
