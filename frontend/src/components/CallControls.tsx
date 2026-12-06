import { IconCamera, IconCameraOff, IconMic, IconMicOff, IconPhone, IconSwitchCamera } from './icons'

type Props = {
  muted: boolean
  cameraOn: boolean
  onToggleMute: () => void
  onToggleCamera: () => void
  onHangUp: () => void
  onSwitchCamera?: () => void
}

export default function CallControls({
  muted,
  cameraOn,
  onToggleMute,
  onToggleCamera,
  onHangUp,
  onSwitchCamera,
}: Props) {
  return (
    <div className="controls" role="toolbar" aria-label="Call controls">
      <button
        type="button"
        className={muted ? 'ctl ctl--alert' : 'ctl'}
        onClick={onToggleMute}
        aria-pressed={muted}
        aria-label={muted ? 'Unmute microphone' : 'Mute microphone'}
      >
        {muted ? <IconMicOff /> : <IconMic />}
        <span>{muted ? 'Unmute' : 'Mute'}</span>
      </button>
      <button
        type="button"
        className={cameraOn ? 'ctl' : 'ctl ctl--alert'}
        onClick={onToggleCamera}
        aria-pressed={cameraOn}
        aria-label={cameraOn ? 'Turn camera off' : 'Turn camera on'}
      >
        {cameraOn ? <IconCamera /> : <IconCameraOff />}
        <span>{cameraOn ? 'Camera' : 'Camera off'}</span>
      </button>
      {onSwitchCamera ? (
        <button type="button" className="ctl" onClick={onSwitchCamera} aria-label="Switch camera">
          <IconSwitchCamera />
          <span>Flip</span>
        </button>
      ) : null}
      <button type="button" className="ctl ctl--hangup" onClick={onHangUp} aria-label="End call">
        <span className="icon-end">
          <IconPhone />
        </span>
        <span>End</span>
      </button>
    </div>
  )
}
