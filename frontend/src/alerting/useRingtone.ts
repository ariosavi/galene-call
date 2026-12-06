import { useEffect, useRef } from 'react'
import { createAudioAlert, type AlertKind, type AudioAlert } from './audioAlert'

/**
 * Plays a ringtone or ringback for the given kind, or silence when kind is null.
 * A pointer or key gesture resumes the AudioContext if autoplay left it suspended.
 */
export function useRingtone(kind: AlertKind | null): void {
  const alertRef = useRef<AudioAlert | null>(null)
  if (!alertRef.current) alertRef.current = createAudioAlert()

  useEffect(() => {
    const alert = alertRef.current
    if (!alert) return
    if (kind) void alert.start(kind)
    else alert.stop()
    return () => alert.stop()
  }, [kind])

  useEffect(() => {
    const alert = alertRef.current
    if (!alert) return
    const unlock = () => {
      void alert.unlock()
    }
    window.addEventListener('pointerdown', unlock, true)
    window.addEventListener('keydown', unlock, true)
    return () => {
      window.removeEventListener('pointerdown', unlock, true)
      window.removeEventListener('keydown', unlock, true)
      alert.dispose()
    }
  }, [])
}
