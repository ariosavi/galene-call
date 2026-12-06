import { useState } from 'react'
import { Link } from 'react-router-dom'
import Avatar from './Avatar'
import Brand from './Brand'
import PresenceBadge, { type Presence } from './PresenceBadge'
import { IconCamera, IconPhone } from './icons'

type Props = {
  contactName: string
  presence: Presence
  shareUrl: string
  deviceId: string
  callReady: boolean
  onCall: () => void
}

export default function StartCallScreen({
  contactName,
  presence,
  shareUrl,
  deviceId,
  callReady,
  onCall,
}: Props) {
  const [copied, setCopied] = useState(false)

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(shareUrl)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 2000)
    } catch {
      setCopied(false)
    }
  }

  return (
    <div className="screen screen--ready">
      <header className="topbar">
        <Brand subtitle="Ready when you are" />
        <Link to="/" className="text-link">
          Contacts
        </Link>
      </header>
      <div className="screen__body">
        <main className="screen__main">
          <div className="identity">
            <Avatar name={contactName} size="lg" />
            <h1 className="identity__name">{contactName}</h1>
            <PresenceBadge presence={presence} />
          </div>
          <div className="screen__panel">
            <div className="note">
              <span className="note__icon" aria-hidden="true">
                <IconCamera size={18} />
              </span>
              <p>Camera and microphone are requested when the call connects.</p>
            </div>
            <div className="share">
              <label htmlFor="share-link">Share link</label>
              <div className="share__row">
                <input
                  id="share-link"
                  readOnly
                  value={shareUrl}
                  onFocus={(event) => event.currentTarget.select()}
                />
                <button type="button" className="btn btn--ghost share__copy" onClick={copyLink}>
                  {copied ? 'Copied' : 'Copy'}
                </button>
              </div>
            </div>
          </div>
        </main>
        <div className="screen__actions">
          <button type="button" className="btn btn--primary btn--call" onClick={onCall} disabled={!callReady}>
            <IconPhone size={20} />
            {callReady ? 'Call' : 'Preparing…'}
          </button>
          <p className="device-line" title={deviceId || undefined}>
            {deviceId ? (
              <>
                This device is registered <code>{deviceId.slice(0, 8)}</code>
              </>
            ) : (
              'Registering this device…'
            )}
          </p>
        </div>
      </div>
    </div>
  )
}
