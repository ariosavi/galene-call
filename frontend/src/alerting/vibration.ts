/** Looped while an incoming call is ringing in the open page. The service worker uses the same pattern once. */
export const RING_VIBRATE_PATTERN = [280, 120, 280, 120, 280, 900]

export function startVibration(pattern: number[] = RING_VIBRATE_PATTERN): () => void {
  const vibrate = typeof navigator !== 'undefined' ? navigator.vibrate?.bind(navigator) : undefined
  if (!vibrate) return () => {}
  const period = pattern.reduce((sum, value) => sum + value, 0)
  const pulse = () => {
    vibrate(pattern)
  }
  pulse()
  const id = window.setInterval(pulse, Math.max(period, 1))
  return () => {
    window.clearInterval(id)
    vibrate(0)
  }
}
