import { useEffect } from 'react'
import { startVibration } from './vibration'

/** Repeats a vibrate pattern while `active` is true and stops it on accept, decline, cancel, or timeout. */
export function useVibration(active: boolean): void {
  useEffect(() => {
    if (!active) return
    return startVibration()
  }, [active])
}
