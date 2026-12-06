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

const RING_PERIOD_MS = 3400
const RINGBACK_PERIOD_MS = 6000

/**
 * Schedules tones on the AudioContext clock.
 * Ringtone: two soft chimes (C5, then E5), then a rest.
 * Ringback: a quieter 440+480 Hz tone, 1.5s on / 4.5s off.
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
      chime(audio, 523.25, start, 0.42, 0.09)
      chime(audio, 659.25, start + 0.55, 0.62, 0.075)
      return
    }
    voice(audio, 440, start, 1.5, 0.045)
    voice(audio, 480, start, 1.5, 0.035)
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

function chime(audio: AudioContext, frequency: number, start: number, duration: number, peak: number) {
  voice(audio, frequency, start, duration, peak)
  voice(audio, frequency * 2, start, duration, peak * 0.28)
}

function voice(audio: AudioContext, frequency: number, start: number, duration: number, peak: number) {
  const osc = audio.createOscillator()
  const gain = audio.createGain()
  osc.type = 'sine'
  osc.frequency.setValueAtTime(frequency, start)
  gain.gain.setValueAtTime(0.0001, start)
  gain.gain.exponentialRampToValueAtTime(Math.max(peak, 0.0002), start + 0.04)
  const end = start + duration
  gain.gain.exponentialRampToValueAtTime(0.0001, Math.max(end, start + 0.08))
  osc.connect(gain)
  gain.connect(audio.destination)
  osc.start(start)
  osc.stop(end + 0.03)
}

export const RING_PERIOD = RING_PERIOD_MS
export const RINGBACK_PERIOD = RINGBACK_PERIOD_MS
