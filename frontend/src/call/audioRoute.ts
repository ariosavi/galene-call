export type OutputKind = 'headset' | 'speaker' | 'other'

export interface ListedDevice {
  kind: string
  deviceId: string
  label: string
}

export interface OutputChoice {
  route: 'headset' | 'speaker' | 'default'
  deviceId: string | null
}

const HEADSET = /headphone|headset|airpod|earbud|earphone|bluetooth|hands-free|handset|wired|a2dp|\bsco\b|usb audio/i
const SPEAKER = /speaker|loudspeaker|speakerphone/i

export function classifyOutputLabel(label: string): OutputKind {
  const value = label.trim()
  if (!value) return 'other'
  const headset = HEADSET.test(value)
  const speaker = SPEAKER.test(value)
  if (headset && !speaker) return 'headset'
  if (speaker) return 'speaker'
  if (headset) return 'headset'
  return 'other'
}

/**
 * Prefer a connected headset. Otherwise pick a labeled loudspeaker.
 * An unlabeled "default" is not treated as a speaker: on Android Chrome that
 * sink is the earpiece while the microphone is open.
 */
export function chooseAudioOutput(devices: ListedDevice[]): OutputChoice {
  const outputs = devices.filter(device => device.kind === 'audiooutput')
  const headset = outputs.find(device => classifyOutputLabel(device.label) === 'headset')
  if (headset) return { route: 'headset', deviceId: headset.deviceId }
  const speaker = outputs.find(device => classifyOutputLabel(device.label) === 'speaker')
  if (speaker) return { route: 'speaker', deviceId: speaker.deviceId }
  return { route: 'default', deviceId: null }
}

export function isIOSUserAgent(ua: string): boolean {
  return /iPhone|iPad|iPod/i.test(ua)
}

export function isMobileUserAgent(ua: string): boolean {
  return /Android|iPhone|iPad|iPod|Mobile/i.test(ua)
}

/**
 * Android Chrome plays a WebRTC media element through the earpiece when the
 * only sink is "default". A media AudioContext uses the loudspeaker instead.
 * Skip that when a headset is connected, when setSinkId already selected the
 * speaker, and on iOS (the page cannot override the receiver route).
 */
export function shouldUseLoudspeakerGraph(
  choice: OutputChoice,
  env: { ios: boolean, mobile: boolean, sinkApplied: boolean },
): boolean {
  if (!env.mobile || env.ios) return false
  if (choice.route === 'headset') return false
  if (choice.route === 'speaker' && env.sinkApplied) return false
  return true
}

export function applyOutputAttributes(audio: HTMLMediaElement): void {
  audio.autoplay = true
  audio.setAttribute('playsinline', 'true')
  audio.setAttribute('webkit-playsinline', 'true')
}

export async function setOutputDevice(audio: HTMLMediaElement, deviceId: string | null): Promise<boolean> {
  if (!deviceId) return false
  const sink = audio as HTMLMediaElement & { setSinkId?: (id: string) => Promise<void> }
  if (typeof sink.setSinkId !== 'function') return false
  try {
    await sink.setSinkId(deviceId)
    return true
  } catch {
    return false
  }
}

export interface LoudspeakerGraph {
  resume: () => Promise<void>
  stop: () => void
}

/** Play remote audio through the media route (loudspeaker), not the voice earpiece. */
export function startLoudspeakerGraph(
  stream: MediaStream,
  AudioContextCtor: typeof AudioContext | undefined = typeof AudioContext === 'undefined' ? undefined : AudioContext,
): LoudspeakerGraph | null {
  if (!AudioContextCtor) return null
  try {
    const ctx = new AudioContextCtor()
    const source = ctx.createMediaStreamSource(stream)
    const gain = ctx.createGain()
    gain.gain.value = 1
    source.connect(gain)
    gain.connect(ctx.destination)
    void ctx.resume().catch(() => {})
    return {
      async resume() {
        if (ctx.state === 'suspended') await ctx.resume()
      },
      stop() {
        try { source.disconnect() } catch { /* already stopped */ }
        try { gain.disconnect() } catch { /* already stopped */ }
        void ctx.close().catch(() => {})
      },
    }
  } catch {
    return null
  }
}
