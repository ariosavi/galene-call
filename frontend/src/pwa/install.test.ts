import { describe, expect, it } from 'vitest'
import { installSurface, isIOSInstallDevice } from './install'

describe('install hint', () => {
  it('prefers the browser prompt, then an iOS hint, and stays quiet otherwise', () => {
    expect(installSurface({ dismissed: false, standalone: false, canPrompt: true, ios: true })).toBe('native')
    expect(installSurface({ dismissed: false, standalone: false, canPrompt: false, ios: true })).toBe('ios')
    expect(installSurface({ dismissed: true, standalone: false, canPrompt: true, ios: false })).toBeNull()
    expect(installSurface({ dismissed: false, standalone: true, canPrompt: true, ios: true })).toBeNull()
    expect(installSurface({ dismissed: false, standalone: false, canPrompt: false, ios: false })).toBeNull()
  })

  it('recognises iPhone and iPad', () => {
    expect(isIOSInstallDevice('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)')).toBe(true)
    expect(isIOSInstallDevice('Mozilla/5.0 (Macintosh; Intel Mac OS X)', 5, 'MacIntel')).toBe(true)
    expect(isIOSInstallDevice('Mozilla/5.0 (Linux; Android 14)')).toBe(false)
  })
})
