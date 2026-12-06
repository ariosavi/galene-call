// In-call tones are synthesized. No bundled asset, no autoplay file.
// An AudioContext created from a click (Call / Accept / any tap) is allowed
// to play; one created from a push with no gesture stays suspended.

type Tone = 'incoming' | 'ringback'

let ctx: AudioContext | null = null
let generation = 0
let active: Tone | null = null
let vibrateTimer: number | null = null
let vibrating = false

const INCOMING_VIBRATE = [400, 180, 400, 1400]

export function unlockCallAudio(): void {
  const audio = ensureContext()
  if (audio.state === 'suspended') void audio.resume()
  const buffer = audio.createBuffer(1, 1, 22050)
  const src = audio.createBufferSource()
  src.buffer = buffer
  src.connect(audio.destination)
  try {
    src.start()
  } catch {
    /* already started */
  }
}

export async function startIncomingRing(): Promise<'playing' | 'blocked'> {
  return startTone('incoming')
}

export async function startRingback(): Promise<'playing' | 'blocked'> {
  return startTone('ringback')
}

export function stopCallTone(): void {
  generation += 1
  active = null
  if (vibrateTimer !== null) {
    window.clearInterval(vibrateTimer)
    vibrateTimer = null
  }
  if (vibrating && typeof navigator.vibrate === 'function') {
    vibrating = false
    navigator.vibrate(0)
  }
}

async function startTone(tone: Tone): Promise<'playing' | 'blocked'> {
  stopCallTone()
  const token = ++generation
  active = tone
  const audio = ensureContext()
  try {
    await audio.resume()
  } catch {
    /* resume can reject without a gesture */
  }
  if (generation !== token) return 'playing'
  if (tone === 'incoming') armVibrate()
  if (audio.state !== 'running') return 'blocked'
  schedule(tone, token)
  return 'playing'
}

function ensureContext(): AudioContext {
  if (!ctx || ctx.state === 'closed') ctx = new AudioContext()
  return ctx
}

function armVibrate(): void {
  if (typeof navigator.vibrate !== 'function') return
  vibrating = true
  const pulse = () => {
    if (active !== 'incoming') return
    navigator.vibrate(INCOMING_VIBRATE)
  }
  pulse()
  const period = INCOMING_VIBRATE.reduce((sum, n) => sum + n, 0)
  vibrateTimer = window.setInterval(pulse, period)
}

function schedule(tone: Tone, token: number): void {
  if (generation !== token || !ctx) return
  if (tone === 'incoming') {
    burst([440, 480], 0.35)
    window.setTimeout(() => {
      if (generation !== token) return
      burst([440, 480], 0.35)
    }, 500)
    window.setTimeout(() => schedule(tone, token), 2000)
    return
  }
  burst([440, 480], 1.9)
  window.setTimeout(() => schedule(tone, token), 6000)
}

function burst(freqs: number[], seconds: number): void {
  if (!ctx || ctx.state !== 'running') return
  const audio = ctx
  const gain = audio.createGain()
  const now = audio.currentTime
  gain.gain.setValueAtTime(0.0001, now)
  gain.gain.exponentialRampToValueAtTime(0.07, now + 0.02)
  gain.gain.setValueAtTime(0.07, now + Math.max(0.04, seconds - 0.06))
  gain.gain.exponentialRampToValueAtTime(0.0001, now + seconds)
  gain.connect(audio.destination)
  freqs.forEach((freq) => {
    const osc = audio.createOscillator()
    osc.type = 'sine'
    osc.frequency.value = freq
    osc.connect(gain)
    osc.start(now)
    osc.stop(now + seconds + 0.02)
  })
}
