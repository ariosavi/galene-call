export type AlertKind = 'ringtone' | 'ringback'

export interface AudioAlert {
  start(kind: AlertKind): Promise<void>
  stop(): void
  unlock(): Promise<void>
  dispose(): void
  readonly kind: AlertKind | null
}

interface AlertDeps {
  AudioContext?: typeof AudioContext
}

const RING_PERIOD_MS = 2000
const RINGBACK_PERIOD_MS = 6000

/**
 * Schedules tones on the AudioContext clock.
 * Ringtone: two short beeps, then a rest (period 2s).
 * Ringback: North-American dual tone, 2s on / 4s off.
 * Nothing is scheduled until the context is running, so a suspended
 * autoplay state does not burn the pattern in the past.
 */
export function createAudioAlert(deps: AlertDeps = {}): AudioAlert {
  let ctx: AudioContext | null = null
  let kind: AlertKind | null = null
  let timer: ReturnType<typeof setInterval> | null = null
  let generation = 0

  function factory(): AudioContext | null {
    const Ctor = deps.AudioContext ?? globalThis.AudioContext
    if (!Ctor) return null
    try {
      if (!ctx || ctx.state === 'closed') ctx = new Ctor()
      return ctx
    } catch {
      return null
    }
  }

  function clearTimer() {
    if (timer !== null) {
      clearInterval(timer)
      timer = null
    }
  }

  function schedule(audio: AudioContext, next: AlertKind) {
    const start = audio.currentTime
    if (next === 'ringtone') {
      tone(audio, 440, start, 0.18)
      tone(audio, 480, start + 0.26, 0.18)
      return
    }
    tone(audio, 440, start, 2)
    tone(audio, 480, start, 2)
  }

  async function playIfRunning() {
    const token = generation
    const next = kind
    if (!next) return
    const audio = factory()
    if (!audio) return
    if (audio.state === 'suspended') {
      try {
        await audio.resume()
      } catch {
        return
      }
    }
    if (token !== generation || kind !== next) return
    if (audio.state !== 'running') return
    schedule(audio, next)
  }

  function armTimer() {
    clearTimer()
    if (!kind) return
    const period = kind === 'ringback' ? RINGBACK_PERIOD_MS : RING_PERIOD_MS
    timer = setInterval(() => {
      void playIfRunning()
    }, period)
  }

  return {
    get kind() {
      return kind
    },
    async start(next: AlertKind) {
      kind = next
      generation += 1
      armTimer()
      await playIfRunning()
    },
    stop() {
      kind = null
      generation += 1
      clearTimer()
    },
    async unlock() {
      const audio = factory()
      if (!audio) return
      if (audio.state === 'suspended') {
        try {
          await audio.resume()
        } catch {
          return
        }
      }
      if (kind) await playIfRunning()
    },
    dispose() {
      this.stop()
      const audio = ctx
      ctx = null
      if (audio && audio.state !== 'closed') audio.close().catch(() => {})
    },
  }
}

function tone(audio: AudioContext, frequency: number, start: number, duration: number) {
  const osc = audio.createOscillator()
  const gain = audio.createGain()
  osc.type = 'sine'
  osc.frequency.setValueAtTime(frequency, start)
  gain.gain.setValueAtTime(0.0001, start)
  gain.gain.exponentialRampToValueAtTime(0.12, start + 0.02)
  const end = start + duration
  gain.gain.exponentialRampToValueAtTime(0.0001, Math.max(end, start + 0.03))
  osc.connect(gain)
  gain.connect(audio.destination)
  osc.start(start)
  osc.stop(end + 0.02)
}

export const RING_PERIOD = RING_PERIOD_MS
export const RINGBACK_PERIOD = RINGBACK_PERIOD_MS
