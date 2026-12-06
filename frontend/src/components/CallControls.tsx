import { useEffect, useRef, useState } from 'react'
import { IconCamera, IconCameraOff, IconMic, IconMicOff, IconPhone, IconSwitchCamera } from './icons'

type Props = {
  muted: boolean
  cameraOn: boolean
  onToggleMute: () => void
  onToggleCamera: () => void
  onHangUp: () => void
  onSwitchCamera?: () => void
}

/** A second Escape is required so a stray key does not hang up. */
const END_CONFIRM_MS = 2500

function isTypingTarget(target: EventTarget | null) {
  if (!(target instanceof HTMLElement)) return false
  const tag = target.tagName
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable
}

export default function CallControls({
  muted,
  cameraOn,
  onToggleMute,
  onToggleCamera,
  onHangUp,
  onSwitchCamera,
}: Props) {
  const hangupRef = useRef<HTMLButtonElement>(null)
  const [endArmed, setEndArmed] = useState(false)
  const endArmedRef = useRef(false)
  const onToggleMuteRef = useRef(onToggleMute)
  const onToggleCameraRef = useRef(onToggleCamera)
  const onHangUpRef = useRef(onHangUp)
  onToggleMuteRef.current = onToggleMute
  onToggleCameraRef.current = onToggleCamera
  onHangUpRef.current = onHangUp

  useEffect(() => {
    if (!endArmed) return
    const id = window.setTimeout(() => {
      endArmedRef.current = false
      setEndArmed(false)
    }, END_CONFIRM_MS)
    return () => window.clearTimeout(id)
  }, [endArmed])

  useEffect(() => {
    function disarm() {
      if (!endArmedRef.current) return
      endArmedRef.current = false
      setEndArmed(false)
    }

    function onKey(event: KeyboardEvent) {
      if (event.repeat || event.metaKey || event.ctrlKey || event.altKey) return
      if (event.defaultPrevented || isTypingTarget(event.target)) return
      if (document.querySelector('[role="dialog"]')) return

      const key = event.key.toLowerCase()
      if (key === 'm') {
        event.preventDefault()
        disarm()
        onToggleMuteRef.current()
        return
      }
      if (key === 'v') {
        event.preventDefault()
        disarm()
        onToggleCameraRef.current()
        return
      }
      if (event.key !== 'Escape') return
      event.preventDefault()
      if (endArmedRef.current) {
        endArmedRef.current = false
        setEndArmed(false)
        onHangUpRef.current()
        return
      }
      endArmedRef.current = true
      setEndArmed(true)
      hangupRef.current?.focus()
    }

    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const muteLabel = muted ? 'Unmute' : 'Mute'
  const cameraLabel = cameraOn ? 'Camera' : 'Camera off'

  return (
    <div className="controls" role="toolbar" aria-label="Call controls" aria-describedby="call-shortcut-help">
      <p id="call-shortcut-help" className="sr-only">
        Keyboard shortcuts: M mutes the microphone, V toggles the camera.
        Press Escape twice to end the call, or Escape then Enter.
      </p>
      <button
        type="button"
        className={muted ? 'ctl ctl--alert' : 'ctl'}
        onClick={onToggleMute}
        aria-pressed={muted}
        aria-keyshortcuts="M"
        aria-label={muted ? 'Unmute microphone' : 'Mute microphone'}
        title={`${muteLabel} microphone (M)`}
      >
        {muted ? <IconMicOff /> : <IconMic />}
        <span className="ctl__label">{muteLabel}</span>
        <kbd className="ctl__kbd">M</kbd>
      </button>
      <button
        type="button"
        className={cameraOn ? 'ctl' : 'ctl ctl--alert'}
        onClick={onToggleCamera}
        aria-pressed={cameraOn}
        aria-keyshortcuts="V"
        aria-label={cameraOn ? 'Turn camera off' : 'Turn camera on'}
        title={`${cameraLabel} (V)`}
      >
        {cameraOn ? <IconCamera /> : <IconCameraOff />}
        <span className="ctl__label">{cameraLabel}</span>
        <kbd className="ctl__kbd">V</kbd>
      </button>
      {onSwitchCamera ? (
        <button type="button" className="ctl" onClick={onSwitchCamera} aria-label="Switch camera" title="Switch camera">
          <IconSwitchCamera />
          <span className="ctl__label">Flip</span>
        </button>
      ) : null}
      <button
        ref={hangupRef}
        type="button"
        className={endArmed ? 'ctl ctl--hangup is-armed' : 'ctl ctl--hangup'}
        onClick={onHangUp}
        aria-keyshortcuts="Escape"
        aria-label={endArmed ? 'Press Escape again to end the call' : 'End call'}
        title={endArmed ? 'Press Escape again to end the call' : 'End call (press Escape twice)'}
        data-end-armed={endArmed ? 'true' : 'false'}
      >
        <span className="icon-end">
          <IconPhone />
        </span>
        <span className="ctl__label">{endArmed ? 'Confirm' : 'End'}</span>
        <kbd className="ctl__kbd">{endArmed ? 'Esc' : 'Esc Esc'}</kbd>
      </button>
      <p className="sr-only" aria-live="polite">
        {endArmed ? 'Press Escape again to end the call.' : ''}
      </p>
    </div>
  )
}
