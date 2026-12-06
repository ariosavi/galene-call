import { useEffect, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { useDisplayName } from '../profile/displayName'
import { INSTALL_DISMISS_KEY, installSurface, isIOSInstallDevice, type InstallSurface } from './install'

type BeforeInstallPromptEvent = Event & {
  prompt: () => Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>
}

function dismissed(): boolean {
  try {
    return localStorage.getItem(INSTALL_DISMISS_KEY) === '1'
  } catch {
    return false
  }
}

function standalone(): boolean {
  const nav = navigator as Navigator & { standalone?: boolean }
  return window.matchMedia('(display-mode: standalone)').matches || nav.standalone === true
}

/** Subtle install banner. Chromium gets the native prompt; iOS gets Add to Home Screen. */
export default function InstallPrompt() {
  const name = useDisplayName()
  const location = useLocation()
  const onCall = location.pathname.startsWith('/c/') || location.pathname.startsWith('/room/')
  const [promptEvent, setPromptEvent] = useState<BeforeInstallPromptEvent | null>(null)
  const [hidden, setHidden] = useState(dismissed)
  const [ios, setIos] = useState(false)
  const [installed, setInstalled] = useState(false)

  useEffect(() => {
    setIos(isIOSInstallDevice(navigator.userAgent, navigator.maxTouchPoints, navigator.platform))
    const onPrompt = (event: Event) => {
      event.preventDefault()
      setPromptEvent(event as BeforeInstallPromptEvent)
    }
    const onInstalled = () => {
      setInstalled(true)
      setPromptEvent(null)
    }
    window.addEventListener('beforeinstallprompt', onPrompt)
    window.addEventListener('appinstalled', onInstalled)
    return () => {
      window.removeEventListener('beforeinstallprompt', onPrompt)
      window.removeEventListener('appinstalled', onInstalled)
    }
  }, [])

  if (!name || onCall) return null
  const surface: InstallSurface | null = installed
    ? null
    : installSurface({
      dismissed: hidden,
      standalone: standalone(),
      canPrompt: promptEvent !== null,
      ios,
    })
  if (!surface) return null

  function dismiss() {
    try {
      localStorage.setItem(INSTALL_DISMISS_KEY, '1')
    } catch {
      /* The banner still hides for this visit. */
    }
    setHidden(true)
    setPromptEvent(null)
  }

  async function install() {
    if (!promptEvent) return
    await promptEvent.prompt()
    const choice = await promptEvent.userChoice
    setPromptEvent(null)
    if (choice.outcome === 'accepted') setInstalled(true)
  }

  return (
    <div className="install-banner" role="region" aria-label="Install">
      <p className="install-banner__text">
        {surface === 'ios'
          ? 'Install: tap Share, then Add to Home Screen.'
          : 'Install Galene Call for calls from your home screen.'}
      </p>
      <div className="install-banner__actions">
        {surface === 'native' ? (
          <button type="button" className="btn btn--primary install-banner__install" onClick={() => void install()}>
            Install
          </button>
        ) : null}
        <button type="button" className="text-link" onClick={dismiss}>Not now</button>
      </div>
    </div>
  )
}
