import type { RefObject } from 'react'
import CallControls from './CallControls'
import CallingScreen from './CallingScreen'
import IncomingCallScreen from './IncomingCallScreen'
import StartCallScreen from './StartCallScreen'
import VideoStage, { type ConnectionState } from './VideoStage'
import type { Presence } from './PresenceBadge'

export type CallPhase = 'idle' | 'calling' | 'incoming' | 'active'

type Props = {
  contactName: string
  callerName: string
  presence: Presence
  shareUrl: string
  deviceId: string
  callReady: boolean
  callStatus: CallPhase
  muted: boolean
  cameraOn: boolean
  localVideoRef: RefObject<HTMLVideoElement>
  remoteVideoRef: RefObject<HTMLVideoElement>
  remoteAudioRef?: RefObject<HTMLAudioElement>
  needsTap?: boolean
  onEnableSound?: () => void
  onStartCall: () => void
  onCancel: () => void
  onAccept: () => void
  onDecline: () => void
  onToggleMute: () => void
  onToggleCamera: () => void
  onSwitchCamera?: () => void
  connection?: ConnectionState
  localName?: string
}

export default function CallExperience({
  contactName,
  callerName,
  presence,
  shareUrl,
  deviceId,
  callReady,
  callStatus,
  muted,
  cameraOn,
  localVideoRef,
  remoteVideoRef,
  remoteAudioRef,
  needsTap,
  onEnableSound,
  onStartCall,
  onCancel,
  onAccept,
  onDecline,
  onToggleMute,
  onToggleCamera,
  onSwitchCamera,
  connection,
  localName = 'You',
}: Props) {
  if (callStatus === 'calling') {
    return <CallingScreen calleeName={contactName} presence={presence} onCancel={onCancel} />
  }

  if (callStatus === 'incoming') {
    return (
      <IncomingCallScreen
        callerName={callerName}
        presence={presence}
        onAccept={onAccept}
        onDecline={onDecline}
      />
    )
  }

  if (callStatus === 'active') {
    return (
      <div className="call-shell">
        <h1 className="sr-only">Call with {contactName}</h1>
        <VideoStage
          localRef={localVideoRef}
          remoteRef={remoteVideoRef}
          remoteAudioRef={remoteAudioRef}
          cameraOn={cameraOn}
          localName={localName}
          remoteName={contactName}
          presence={presence}
          connection={connection}
          needsTap={needsTap}
          onEnableSound={onEnableSound}
        />
        <CallControls
          muted={muted}
          cameraOn={cameraOn}
          onToggleMute={onToggleMute}
          onToggleCamera={onToggleCamera}
          onHangUp={onCancel}
          onSwitchCamera={onSwitchCamera}
        />
      </div>
    )
  }

  return (
    <StartCallScreen
      contactName={contactName}
      presence={presence}
      shareUrl={shareUrl}
      deviceId={deviceId}
      callReady={callReady}
      onCall={onStartCall}
    />
  )
}
