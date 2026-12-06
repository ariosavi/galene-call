import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import {
  captureLocalMedia,
  connectGalene,
  galeneUsername,
  type GaleneCall,
  type GaleneEvent,
} from '../lib/galeneSession'
import { presenceLabel, type PresenceSummary } from '../lib/presence'
import { useRingtone } from '../alerting/useRingtone'
import { useVibration } from '../alerting/useVibration'
import { DEVICE_ID_KEY, DEVICE_TOKEN_KEY, USER_ID_KEY, apiAuthHeaders, readUserId } from '../call/auth'
import { CallUnavailableError, getCall, parseCreatedCallId, parseIncomingPoll, postCallAction } from '../call/callApi'
import { isLocalCaller } from '../call/localDevice'
import { viewForCall } from '../call/callState'
import { usePresence } from '../presence/usePresence'
import { useClientPush } from '../push/useClientPush'

type Phase = 'idle' | 'calling' | 'incoming' | 'active'
type LeaveAction = 'cancel' | 'reject' | 'end' | 'none'

interface RoomInfo {
  id: string
  code: string
  galeneGroup: string
}

interface Notice {
  tone: 'info' | 'error'
  text: string
}

const TERMINAL = ['rejected', 'cancelled', 'missed', 'failed', 'ended']

export default function Room() {
  const { code: codeParam, roomId: roomIdParam } = useParams()
  const code = codeParam ?? roomIdParam
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const callFromUrl = searchParams.get('call') ?? ''
  const [room, setRoom] = useState<RoomInfo | null>(null)
  const [roomError, setRoomError] = useState('')
  const [deviceId, setDeviceId] = useState('')
  const [userId, setUserId] = useState(readUserId)
  const [displayName, setDisplayName] = useState(() => localStorage.getItem('displayName') || '')
  const [phase, setPhase] = useState<Phase>('idle')
  const [callId, setCallId] = useState('')
  const [callerName, setCallerName] = useState('')
  const [notice, setNotice] = useState<Notice | null>(null)
  const [muted, setMuted] = useState(false)
  const [cameraOn, setCameraOn] = useState(true)
  const [cameraBusy, setCameraBusy] = useState(false)
  const [mediaState, setMediaState] = useState('idle')
  const [localStream, setLocalStream] = useState<MediaStream | null>(null)
  const [remoteStream, setRemoteStream] = useState<MediaStream | null>(null)
  const [remoteVideoLive, setRemoteVideoLive] = useState(false)
  const [needsTap, setNeedsTap] = useState(false)
  const [copied, setCopied] = useState(false)
  const [starting, setStarting] = useState(false)

  const phaseRef = useRef(phase)
  const callIdRef = useRef(callId)
  const deviceIdRef = useRef(deviceId)
  const nameRef = useRef(displayName)
  const mediaRef = useRef<GaleneCall | null>(null)
  const roomRef = useRef(room)
  const userIdRef = useRef(userId)
  const genRef = useRef(0)
  const appliedUrlCall = useRef('')
  roomRef.current = room
  userIdRef.current = userId
  const localVideoRef = useRef<HTMLVideoElement>(null)
  const remoteVideoRef = useRef<HTMLVideoElement>(null)
  const remoteAudioRef = useRef<HTMLAudioElement>(null)

  useEffect(() => {
    phaseRef.current = phase
  }, [phase])
  useEffect(() => {
    callIdRef.current = callId
  }, [callId])
  useEffect(() => {
    deviceIdRef.current = deviceId
  }, [deviceId])
  useEffect(() => {
    nameRef.current = displayName
  }, [displayName])

  const { peer, refresh: refreshPresence } = usePresence(deviceId, room?.id ?? '', userId)
  useRingtone(phase === 'incoming' ? 'ringtone' : phase === 'calling' ? 'ringback' : null)
  useVibration(phase === 'incoming')

  useEffect(() => {
    if (!code) return
    let cancelled = false
    fetch(`/api/rooms/${code}`, { credentials: 'include', headers: apiAuthHeaders() })
      .then(async (res) => {
        if (!res.ok) throw new Error('Room not found')
        return res.json() as Promise<RoomInfo & { galene_group?: string }>
      })
      .then((data) => {
        if (cancelled) return
        setRoom({
          id: data.id,
          code: data.code ?? data.id,
          galeneGroup: data.galeneGroup ?? data.galene_group ?? '',
        })
      })
      .catch(() => {
        if (!cancelled) setRoomError('This call link is not valid.')
      })
    void registerOnce(code).then((id) => {
      if (cancelled || !id) return
      setDeviceId(id)
      setUserId(readUserId())
    })
    return () => {
      cancelled = true
    }
  }, [code])

  useEffect(() => {
    if (!roomIdParam || !room?.code) return
    const query = callFromUrl ? `?call=${encodeURIComponent(callFromUrl)}` : ''
    navigate(`/c/${room.code}${query}`, { replace: true })
  }, [roomIdParam, room?.code, callFromUrl, navigate])

  useEffect(() => {
    if (!notice) return
    const timer = window.setTimeout(() => setNotice(null), 6000)
    return () => window.clearTimeout(timer)
  }, [notice])

  useEffect(() => {
    if (!room || !deviceId || phase !== 'idle') return
    let stop = false
    const poll = window.setInterval(async () => {
      if (phaseRef.current !== 'idle') return
      try {
        const res = await fetch(`/api/rooms/${room.id}/incoming`, {
          credentials: 'include',
          headers: apiAuthHeaders(),
        })
        if (!res.ok) return
        const incoming = parseIncomingPoll(await res.json())
        if (stop || phaseRef.current !== 'idle' || !incoming) return
        setCallId(incoming.callId)
        setPhase('incoming')
      } catch {
        /* keep polling */
      }
    }, 2000)
    return () => {
      stop = true
      window.clearInterval(poll)
    }
  }, [room, deviceId, phase])

  useEffect(() => {
    if (!callId || phase === 'idle') return
    let stop = false
    const poll = window.setInterval(async () => {
      try {
        const data = await getCall(callId)
        if (stop) return
        if ((phaseRef.current === 'calling' || phaseRef.current === 'incoming') && data.state === 'accepted') {
          refreshPresence()
          void goActive()
          return
        }
        if (TERMINAL.includes(data.state) && phaseRef.current !== 'idle') {
          const selfEnded = phaseRef.current === 'active' && (data.state === 'ended' || data.state === 'cancelled')
          refreshPresence()
          void leave('none', selfEnded ? 'Call ended' : statusLabel(data.state))
        }
      } catch (error) {
        if (stop) return
        if (error instanceof CallUnavailableError && phaseRef.current !== 'idle') {
          void leave('none', error.message)
        }
      }
    }, 1200)
    return () => {
      stop = true
      window.clearInterval(poll)
    }
  }, [callId, phase])

  useClientPush((message) => {
    const current = roomRef.current
    if (message.room_id && current && message.room_id !== current.id && message.room_id !== current.code) return
    if (message.type === 'incoming_call') {
      if (isLocalCaller(message.caller.id) || phaseRef.current !== 'idle') return
      setCallerName(message.caller.name || '')
      setCallId(message.call_id)
      setPhase('incoming')
      return
    }
    if (message.type === 'call_accepted') {
      if (callIdRef.current && callIdRef.current !== message.call_id) return
      setCallId(message.call_id)
      if (phaseRef.current === 'calling' || phaseRef.current === 'incoming') {
        refreshPresence()
        void goActive()
      }
      return
    }
    if (message.type === 'call_cancelled' || message.type === 'call_missed' || message.type === 'call_unavailable') {
      if (!callIdRef.current || callIdRef.current !== message.call_id) return
      const text = message.type === 'call_missed'
        ? 'No answer'
        : message.type === 'call_cancelled'
          ? 'Call cancelled'
          : 'Call no longer available'
      void leave('none', text)
    }
  })

  useEffect(() => {
    if (roomIdParam || !callFromUrl || !room || !deviceId) return
    const key = `${callFromUrl}:${userId}`
    if (appliedUrlCall.current === key) return
    let cancel = false
    getCall(callFromUrl)
      .then((call) => {
        if (cancel) return
        appliedUrlCall.current = key
        const view = viewForCall(call, userId)
        if (view.kind === 'ended') {
          setPhase('idle')
          setCallId('')
          setNotice({ tone: 'info', text: view.notice })
          return
        }
        setCallId(view.callId)
        setPhase(view.kind)
        if (view.kind === 'active') void goActive()
      })
      .catch((error) => {
        if (cancel) return
        appliedUrlCall.current = key
        if (error instanceof CallUnavailableError) setNotice({ tone: 'info', text: error.message })
      })
    return () => {
      cancel = true
    }
  }, [roomIdParam, callFromUrl, room, deviceId, userId])

  useEffect(() => {
    const video = localVideoRef.current
    if (!video) return
    if (video.srcObject !== localStream) video.srcObject = localStream
    if (localStream) void video.play().catch(() => {})
  }, [localStream, phase, cameraOn])

  useEffect(() => {
    const video = remoteVideoRef.current
    const audio = remoteAudioRef.current
    if (phase !== 'active') return
    if (video && video.srcObject !== remoteStream) {
      video.srcObject = remoteStream
      video.muted = true
    }
    if (audio && audio.srcObject !== remoteStream) audio.srcObject = remoteStream
    if (!remoteStream) return
    const play = async () => {
      try {
        await video?.play()
        await audio?.play()
        setNeedsTap(false)
      } catch {
        setNeedsTap(true)
      }
    }
    void play()
  }, [remoteStream, phase])

  useEffect(() => {
    if (!remoteStream) {
      setRemoteVideoLive(false)
      return
    }
    const update = () => {
      setRemoteVideoLive(
        remoteStream.getVideoTracks().some((track) => track.readyState === 'live' && !track.muted),
      )
    }
    update()
    remoteStream.addEventListener('addtrack', update)
    remoteStream.addEventListener('removetrack', update)
    const tracks = remoteStream.getTracks()
    tracks.forEach((track) => {
      track.addEventListener('mute', update)
      track.addEventListener('unmute', update)
      track.addEventListener('ended', update)
    })
    return () => {
      remoteStream.removeEventListener('addtrack', update)
      remoteStream.removeEventListener('removetrack', update)
      tracks.forEach((track) => {
        track.removeEventListener('mute', update)
        track.removeEventListener('unmute', update)
        track.removeEventListener('ended', update)
      })
    }
  }, [remoteStream])

  useEffect(() => {
    return () => {
      phaseRef.current = 'idle'
      genRef.current += 1
      mediaRef.current?.close()
    }
  }, [])

  const onMediaEvent = useCallback((event: GaleneEvent) => {
    if (event.type === 'status') setMediaState(event.state)
    if (event.type === 'remote-track') setRemoteStream(event.stream)
    if (event.type === 'error') setNotice({ tone: 'error', text: event.message })
    if (event.type === 'remote-ended' && phaseRef.current === 'active') {
      void leave('end', 'Call ended')
    }
    if (event.type === 'closed' && phaseRef.current === 'active') {
      void leave('none', 'Connection lost')
    }
  }, [])

  async function goActive() {
    if (phaseRef.current === 'active' || phaseRef.current === 'idle') return
    phaseRef.current = 'active'
    setPhase('active')
    setMuted(false)
    refreshPresence()
    const gen = ++genRef.current
    setMediaState('connecting')
    try {
      const stream = await captureLocalMedia()
      if (gen !== genRef.current) {
        stream.getTracks().forEach((track) => track.stop())
        return
      }
      setLocalStream(stream)
      setCameraOn(stream.getVideoTracks().length > 0)
      const group = room?.galeneGroup
      const id = deviceIdRef.current
      if (!group || !id) throw new Error('This room is not ready yet.')
      const call = await connectGalene({
        group,
        username: galeneUsername(id),
        displayName: nameRef.current || 'Guest',
        localStream: stream,
        onEvent: onMediaEvent,
      })
      if (gen !== genRef.current) {
        call.close()
        return
      }
      mediaRef.current = call
      if (muted) call.setMuted(true)
      setMediaState((current) => (current === 'connecting' ? 'joined' : current))
      refreshPresence()
    } catch (err) {
      if (gen !== genRef.current) return
      setMediaState('failed')
      setNotice({ tone: 'error', text: err instanceof Error ? err.message : 'Could not start media' })
    }
  }

  async function leave(action: LeaveAction, message?: string) {
    if (phaseRef.current === 'idle') return
    phaseRef.current = 'idle'
    genRef.current += 1
    const id = callIdRef.current
    mediaRef.current?.close()
    mediaRef.current = null
    setLocalStream(null)
    setRemoteStream(null)
    setRemoteVideoLive(false)
    setNeedsTap(false)
    setPhase('idle')
    setCallId('')
    setCallerName('')
    setMediaState('idle')
    setMuted(false)
    refreshPresence()
    if (id && action !== 'none') {
      const apiAction = action === 'end' ? 'cancel' : action
      try {
        await postCallAction(id, apiAction)
        refreshPresence()
      } catch (error) {
        if (error instanceof CallUnavailableError) {
          setNotice({ tone: 'info', text: error.message })
        }
      }
    }
    if (message) setNotice({ tone: action === 'none' && message === 'Connection lost' ? 'error' : 'info', text: message })
  }

  async function startCall() {
    if (!deviceId || !room || starting) return
    setStarting(true)
    setNotice(null)
    try {
      const res = await fetch('/api/calls', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json', ...apiAuthHeaders() },
        body: JSON.stringify({
          room_id: room.id,
          roomId: room.id,
        }),
      })
      if (res.status === 409) {
        setNotice({ tone: 'info', text: 'Call no longer available' })
        return
      }
      if (!res.ok) throw new Error('Could not start the call')
      setCallId(parseCreatedCallId(await res.json()))
      setPhase('calling')
      refreshPresence()
    } catch (err) {
      setNotice({ tone: 'error', text: err instanceof Error ? err.message : 'Could not start the call' })
    } finally {
      setStarting(false)
    }
  }

  async function acceptIncoming() {
    try {
      await postCallAction(callIdRef.current, 'accept')
      refreshPresence()
    } catch (error) {
      if (error instanceof CallUnavailableError) {
        void leave('none', error.message)
        return
      }
      setNotice({ tone: 'error', text: 'Could not accept the call' })
      return
    }
    await goActive()
  }

  async function enableSound() {
    try {
      await remoteAudioRef.current?.play()
      await remoteVideoRef.current?.play()
      setNeedsTap(false)
    } catch {
      setNeedsTap(true)
    }
  }

  async function toggleMute() {
    const next = !muted
    mediaRef.current?.setMuted(next)
    setMuted(next)
  }

  async function toggleCamera() {
    if (!mediaRef.current || cameraBusy) return
    setCameraBusy(true)
    try {
      await mediaRef.current.setCamera(!cameraOn)
      setCameraOn(!cameraOn)
    } catch (err) {
      setNotice({
        tone: 'error',
        text: err instanceof Error ? err.message : 'Could not change the camera',
      })
    } finally {
      setCameraBusy(false)
    }
  }

  async function copyLink() {
    const link = `${window.location.origin}/c/${code}`
    try {
      await navigator.clipboard.writeText(link)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 2000)
    } catch {
      setNotice({ tone: 'info', text: link })
    }
  }

  function saveName(value: string) {
    setDisplayName(value)
    localStorage.setItem('displayName', value)
  }

  const summary: PresenceSummary = {
    status: peer.status === 'in_call' ? 'incall' : peer.status,
    name: peer.name,
  }
  const otherName = callerName || summary.name || 'Guest'

  if (roomError) {
    return (
      <div className="call-screen">
        <div className="stage">
          <h1>Galene Call</h1>
          <p className="sub">{roomError}</p>
        </div>
      </div>
    )
  }

  if (!room) {
    return (
      <div className="call-screen">
        <div className="stage">
          <p className="sub">Loading room…</p>
        </div>
      </div>
    )
  }

  return (
    <div
      className={`call-screen phase-${phase}`}
      data-call-status={phase}
      data-call-id={callId}
      data-presence={peer.status}
      data-peer-name={peer.name}
    >
      {notice && <div className={`banner ${notice.tone}`} role="status" data-call-notice={notice.text}>{notice.text}</div>}

      {phase === 'idle' && (
        <div className="stage">
          <p className="eyebrow">Room {code}</p>
          <Avatar name={summary.name || displayName || 'Call'} large />
          <h1>{presenceLabel(summary)}</h1>
          <p className={`presence presence-${summary.status}`} data-presence={peer.status} data-peer-name={peer.name}>{presenceDetail(summary.status)}</p>
          <label className="name-field">
            <span>Your name</span>
            <input
              value={displayName}
              maxLength={40}
              placeholder="Your name"
              onChange={(event) => saveName(event.target.value)}
            />
          </label>
          <button className="text-button" onClick={() => void copyLink()}>
            {copied ? 'Link copied' : 'Copy call link'}
          </button>
          <div className="dock dock-single">
            <button className="round call" disabled={!deviceId || starting} onClick={() => void startCall()}>
              <PhoneIcon />
              <span>{starting ? 'Starting' : 'Call'}</span>
            </button>
          </div>
          {!deviceId && <p className="sub">Registering this device…</p>}
        </div>
      )}

      {phase === 'calling' && (
        <div className="stage">
          <p className="eyebrow">Outgoing call</p>
          <div className="pulse">
            <Avatar name={otherName} large />
          </div>
          <h1>Calling {summary.name || 'them'}…</h1>
          <p className="sub">Ringing</p>
          <div className="dock dock-single">
            <button className="round end" data-action="cancel" onClick={() => void leave('cancel', 'Call cancelled')}>
              <EndIcon />
              <span>Cancel</span>
            </button>
          </div>
        </div>
      )}

      {phase === 'incoming' && (
        <div className="stage">
          <p className="eyebrow">Incoming call</p>
          <div className="pulse incoming-pulse">
            <Avatar name={otherName} large />
          </div>
          <h1>{callerName || 'Someone'} is calling</h1>
          <p className="sub">Galene Call</p>
          <div className="dock">
            <button className="round end" data-action="decline" onClick={() => void leave('reject', 'Call declined')}>
              <EndIcon />
              <span>Decline</span>
            </button>
            <button className="round accept" data-action="accept" onClick={() => void acceptIncoming()}>
              <PhoneIcon />
              <span>Accept</span>
            </button>
          </div>
        </div>
      )}

      {phase === 'active' && (
        <div className="live">
          <video ref={remoteVideoRef} className="remote-video" autoPlay playsInline muted />
          <audio ref={remoteAudioRef} autoPlay />
          {!remoteVideoLive && (
            <div className="remote-placeholder">
              <Avatar name={otherName} large />
              <p>{remoteStream ? 'Camera is off' : connectionLabel(mediaState)}</p>
            </div>
          )}
          <div className="call-top">
            <span className={`live-dot state-${mediaState}`} />
            <span>{connectionLabel(mediaState)}</span>
          </div>
          {needsTap && (
            <button className="tap-hear" onClick={() => void enableSound()}>
              Tap to hear
            </button>
          )}
          <div className={`pip ${cameraOn ? '' : 'is-off'}`}>
            <video ref={localVideoRef} autoPlay muted playsInline className="mirror" />
            {!cameraOn && <span>Camera off</span>}
          </div>
          <div className="dock">
            <button className={`round ${muted ? 'is-active' : ''}`} onClick={() => void toggleMute()}>
              {muted ? <MicOffIcon /> : <MicIcon />}
              <span>{muted ? 'Unmute' : 'Mute'}</span>
            </button>
            <button
              className={`round ${cameraOn ? '' : 'is-active'}`}
              disabled={cameraBusy}
              onClick={() => void toggleCamera()}
            >
              {cameraOn ? <CamIcon /> : <CamOffIcon />}
              <span>{cameraOn ? 'Camera' : 'Camera off'}</span>
            </button>
            <button className="round end" data-action="hangup" onClick={() => void leave('end', 'Call ended')}>
              <EndIcon />
              <span>End</span>
            </button>
          </div>
        </div>
      )}
    </div>
  )
}

function presenceDetail(status: PresenceSummary['status']): string {
  switch (status) {
    case 'online':
      return 'Available for a call'
    case 'incall':
      return 'They are already in a call'
    case 'offline':
      return 'They will get a notification if they allowed them'
    default:
      return 'Share the link once. It stays the same for every call.'
  }
}

function connectionLabel(state: string): string {
  switch (state) {
    case 'connected':
    case 'completed':
      return 'Connected'
    case 'disconnected':
      return 'Reconnecting…'
    case 'failed':
      return 'Connection failed'
    case 'checking':
    case 'new':
      return 'Connecting media…'
    case 'joined':
      return 'Waiting for the other person…'
    case 'connecting':
      return 'Joining…'
    default:
      return 'Connecting…'
  }
}

function statusLabel(status: string): string {
  switch (status) {
    case 'rejected':
      return 'Call declined'
    case 'missed':
      return 'No answer'
    case 'cancelled':
      return 'Call cancelled'
    case 'ended':
      return 'Call ended'
    default:
      return 'Call failed'
  }
}

function Avatar({ name, large }: { name: string; large?: boolean }) {
  const letter = (name.trim()[0] || '?').toUpperCase()
  return <div className={`avatar ${large ? 'large' : ''}`}>{letter}</div>
}

function PhoneIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="currentColor"
        d="M7 3h3l1.5 4-2 1.2a12 12 0 0 0 6.3 6.3L17 12.5 21 14v3a2 2 0 0 1-2.2 2A17 17 0 0 1 5 6.2 2 2 0 0 1 7 3z"
      />
    </svg>
  )
}

function EndIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="currentColor"
        d="M4 15.5c3.2-2.6 6.5-3.5 8-3.5s4.8.9 8 3.5l-1.6 2c-2.4-1.6-4.6-2.2-6.4-2.2s-4 .6-6.4 2.2L4 15.5z"
      />
    </svg>
  )
}

function MicIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="currentColor"
        d="M12 14a3 3 0 0 0 3-3V6a3 3 0 0 0-6 0v5a3 3 0 0 0 3 3zm5-3a5 5 0 0 1-10 0H5a7 7 0 0 0 6 6.9V21h2v-3.1A7 7 0 0 0 19 11h-2z"
      />
    </svg>
  )
}

function MicOffIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="currentColor"
        d="M4 4l16 16-1.4 1.4L15 18a7 7 0 0 1-3 1v3h-2v-3.1A7 7 0 0 1 5 12h2a5 5 0 0 0 5 5c.7 0 1.4-.1 2-.4l-1.6-1.6A3 3 0 0 1 9 12V9.8L4.6 5.4 4 4zm8-1a3 3 0 0 1 3 3v5c0 .3 0 .6-.1.9l1.6 1.6A5 5 0 0 0 19 11h-2a5 5 0 0 0-.5-2.3L19.4 6 18 4.6 13.4 9.2 12 7.8V6a3 3 0 0 0-3-3h1z"
      />
    </svg>
  )
}

function CamIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path fill="currentColor" d="M4 7h11a2 2 0 0 1 2 2v1.2l3-1.8v7.2l-3-1.8V15a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2z" />
    </svg>
  )
}

function CamOffIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="currentColor"
        d="M3 5.3 4.4 4 20 19.6 18.6 21l-2.8-2.8H4a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2h1.2L3 5.3zM15 9v2.2l2 2V8.4l3-1.8v7.2l-3-1.8v.4l2 2V18l-2.4-1.4A2 2 0 0 1 15 15v-.8l-2-2V15H8.8L7 13.2V15H6.8L4.6 12.8 6.2 11.2 15 9z"
      />
    </svg>
  )
}

const registration = new Map<string, Promise<string>>()

function registerOnce(code: string): Promise<string> {
  const existing = registration.get(code)
  if (existing) return existing
  const pending = registerDevice(code)
  registration.set(code, pending)
  return pending
}

async function registerDevice(code: string, existingId?: string, name?: string): Promise<string> {
  const storageKey = `galene-device-${code}`
  const storedId = existingId || localStorage.getItem(storageKey) || ''
  const displayName = name ?? (localStorage.getItem('displayName') || 'Guest')
  let subscription: PushSubscription | null = null
  try {
    const reg = await waitForServiceWorker(3000)
    if (reg && 'PushManager' in window) {
      const vapidRes = await fetch('/api/vapid-public')
      const body = (await vapidRes.json()) as { publicKey?: string }
      if (body.publicKey) {
        subscription = await reg.pushManager.getSubscription()
        if (!subscription) {
          try {
            subscription = await reg.pushManager.subscribe({
              userVisibleOnly: true,
              applicationServerKey: urlBase64ToUint8Array(body.publicKey) as BufferSource,
            })
          } catch (err) {
            console.warn('Push subscribe failed', err)
          }
        }
      }
    }
  } catch (err) {
    console.warn('Push setup failed', err)
  }

  try {
    const storedUser = readUserId()
    const res = await fetch('/api/devices', {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json', ...apiAuthHeaders() },
      body: JSON.stringify({
        device_id: storedId || undefined,
        deviceId: storedId || undefined,
        user_id: storedUser || undefined,
        room_id: code,
        roomId: code,
        name: displayName,
        subscription,
      }),
    })
    const data = (await res.json()) as { deviceId?: string; device_id?: string; user_id?: string; userId?: string; token?: string }
    const newId = data.device_id || data.deviceId
    const newUser = data.user_id || data.userId
    if (newUser) localStorage.setItem(USER_ID_KEY, newUser)
    if (data.token) localStorage.setItem(DEVICE_TOKEN_KEY, data.token)
    if (newId) {
      localStorage.setItem(storageKey, newId)
      localStorage.setItem(DEVICE_ID_KEY, newId)
      return newId
    }
  } catch (err) {
    console.warn('Device registration failed', err)
  }
  const fallback = storedId || `local-${Date.now()}`
  localStorage.setItem(storageKey, fallback)
  return fallback
}

function waitForServiceWorker(ms: number): Promise<ServiceWorkerRegistration | null> {
  if (!('serviceWorker' in navigator)) return Promise.resolve(null)
  return new Promise((resolve) => {
    const timer = window.setTimeout(() => resolve(null), ms)
    navigator.serviceWorker.ready.then(
      (reg) => {
        window.clearTimeout(timer)
        resolve(reg)
      },
      () => {
        window.clearTimeout(timer)
        resolve(null)
      },
    )
  })
}

function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4)
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/')
  const rawData = window.atob(base64)
  const output = new Uint8Array(rawData.length)
  for (let i = 0; i < rawData.length; ++i) output[i] = rawData.charCodeAt(i)
  return output
}
