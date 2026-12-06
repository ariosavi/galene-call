import { useEffect, useState, useRef, useCallback } from 'react'
import { useParams, useSearchParams } from 'react-router-dom'
import { useRingtone } from '../alerting/useRingtone'
import { useVibration } from '../alerting/useVibration'
import { CallUnavailableError, getCall, parseCreatedCallId, parseIncomingPoll, postCallAction } from '../call/callApi'
import { deviceStorageKey } from '../call/localDevice'
import { noticeForTerminalState, viewForCall } from '../call/callState'
import { usePresence } from '../presence/usePresence'
import { useClientPush } from '../push/useClientPush'
import type { ClientMessage } from '../push/payload'

declare global {
  interface Window {
    ServerConnection: any
  }
}

export default function Room() {
  const { code, roomId: roomIdParam } = useParams()
  const roomKey = code ?? roomIdParam ?? ''
  const [searchParams] = useSearchParams()
  const callFromUrl = searchParams.get('call') ?? ''
  const [room, setRoom] = useState<any>(null)
  const [deviceId, setDeviceId] = useState('')
  const [callStatus, setCallStatus] = useState<'idle' | 'calling' | 'incoming' | 'active'>('idle')
  const [callId, setCallId] = useState('')
  const [notice, setNotice] = useState('')
  const [muted, setMuted] = useState(false)
  const [cameraOn, setCameraOn] = useState(true)
  const localVideoRef = useRef<HTMLVideoElement>(null)
  const remoteVideoRef = useRef<HTMLVideoElement>(null)
  const localStreamRef = useRef<MediaStream | null>(null)
  const scRef = useRef<any>(null)
  const callStatusRef = useRef(callStatus)
  const callIdRef = useRef(callId)
  const roomRef = useRef(room)
  const deviceIdRef = useRef(deviceId)
  const mediaStartedRef = useRef(false)
  const appliedUrlCall = useRef('')
  const startMediaRef = useRef<() => Promise<void>>(async () => {})
  callStatusRef.current = callStatus
  callIdRef.current = callId
  roomRef.current = room
  deviceIdRef.current = deviceId

  const peer = usePresence(deviceId, room?.id ?? '', callStatus === 'active')
  useRingtone(callStatus === 'incoming' ? 'ringtone' : callStatus === 'calling' ? 'ringback' : null)
  useVibration(callStatus === 'incoming')

  useClientPush(message => {
    onPushMessage(message)
  })

  function onPushMessage(message: ClientMessage) {
    const current = roomRef.current
    const key = current?.id || current?.code || roomKey
    if (message.room_id && key && message.room_id !== current?.id && message.room_id !== current?.code && message.room_id !== roomKey) {
      return
    }
    if (message.type === 'incoming_call') {
      if (message.caller.id && message.caller.id === deviceIdRef.current) return
      setNotice('')
      setCallId(message.call_id)
      setCallStatus('incoming')
      return
    }
    if (message.type === 'call_accepted') {
      if (callIdRef.current && callIdRef.current !== message.call_id) return
      setNotice('')
      setCallId(message.call_id)
      setCallStatus('active')
      void startMediaRef.current()
      return
    }
    if (message.type === 'call_cancelled' || message.type === 'call_missed' || message.type === 'call_unavailable') {
      if (!callIdRef.current || (message.call_id && callIdRef.current !== message.call_id)) return
      setCallStatus('idle')
      setCallId('')
      if (message.type === 'call_missed') setNotice('Missed call')
      else if (message.type === 'call_cancelled') setNotice('Call cancelled')
      else setNotice('Call no longer available')
    }
  }

  useEffect(() => {
    if (!roomKey) return
    fetch(`/api/rooms/${roomKey}`)
      .then(r => {
        if (!r.ok) throw new Error('not found')
        return r.json()
      })
      .then(data => {
        setRoom({
          id: data.id,
          code: data.code ?? data.id,
          galeneGroup: data.galeneGroup ?? data.galene_group,
        })
      })
      .catch(() => alert('Room not found'))
    registerDevice()

    const script = document.createElement('script')
    script.src = '/protocol.js'
    script.async = true
    document.body.appendChild(script)
    return () => {
      if (script.parentNode) script.parentNode.removeChild(script)
    }
  }, [roomKey])

  useEffect(() => {
    if (!room?.id || !deviceId || callStatus !== 'idle') return
    const iv = setInterval(async () => {
      if (callStatusRef.current !== 'idle') return
      try {
        const res = await fetch(`/api/rooms/${room.id}/incoming`)
        if (!res.ok) return
        const incoming = parseIncomingPoll(await res.json())
        if (incoming) {
          setCallId(incoming.callId)
          setCallStatus('incoming')
          setNotice('')
        }
      } catch {
        /* polling is a fallback when push is unavailable */
      }
    }, 2000)
    return () => clearInterval(iv)
  }, [room, deviceId, callStatus])

  useEffect(() => {
    if (!callFromUrl || !room?.id || !deviceId) return
    if (appliedUrlCall.current === callFromUrl) return
    let cancel = false
    getCall(callFromUrl)
      .then(call => {
        if (cancel) return
        appliedUrlCall.current = callFromUrl
        const view = viewForCall(call, deviceId)
        if (view.kind === 'ended') {
          setCallStatus('idle')
          setCallId('')
          setNotice(view.notice)
          return
        }
        setNotice('')
        setCallId(view.callId)
        setCallStatus(view.kind)
        if (view.kind === 'active') void startMediaRef.current()
      })
      .catch(error => {
        if (cancel) return
        appliedUrlCall.current = callFromUrl
        if (error instanceof CallUnavailableError) setNotice(error.message)
      })
    return () => {
      cancel = true
    }
  }, [callFromUrl, room, deviceId])

  useEffect(() => {
    if (!callId || (callStatus !== 'calling' && callStatus !== 'incoming')) return
    let stopped = false
    const timer = window.setInterval(() => {
      getCall(callId)
        .then(call => {
          if (stopped) return
          if (call.state === 'accepted') {
            if (callStatusRef.current === 'calling' || callStatusRef.current === 'incoming') {
              setCallStatus('active')
              void startMediaRef.current()
            }
            return
          }
          if (call.state !== 'ringing') {
            setCallStatus('idle')
            setCallId('')
            setNotice(noticeForTerminalState(call.state))
          }
        })
        .catch(error => {
          if (stopped) return
          if (error instanceof CallUnavailableError) {
            setCallStatus('idle')
            setCallId('')
            setNotice(error.message)
          }
        })
    }, 1500)
    return () => {
      stopped = true
      window.clearInterval(timer)
    }
  }, [callId, callStatus])

  const registerDevice = useCallback(async () => {
    if (!roomKey) return
    const storageKey = deviceStorageKey(roomKey)
    let storedId = localStorage.getItem(storageKey)

    try {
      const reg = await navigator.serviceWorker?.ready
      let sub: PushSubscription | null = null
      if (reg && 'PushManager' in window) {
        const vapidRes = await fetch('/api/vapid-public')
        const { publicKey } = await vapidRes.json()
        if (publicKey) {
          sub = await reg.pushManager.getSubscription()
          if (!sub) {
            try {
              sub = await reg.pushManager.subscribe({
                userVisibleOnly: true,
                applicationServerKey: urlBase64ToUint8Array(publicKey),
              })
            } catch (e) {
              console.warn('Push subscribe failed', e)
            }
          }
        }
      }

      const res = await fetch('/api/devices', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          deviceId: storedId || undefined,
          roomId: roomKey,
          name: localStorage.getItem('displayName') || 'User',
          subscription: sub || null,
        }),
      })
      const data = await res.json()
      const newId = data.deviceId
      if (newId) {
        localStorage.setItem(storageKey, newId)
        setDeviceId(newId)
      }
    } catch (e) {
      console.warn('Device registration failed', e)
      if (!storedId) {
        storedId = 'local-' + Date.now()
        localStorage.setItem(storageKey, storedId)
      }
      setDeviceId(storedId)
    }
  }, [roomKey])

  async function startCall() {
    if (!deviceId || !room) {
      alert('Device not registered. Refresh the page.')
      return
    }
    setNotice('')
    try {
      const res = await fetch('/api/calls', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ roomId: room.id, callerDeviceId: deviceId }),
      })
      if (!res.ok) {
        setNotice('Could not start the call')
        return
      }
      setCallId(parseCreatedCallId(await res.json()))
      setCallStatus('calling')
    } catch {
      setNotice('Could not start the call')
    }
  }

  async function startMedia() {
    // One connection per call. The ?call= loader and the status poll can both
    // observe "accepted"; without this they would each call connectToGalene.
    if (mediaStartedRef.current) return
    mediaStartedRef.current = true
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: true,
        video: { width: { ideal: 1280 }, height: { ideal: 720 } },
      })
      localStreamRef.current = stream
      if (localVideoRef.current) localVideoRef.current.srcObject = stream
      await connectToGalene(stream)
    } catch (e) {
      mediaStartedRef.current = false
      console.error(e)
      alert('Could not access camera/microphone')
    }
  }
  startMediaRef.current = startMedia

  async function connectToGalene(stream: MediaStream) {
    if (!window.ServerConnection || !room) {
      console.error('Galene protocol not loaded')
      return
    }
    const group = room.galeneGroup

    const wsProto = window.location.protocol === 'https:' ? 'wss:' : 'ws:'
    const endpoint = `${wsProto}//${window.location.host}/galene/ws`

    const sc = new window.ServerConnection()
    scRef.current = sc

    sc.onconnected = () => {
      console.log('Galene connected, joining', group)
      sc.join(group, 'join', 'user-' + (deviceId || 'anon').slice(0, 8), '')
    }

    sc.onjoined = (kind: string) => {
      console.log('onjoined', kind)
      if (kind === 'join') {
        sc.request({ '': ['audio', 'video'] })
        const up = sc.newUpStream()
        up.label = 'camera'
        stream.getTracks().forEach(track => {
          try {
            up.pc.addTrack(track, stream)
            console.log('Added track', track.kind)
          } catch (err) {
            console.error('addTrack failed', err)
          }
        })
      }
    }

    sc.ondownstream = (streamObj: any) => {
      console.log('ondownstream received, label=', streamObj.label)
      streamObj.ondowntrack = (_track: MediaStreamTrack, remoteStream: MediaStream) => {
        console.log('ondowntrack', _track?.kind)
        if (remoteVideoRef.current && remoteStream) {
          remoteVideoRef.current.srcObject = remoteStream
        }
      }
    }

    sc.onclose = () => console.log('Galene closed')
    sc.onerror = (err: any) => console.error('Galene error', err)

    console.log('Connecting to', endpoint)
    sc.connect(endpoint)
  }

  function toggleMute() {
    const tracks = localStreamRef.current?.getAudioTracks() || []
    const next = !muted
    tracks.forEach(t => (t.enabled = !next))
    setMuted(next)
  }

  function toggleCamera() {
    const tracks = localStreamRef.current?.getVideoTracks() || []
    const next = !cameraOn
    tracks.forEach(t => (t.enabled = next))
    setCameraOn(next)
  }

  function endCall() {
    const id = callId
    const status = callStatus
    mediaStartedRef.current = false
    localStreamRef.current?.getTracks().forEach(t => t.stop())
    scRef.current?.close()
    setCallStatus('idle')
    setCallId('')
    if (id && (status === 'calling' || status === 'active')) {
      postCallAction(id, 'cancel').catch(error => {
        if (error instanceof CallUnavailableError) {
          setNotice(error.message)
          return
        }
        console.warn('cancel failed', error)
      })
    }
  }

  async function acceptIncoming() {
    const id = callId
    if (!id) return
    try {
      await postCallAction(id, 'accept')
      setNotice('')
      setCallStatus('active')
      await startMedia()
    } catch (error) {
      if (error instanceof CallUnavailableError) {
        setCallStatus('idle')
        setCallId('')
        setNotice(error.message)
        return
      }
      setNotice('Could not accept the call')
    }
  }

  async function rejectIncoming() {
    const id = callId
    if (!id) return
    let unavailable: string | null = null
    try {
      await postCallAction(id, 'reject')
    } catch (error) {
      if (error instanceof CallUnavailableError) {
        unavailable = error.message
      } else {
        setNotice('Could not decline the call')
        return
      }
    }
    setCallStatus('idle')
    setCallId('')
    setNotice(unavailable ?? '')
  }

  if (!room) return <div className="container">Loading room...</div>

  const shareCode = room.code || roomKey

  return (
    <div className="container" data-call-status={callStatus} data-call-id={callId}>
      <h1>Room {shareCode}</h1>
      <p>Share this link: <strong>{window.location.origin}/c/{shareCode}</strong></p>
      <p style={{ fontSize: '0.8rem', color: '#94a3b8' }}>
        Device: {deviceId || 'registering...'}
        <span className="peer-status" role="status" data-presence={peer.status} data-peer-name={peer.name}>
          {peer.status === 'unknown' ? '' : ` · ${peer.name ? `${peer.name} ` : ''}${peer.label}`}
        </span>
      </p>
      {notice && <p className="call-notice" role="status" data-call-notice={notice}>{notice}</p>}

      {callStatus === 'idle' && (
        <button onClick={startCall} disabled={!deviceId} style={{ fontSize: '1.3rem', padding: '1rem 2.5rem', marginTop: '1rem' }}>
          Call
        </button>
      )}

      {callStatus === 'calling' && (
        <div>
          <p className="status-text calling">Calling…</p>
          <button className="danger" data-action="cancel" onClick={endCall}>Cancel</button>
        </div>
      )}

      {callStatus === 'incoming' && (
        <div>
          <p className="status-text incoming">Incoming Call</p>
          <div className="controls">
            <button className="success" data-action="accept" onClick={acceptIncoming}>Accept</button>
            <button className="danger" data-action="decline" onClick={rejectIncoming}>Reject</button>
          </div>
        </div>
      )}

      {callStatus === 'active' && (
        <div>
          <div className="video-grid">
            <div className="video-box">
              <video ref={localVideoRef} autoPlay muted playsInline />
              <span className="video-label">You</span>
            </div>
            <div className="video-box">
              <video ref={remoteVideoRef} autoPlay playsInline />
              <span className="video-label">Remote</span>
            </div>
          </div>
          <div className="controls">
            <button className="secondary" onClick={toggleMute}>{muted ? 'Unmute' : 'Mute'}</button>
            <button className="secondary" onClick={toggleCamera}>{cameraOn ? 'Camera Off' : 'Camera On'}</button>
            <button className="danger" data-action="hangup" onClick={endCall}>End Call</button>
          </div>
        </div>
      )}
    </div>
  )
}

function urlBase64ToUint8Array(base64String: string) {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4)
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/')
  const rawData = window.atob(base64)
  const outputArray = new Uint8Array(rawData.length)
  for (let i = 0; i < rawData.length; ++i) outputArray[i] = rawData.charCodeAt(i)
  return outputArray
}
