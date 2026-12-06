import { describe, expect, it } from 'vitest'
import {
  chooseAudioOutput,
  classifyOutputLabel,
  shouldUseLoudspeakerGraph,
} from './audioRoute'

describe('audio output', () => {
  it('classifies headsets and speakers from the device label', () => {
    expect(classifyOutputLabel('')).toBe('other')
    expect(classifyOutputLabel('Wired headset')).toBe('headset')
    expect(classifyOutputLabel('AirPods Pro')).toBe('headset')
    expect(classifyOutputLabel('Bluetooth')).toBe('headset')
    expect(classifyOutputLabel('Speakerphone')).toBe('speaker')
    expect(classifyOutputLabel('Default')).toBe('other')
  })

  it('prefers a headset, then a speaker, and leaves an unlabeled default alone', () => {
    expect(chooseAudioOutput([
      { kind: 'audiooutput', deviceId: 'spk', label: 'Speakerphone' },
      { kind: 'audiooutput', deviceId: 'bt', label: 'AirPods' },
      { kind: 'audioinput', deviceId: 'mic', label: 'Microphone' },
    ])).toEqual({ route: 'headset', deviceId: 'bt' })
    expect(chooseAudioOutput([
      { kind: 'audiooutput', deviceId: 'def', label: '' },
      { kind: 'audiooutput', deviceId: 'spk', label: 'Speaker' },
    ])).toEqual({ route: 'speaker', deviceId: 'spk' })
    expect(chooseAudioOutput([
      { kind: 'audiooutput', deviceId: 'def', label: 'Default' },
    ])).toEqual({ route: 'default', deviceId: null })
  })

  it('uses the loudspeaker graph only for a mobile non-iOS default route', () => {
    const speaker = { route: 'speaker' as const, deviceId: 'spk' }
    const headset = { route: 'headset' as const, deviceId: 'bt' }
    const fallback = { route: 'default' as const, deviceId: null }
    expect(shouldUseLoudspeakerGraph(fallback, { ios: false, mobile: true, sinkApplied: false })).toBe(true)
    expect(shouldUseLoudspeakerGraph(speaker, { ios: false, mobile: true, sinkApplied: true })).toBe(false)
    expect(shouldUseLoudspeakerGraph(speaker, { ios: false, mobile: true, sinkApplied: false })).toBe(true)
    expect(shouldUseLoudspeakerGraph(headset, { ios: false, mobile: true, sinkApplied: false })).toBe(false)
    expect(shouldUseLoudspeakerGraph(fallback, { ios: true, mobile: true, sinkApplied: false })).toBe(false)
    expect(shouldUseLoudspeakerGraph(fallback, { ios: false, mobile: false, sinkApplied: false })).toBe(false)
  })
})
