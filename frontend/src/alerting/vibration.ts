/** Same pattern the service worker puts on the incoming-call notification. Looped while the page is ringing. */
export const RING_VIBRATE_PATTERN = [200, 100, 200, 100, 200]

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
