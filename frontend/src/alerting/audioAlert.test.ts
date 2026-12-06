import { afterEach, describe, expect, it, vi } from 'vitest'
import { createAudioAlert, RING_PERIOD, RINGBACK_PERIOD } from './audioAlert'

interface Played {
  frequency: number
  start: number
  stop: number
}

class FakeContext {
  state: AudioContextState = 'suspended'
  currentTime = 5
  destination = {}
  oscillators: Played[] = []
  resume = vi.fn(async () => {
    this.state = 'running'
  })
  close = vi.fn(async () => {
    this.state = 'closed'
  })

  createOscillator() {
    const played: Played = { frequency: 0, start: 0, stop: 0 }
    this.oscillators.push(played)
    return {
      type: 'sine',
      frequency: { setValueAtTime: (value: number) => { played.frequency = value } },
      connect() {},
      start(when: number) { played.start = when },
      stop(when: number) { played.stop = when },
    }
  }

  createGain() {
    return {
      gain: {
        setValueAtTime() {},
        exponentialRampToValueAtTime() {},
      },
      connect() {},
    }
  }
}

describe('audio alert', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('resumes a suspended context before scheduling the ringtone', async () => {
    const contexts: FakeContext[] = []
    const Ctor = vi.fn(function Ctor() {
      const created = new FakeContext()
      contexts.push(created)
      return created
    }) as unknown as typeof AudioContext
    const ringing = createAudioAlert({ AudioContext: Ctor })
    await ringing.start('ringtone')
    expect(contexts[0].resume).toHaveBeenCalledOnce()
    expect(contexts[0].state).toBe('running')
    expect(contexts[0].oscillators.map(tone => tone.frequency)).toEqual([523.25, 1046.5, 659.25, 1318.5])
    ringing.dispose()
  })

  it('does not schedule tones when resume is blocked, then plays on unlock', async () => {
    const contexts: FakeContext[] = []
    const Ctor = vi.fn(function Ctor() {
      const created = new FakeContext()
      created.resume = vi.fn(async () => {
        throw new Error('autoplay')
      })
      contexts.push(created)
      return created
    }) as unknown as typeof AudioContext
    const alert = createAudioAlert({ AudioContext: Ctor })
    await alert.start('ringtone')
    expect(contexts[0].oscillators).toHaveLength(0)

    contexts[0].resume = vi.fn(async () => {
      contexts[0].state = 'running'
    })
    await alert.unlock()
    expect(contexts[0].oscillators).toHaveLength(4)
    alert.dispose()
  })

  it('loops the ringback dual tone and stops when cancelled', async () => {
    vi.useFakeTimers()
    const contexts: FakeContext[] = []
    const Ctor = vi.fn(function Ctor() {
      const created = new FakeContext()
      created.state = 'running'
      contexts.push(created)
      return created
    }) as unknown as typeof AudioContext
    const alert = createAudioAlert({ AudioContext: Ctor })
    await alert.start('ringback')
    expect(contexts[0].oscillators.map(tone => tone.frequency)).toEqual([440, 480])
    expect(contexts[0].oscillators[0].stop - contexts[0].oscillators[0].start).toBeCloseTo(1.53)
    await vi.advanceTimersByTimeAsync(RINGBACK_PERIOD)
    expect(contexts[0].oscillators).toHaveLength(4)
    alert.stop()
    await vi.advanceTimersByTimeAsync(RINGBACK_PERIOD * 2)
    expect(contexts[0].oscillators).toHaveLength(4)
    expect(RING_PERIOD).toBe(3400)
    alert.dispose()
  })
})
