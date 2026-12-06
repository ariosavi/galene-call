import { useCallback, useEffect, useRef, useState } from 'react'
import { useParams } from 'react-router-dom'
import {
  captureLocalMedia,
  connectGalene,
  galeneUsername,
  type GaleneCall,
  type GaleneEvent,
} from '../lib/galeneSession'
import { presenceLabel, summarizePeers, type PeerPresence, type PresenceSummary } from '../lib/presence'
import { startIncomingRing, startRingback, stopCallTone, unlockCallAudio } from '../lib/ring'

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
  const { code } = useParams()
  const [room, setRoom] = useState<RoomInfo | null>(null)
  const [roomError, setRoomError] = useState('')
  const [deviceId, setDeviceId] = useState('')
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
  const [ringBlocked, setRingBlocked] = useState(false)
  const [peers, setPeers] = useState<PeerPresence[]>([])
  const [copied, setCopied] = useState(false)
  const [starting, setStarting] = useState(false)

  const phaseRef = useRef(phase)
  const callIdRef = useRef(callId)
  const deviceIdRef = useRef(deviceId)
  const nameRef = useRef(displayName)
  const mediaRef = useRef<GaleneCall | null>(null)
  const beatRef = useRef<() => void>(() => {})
  const genRef = useRef(0)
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

  useEffect(() => {
    if (!code) return
    let cancelled = false
    fetch(`/api/rooms/${code}`)
      .then(async (res) => {
        if (!res.ok) throw new Error('Room not found')
        return res.json() as Promise<RoomInfo>
      })
      .then((data) => {
        if (!cancelled) setRoom(data)
      })
      .catch(() => {
        if (!cancelled) setRoomError('This call link is not valid.')
      })
    void registerOnce(code).then((id) => {
      if (!cancelled && id) setDeviceId(id)
    })
    return () => {
      cancelled = true
    }
  }, [code])

  useEffect(() => {
    if (!notice) return
    const timer = window.setTimeout(() => setNotice(null), 6000)
    return () => window.clearTimeout(timer)
  }, [notice])

  useEffect(() => {
    let cancelled = false
    const run = async () => {
      if (phase === 'incoming') {
        const result = await startIncomingRing()
        if (!cancelled) setRingBlocked(result === 'blocked')
        return
      }
      if (phase === 'calling') {
        const result = await startRingback()
        if (!cancelled) setRingBlocked(result === 'blocked')
        return
      }
      stopCallTone()
      if (!cancelled) setRingBlocked(false)
    }
    void run()
    return () => {
      cancelled = true
      stopCallTone()
    }
  }, [phase])

  useEffect(() => {
    if (!room || !deviceId) return
    let stop = false
    const beat = () => {
      const state = phaseRef.current === 'active' ? 'incall' : 'online'
      void fetch('/api/presence', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          deviceId,
          roomId: room.id,
          state,
          name: nameRef.current,
        }),
      })
    }
    const pull = async () => {
      try {
        const res = await fetch(`/api/rooms/${room.code}/presence?deviceId=${encodeURIComponent(deviceId)}`)
        if (!res.ok) return
        const data = (await res.json()) as { peers?: PeerPresence[] }
        if (!stop) setPeers(data.peers || [])
      } catch {
        /* presence is advisory */
      }
    }
    beatRef.current = beat
    beat()
    void pull()
    const heartbeat = window.setInterval(beat, 8000)
    const poll = window.setInterval(() => void pull(), 5000)
    const markOffline = () => {
      const body = JSON.stringify({
        deviceId,
        roomId: room.id,
        state: 'offline',
        name: nameRef.current,
      })
      if (navigator.sendBeacon) {
        navigator.sendBeacon('/api/presence', new Blob([body], { type: 'application/json' }))
      }
    }
    window.addEventListener('pagehide', markOffline)
    return () => {
      stop = true
      window.clearInterval(heartbeat)
      window.clearInterval(poll)
      window.removeEventListener('pagehide', markOffline)
      markOffline()
    }
  }, [room, deviceId])

  useEffect(() => {
    if (!room || !deviceId) return
    beatRef.current()
  }, [displayName, room, deviceId])

  useEffect(() => {
    if (!room || !deviceId || phase !== 'idle') return
    let stop = false
    const poll = window.setInterval(async () => {
      if (phaseRef.current !== 'idle') return
      try {
        const res = await fetch(`/api/rooms/${room.id}/incoming`)
        if (!res.ok) return
        const data = (await res.json()) as {
          callId?: string
          status?: string
          callerDeviceId?: string
          callerName?: string
        }
        if (stop || phaseRef.current !== 'idle') return
        if (data.status === 'ringing' && data.callId && data.callerDeviceId !== deviceId) {
          setCallerName(data.callerName || '')
          setCallId(data.callId)
          setPhase('incoming')
        }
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
        const res = await fetch(`/api/calls/${callId}`)
        if (!res.ok) return
        const data = (await res.json()) as { status?: string }
        if (stop || !data.status) return
        if (phaseRef.current === 'calling' && data.status === 'accepted') {
          void goActive()
          return
        }
        if (TERMINAL.includes(data.status) && phaseRef.current !== 'idle') {
          const selfEnded = phaseRef.current === 'active' && data.status === 'ended'
          void leave('none', selfEnded ? 'Call ended' : statusLabel(data.status))
        }
      } catch {
        /* keep polling */
      }
    }, 1200)
    return () => {
      stop = true
      window.clearInterval(poll)
    }
  }, [callId, phase])

  useEffect(() => {
    const handler = (event: MessageEvent) => {
      const data = event.data as { type?: string; callId?: string; callerName?: string } | null
      if (!data || data.type !== 'incoming-call' || !data.callId) return
      if (phaseRef.current !== 'idle') return
      setCallerName(data.callerName || '')
      setCallId(data.callId)
      setPhase('incoming')
    }
    navigator.serviceWorker?.addEventListener('message', handler)
    return () => navigator.serviceWorker?.removeEventListener('message', handler)
  }, [])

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
      stopCallTone()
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
    stopCallTone()
    phaseRef.current = 'active'
    setPhase('active')
    setMuted(false)
    beatRef.current()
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
      beatRef.current()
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
    stopCallTone()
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
    beatRef.current()
    if (id && action !== 'none') {
      await fetch(`/api/calls/${id}/${action}`, { method: 'POST' }).catch(() => {})
    }
    if (message) setNotice({ tone: action === 'none' && message === 'Connection lost' ? 'error' : 'info', text: message })
  }

  async function startCall() {
    if (!deviceId || !room || starting) return
    unlockCallAudio()
    setStarting(true)
    setNotice(null)
    try {
      const res = await fetch('/api/calls', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          roomId: room.id,
          callerDeviceId: deviceId,
          callerName: nameRef.current || 'Guest',
        }),
      })
      if (!res.ok) throw new Error('Could not start the call')
      const data = (await res.json()) as { callId?: string }
      if (!data.callId) throw new Error('Could not start the call')
      setCallId(data.callId)
      setPhase('calling')
    } catch (err) {
      setNotice({ tone: 'error', text: err instanceof Error ? err.message : 'Could not start the call' })
    } finally {
      setStarting(false)
    }
  }

  async function acceptIncoming() {
    unlockCallAudio()
    stopCallTone()
    const res = await fetch(`/api/calls/${callIdRef.current}/accept`, { method: 'POST' })
    if (!res.ok) {
      setNotice({ tone: 'error', text: 'Could not accept the call' })
      return
    }
    await goActive()
  }

  async function enableSound() {
    unlockCallAudio()
    const result = phaseRef.current === 'calling' ? await startRingback() : await startIncomingRing()
    setRingBlocked(result === 'blocked')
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

  const summary: PresenceSummary = summarizePeers(peers)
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
    <div className={`call-screen phase-${phase}`}>
      {notice && <div className={`banner ${notice.tone}`}>{notice.text}</div>}

      {phase === 'idle' && (
        <div className="stage">
          <p className="eyebrow">Room {code}</p>
          <Avatar name={summary.name || displayName || 'Call'} large />
          <h1>{presenceLabel(summary)}</h1>
          <p className={`presence presence-${summary.status}`}>{presenceDetail(summary.status)}</p>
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
          {ringBlocked && (
            <button className="text-button" onClick={() => void enableSound()}>
              Tap to hear ringback
            </button>
          )}
          <div className="dock dock-single">
            <button className="round end" onClick={() => void leave('cancel', 'Call cancelled')}>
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
          {ringBlocked && (
            <button className="text-button" onClick={() => void enableSound()}>
              Tap to hear the ringtone
            </button>
          )}
          <div className="dock">
            <button className="round end" onClick={() => void leave('reject', 'Call declined')}>
              <EndIcon />
              <span>Decline</span>
            </button>
            <button className="round accept" onClick={() => void acceptIncoming()}>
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
            <button className="round end" onClick={() => void leave('end', 'Call ended')}>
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
    const res = await fetch('/api/devices', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        deviceId: storedId || undefined,
        roomId: code,
        name: displayName,
        subscription,
      }),
    })
    const data = (await res.json()) as { deviceId?: string }
    if (data.deviceId) {
      localStorage.setItem(storageKey, data.deviceId)
      return data.deviceId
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
