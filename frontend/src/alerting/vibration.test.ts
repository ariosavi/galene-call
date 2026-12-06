/** @vitest-environment jsdom */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { RING_VIBRATE_PATTERN, startVibration } from './vibration'

describe('vibration', () => {
  it('uses the notification pattern from the API contract', () => {
    expect(RING_VIBRATE_PATTERN).toEqual([200, 100, 200, 100, 200])
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it('repeats the ring pattern and cancels it on stop', () => {
    vi.useFakeTimers()
    const vibrate = vi.fn(() => true)
    Object.defineProperty(navigator, 'vibrate', { configurable: true, value: vibrate })
    const stop = startVibration()
    expect(vibrate).toHaveBeenCalledWith(RING_VIBRATE_PATTERN)
    const period = RING_VIBRATE_PATTERN.reduce((sum, value) => sum + value, 0)
    vi.advanceTimersByTime(period)
    expect(vibrate).toHaveBeenCalledTimes(2)
    stop()
    expect(vibrate).toHaveBeenLastCalledWith(0)
    vi.advanceTimersByTime(period * 2)
    expect(vibrate).toHaveBeenCalledTimes(3)
  })

  it('does nothing when the browser has no vibrate API', () => {
    Object.defineProperty(navigator, 'vibrate', { configurable: true, value: undefined })
    const stop = startVibration()
    expect(() => stop()).not.toThrow()
  })
})
