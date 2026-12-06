export const INSTALL_DISMISS_KEY = 'galene-pwa-install-dismissed'

export type InstallSurface = 'native' | 'ios'

export function isIOSInstallDevice(ua: string, touchPoints = 0, platform = ''): boolean {
  if (/iPhone|iPad|iPod/i.test(ua)) return true
  return platform === 'MacIntel' && touchPoints > 1
}

/** Native install prompt where the browser offers one, otherwise a short iOS hint. */
export function installSurface(input: {
  dismissed: boolean
  standalone: boolean
  canPrompt: boolean
  ios: boolean
}): InstallSurface | null {
  if (input.dismissed || input.standalone) return null
  if (input.canPrompt) return 'native'
  if (input.ios) return 'ios'
  return null
}
