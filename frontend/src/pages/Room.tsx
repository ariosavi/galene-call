import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import {
  captureLocalMedia,
  connectGalene,
  galeneUsername,
  type GaleneCall,
  type GaleneEvent,
} from '../lib/galeneSession'
import { useRingtone } from '../alerting/useRingtone'
import { useVibration } from '../alerting/useVibration'
import { DEVICE_ID_KEY, DEVICE_TOKEN_KEY, USER_ID_KEY, apiAuthHeaders, readUserId } from '../call/auth'
import { CallUnavailableError, getCall, parseCreatedCallId, parseIncomingPoll, postCallAction } from '../call/callApi'
import { isLocalCaller } from '../call/localDevice'
import { viewForCall } from '../call/callState'
import { usePresence } from '../presence/usePresence'
import { useClientPush } from '../push/useClientPush'
import { claimAutoCall, readAutoCall } from '../callNavigation'
import CallExperience from '../components/CallExperience'
import type { ConnectionState } from '../components/VideoStage'
import type { Presence } from '../components/PresenceBadge'
import EndedScreen from '../components/EndedScreen'
import JoinCallPrompt from '../components/JoinCallPrompt'
import { callPathFromRoom } from '../contacts/model'
import { useContactTitle } from '../hooks/useContacts'

type Phase = 'idle' | 'calling' | 'incoming' | 'active' | 'ended'
type LeaveAction = 'cancel' | 'reject' | 'end' | 'none'
type LeaveScreen = 'idle' | 'ended'

interface RoomInfo {
  id: string
  code: string
  name: string | null
  url: string
  galeneGroup: string
}

interface Notice {
  tone: 'info' | 'error'
  text: string
}

interface EndedNotice {
  notice: string
  tone: 'ended' | 'error'
}

const TERMINAL = ['rejected', 'cancelled', 'missed', 'failed', 'ended']

export default function Room() {
  const { code: codeParam, roomId: roomIdParam } = useParams()
  const code = codeParam ?? roomIdParam
  const navigate = useNavigate()
  const location = useLocation()
  const [searchParams] = useSearchParams()
  const callFromUrl = searchParams.get('call') ?? ''
  const autoCall = readAutoCall(location.state)
  const [room, setRoom] = useState<RoomInfo | null>(null)
  const [roomError, setRoomError] = useState('')
  const [deviceId, setDeviceId] = useState('')
  const [userId, setUserId] = useState(readUserId)
  const displayName = localStorage.getItem('displayName') || ''
  const [phase, setPhase] = useState<Phase>('idle')
  const [callId, setCallId] = useState('')
  const [callerName, setCallerName] = useState('')
  const [notice, setNotice] = useState<Notice | null>(null)
  const [ended, setEnded] = useState<EndedNotice | null>(null)
  const [muted, setMuted] = useState(false)
  const [cameraOn, setCameraOn] = useState(true)
  const [cameraBusy, setCameraBusy] = useState(false)
  const [mediaState, setMediaState] = useState('idle')
  const [localStream, setLocalStream] = useState<MediaStream | null>(null)
  const [remoteStream, setRemoteStream] = useState<MediaStream | null>(null)
  const [needsTap, setNeedsTap] = useState(false)
  const [starting, setStarting] = useState(false)

  const phaseRef = useRef(phase)
  const callIdRef = useRef(callId)
  const deviceIdRef = useRef(deviceId)
  const nameRef = useRef(displayName)
  const mediaRef = useRef<GaleneCall | null>(null)
  const roomRef = useRef(room)
  const genRef = useRef(0)
  const appliedUrlCall = useRef('')
  const startCallRef = useRef<() => void>(() => {})
  roomRef.current = room
  const localVideoRef = useRef<HTMLVideoElement>(null)
  const remoteVideoRef = useRef<HTMLVideoElement>(null)
  const remoteAudioRef = useRef<HTMLAudioElement>(null)

  const contactTitle = useContactTitle(room?.id, room?.code || code)

  useEffect(() => {
    phaseRef.current = phase
  }, [phase])
  useEffect(() => {
    callIdRef.current = callId
  }, [callId])
  useEffect(() => {
    deviceIdRef.current = deviceId
  }, [deviceId])
  nameRef.current = displayName

  const { peer, refresh: refreshPresence } = usePresence(deviceId, room?.id ?? '', userId)
  useRingtone(phase === 'incoming' ? 'ringtone' : phase === 'calling' ? 'ringback' : null)
  useVibration(phase === 'incoming')

  useEffect(() => {
    if (!code) return
    let cancelled = false
    fetch(`/api/rooms/${code}`, { credentials: 'include', headers: apiAuthHeaders() })
      .then(async (res) => {
        if (!res.ok) throw new Error('not found')
        return res.json() as Promise<RoomInfo & { galene_group?: string; link?: string }>
      })
      .then((data) => {
        if (cancelled) return
        setRoom({
          id: data.id,
          code: data.code ?? data.id,
          name: typeof data.name === 'string' ? data.name : null,
          url: typeof data.url === 'string' ? data.url : typeof data.link === 'string' ? data.link : `/c/${data.code ?? data.id}`,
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
    if (!autoCall.auto || autoCall.nonce === null || !code) return
    if (!deviceId || !room || phase !== 'idle') return
    const nonce = autoCall.nonce
    let cancelled = false
    const timer = window.setTimeout(() => {
      if (cancelled) return
      if (!claimAutoCall(code, nonce)) return
      navigate(codeParam ? `/c/${code}` : `/room/${code}`, { replace: true, state: null })
      startCallRef.current()
    }, 0)
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [autoCall.auto, autoCall.nonce, code, codeParam, deviceId, room, phase, navigate])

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
    if (!callId || phase === 'idle' || phase === 'ended') return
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
        if (TERMINAL.includes(data.state) && phaseRef.current !== 'idle' && phaseRef.current !== 'ended') {
          refreshPresence()
          void leave('none', statusLabel(data.state), 'ended')
        }
      } catch (error) {
        if (stop) return
        if (error instanceof CallUnavailableError && phaseRef.current !== 'idle' && phaseRef.current !== 'ended') {
          void leave('none', error.message, 'ended')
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
        ? 'Missed call'
        : message.type === 'call_cancelled'
          ? 'Call cancelled'
          : 'Call no longer available'
      void leave('none', text, 'ended')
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
          setPhase('ended')
          setCallId('')
          setEnded({ notice: view.notice, tone: 'ended' })
          return
        }
        setEnded(null)
        setCallId(view.callId)
        setPhase(view.kind)
        if (view.kind === 'active') void goActive()
      })
      .catch((error) => {
        if (cancel) return
        appliedUrlCall.current = key
        if (error instanceof CallUnavailableError) {
          setPhase('ended')
          setEnded({ notice: error.message, tone: 'ended' })
        }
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
      void leave('end', 'Call ended', 'ended')
    }
    if (event.type === 'closed' && phaseRef.current === 'active') {
      void leave('none', 'Connection lost', 'ended')
    }
  }, [])

  async function goActive() {
    if (phaseRef.current === 'active' || phaseRef.current === 'idle' || phaseRef.current === 'ended') return
    phaseRef.current = 'active'
    setPhase('active')
    setEnded(null)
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
      if (!group || !id) throw new Error('This call is not ready yet.')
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

  async function leave(action: LeaveAction, message?: string, screen: LeaveScreen = 'idle') {
    if (phaseRef.current === 'idle' || phaseRef.current === 'ended') return
    const next: Phase = screen === 'ended' ? 'ended' : 'idle'
    phaseRef.current = next
    genRef.current += 1
    const id = callIdRef.current
    mediaRef.current?.close()
    mediaRef.current = null
    setLocalStream(null)
    setRemoteStream(null)
    setNeedsTap(false)
    setPhase(next)
    if (next === 'idle') {
      setCallId('')
      setCallerName('')
      setEnded(null)
    }
    setMediaState('idle')
    setMuted(false)
    refreshPresence()
    if (id && action !== 'none') {
      const apiAction = action === 'end' ? 'cancel' : action
      try {
        await postCallAction(id, apiAction)
        refreshPresence()
      } catch (error) {
        if (error instanceof CallUnavailableError && next !== 'ended') {
          setEnded({ notice: error.message, tone: 'ended' })
          phaseRef.current = 'ended'
          setPhase('ended')
        }
      }
    }
    if (next === 'ended' && message) {
      const tone = message === 'Connection lost' || message === 'Call failed' ? 'error' : 'ended'
      setEnded({ notice: message, tone })
    }
  }

  async function startCall() {
    if (!deviceId || !room || starting || phaseRef.current !== 'idle') return
    setStarting(true)
    setNotice(null)
    setEnded(null)
    try {
      const res = await fetch('/api/calls', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json', ...apiAuthHeaders() },
        body: JSON.stringify({ room_id: room.id }),
      })
      if (res.status === 409) {
        setEnded({ notice: 'Call no longer available', tone: 'ended' })
        phaseRef.current = 'ended'
        setPhase('ended')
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

  startCallRef.current = () => { void startCall() }

  async function acceptIncoming() {
    try {
      await postCallAction(callIdRef.current, 'accept')
      refreshPresence()
    } catch (error) {
      if (error instanceof CallUnavailableError) {
        void leave('none', error.message, 'ended')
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

  async function switchCamera() {
    if (!mediaRef.current || cameraBusy) return
    setCameraBusy(true)
    try {
      await mediaRef.current.switchCamera()
      setCameraOn(true)
    } catch (err) {
      setNotice({
        tone: 'error',
        text: err instanceof Error ? err.message : 'Could not switch the camera',
      })
    } finally {
      setCameraBusy(false)
    }
  }

  function dismissEnded() {
    phaseRef.current = 'idle'
    setPhase('idle')
    setEnded(null)
    setCallId('')
    setCallerName('')
    setNotice(null)
  }

  const shownPresence = badgePresence(peer.status)
  const presenceAttr = peer.status === 'in_call' || peer.status === 'online' || peer.status === 'offline'
    ? peer.status
    : 'offline'
  const otherName = callerName || peer.name || contactTitle || 'Call'
  const sharePath = callPathFromRoom(
    room ? { url: room.url } : null,
    codeParam,
    roomIdParam,
  )
  const shareUrl = `${window.location.origin}${sharePath === '/' ? `/c/${code ?? ''}` : sharePath}`
  const localName = displayName.trim() || 'You'

  if (roomError) {
    return (
      <div className="screen screen--center" data-call-status="idle">
        <h1>Galene Call</h1>
        <p className="lede">{roomError}</p>
        <Link to="/" className="text-link">Contacts</Link>
      </div>
    )
  }

  if (!room) {
    return (
      <div className="screen screen--center" data-call-status="idle">
        <p className="lede">Loading…</p>
      </div>
    )
  }

  return (
    <div
      data-call-status={phase === 'ended' ? 'ended' : phase}
      data-call-id={callId}
      data-presence={presenceAttr}
      data-peer-name={peer.name}
    >
      {notice && phase !== 'ended' ? (
        <div className="banner" role="status" data-call-notice={notice.text}>{notice.text}</div>
      ) : null}
      {phase === 'ended' && ended ? (
        <EndedScreen
          title={ended.notice}
          message="You can start another call whenever you are ready."
          notice={ended.notice}
          tone={ended.tone}
          onDone={dismissEnded}
        />
      ) : (
        <>
          <JoinCallPrompt
            key={room.id}
            roomId={room.id}
            code={room.code || code || ''}
            url={sharePath}
            serverName={room.name}
            paused={phase !== 'idle'}
          />
          <CallExperience
            contactName={otherName}
            callerName={callerName || peer.name || contactTitle || 'Someone'}
            presence={shownPresence}
            shareUrl={shareUrl}
            deviceId={deviceId}
            callReady={Boolean(deviceId) && !starting}
            callStatus={phase === 'ended' ? 'idle' : phase}
            muted={muted}
            cameraOn={cameraOn}
            localVideoRef={localVideoRef}
            remoteVideoRef={remoteVideoRef}
            remoteAudioRef={remoteAudioRef}
            needsTap={needsTap}
            onEnableSound={() => void enableSound()}
            onStartCall={() => void startCall()}
            onCancel={() => {
              if (phaseRef.current === 'active') void leave('end', 'Call ended')
              else void leave('cancel', 'Call cancelled')
            }}
            onAccept={() => void acceptIncoming()}
            onDecline={() => void leave('reject', 'Call declined')}
            onToggleMute={() => void toggleMute()}
            onToggleCamera={() => void toggleCamera()}
            onSwitchCamera={() => void switchCamera()}
            connection={phase === 'active' ? connectionFrom(mediaState) : undefined}
            localName={localName}
          />
        </>
      )}
    </div>
  )
}

function badgePresence(status: string): Presence {
  if (status === 'in_call' || status === 'in-call') return 'in-call'
  if (status === 'online') return 'online'
  return 'offline'
}

function connectionFrom(state: string): ConnectionState {
  if (state === 'connected' || state === 'completed') return 'connected'
  if (state === 'disconnected' || state === 'failed') return 'reconnecting'
  return 'connecting'
}

function statusLabel(status: string): string {
  switch (status) {
    case 'rejected':
      return 'Call declined'
    case 'missed':
      return 'Missed call'
    case 'cancelled':
      return 'Call cancelled'
    case 'ended':
      return 'Call ended'
    case 'failed':
      return 'Call failed'
    default:
      return 'Call no longer available'
  }
}

const registration = new Map<string, Promise<string>>()

function registerOnce(code: string): Promise<string> {
  const existing = registration.get(code)
  if (existing) return existing
  const pending = registerDevice(code)
  registration.set(code, pending)
  return pending
}

async function registerDevice(code: string): Promise<string> {
  const storageKey = `galene-device-${code}`
  const storedId = localStorage.getItem(storageKey) || ''
  const displayName = localStorage.getItem('displayName') || 'Guest'
  let subscription: PushSubscription | null = null
  try {
    const reg = await waitForServiceWorker(3000)
    if (reg && 'PushManager' in window) {
      const vapidRes = await fetch('/api/vapid-public', { credentials: 'include' })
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
