import { useEffect, useState, useRef, useCallback } from 'react'
import { useParams } from 'react-router-dom'
import CallExperience from '../components/CallExperience'
import type { Presence } from '../components/PresenceBadge'
import { contactNameForCode } from '../contactStore'

declare global {
  interface Window {
    ServerConnection: any
  }
}

export default function Room() {
  const { code } = useParams()
  const [room, setRoom] = useState<any>(null)
  const [deviceId, setDeviceId] = useState('')
  const [callStatus, setCallStatus] = useState<'idle' | 'calling' | 'incoming' | 'active'>('idle')
  const [callId, setCallId] = useState('')
  const [muted, setMuted] = useState(false)
  const [cameraOn, setCameraOn] = useState(true)
  const localVideoRef = useRef<HTMLVideoElement>(null)
  const remoteVideoRef = useRef<HTMLVideoElement>(null)
  const localStreamRef = useRef<MediaStream | null>(null)
  const scRef = useRef<any>(null)
  const callStatusRef = useRef(callStatus)
  const ringtoneRef = useRef<AudioContext | null>(null)
  const ringIntervalRef = useRef<number | null>(null)

  useEffect(() => {
    callStatusRef.current = callStatus
  }, [callStatus])

  // Ringtone + vibration when incoming
  useEffect(() => {
    if (callStatus === 'incoming') {
      startRingtone()
      if (navigator.vibrate) navigator.vibrate([200, 100, 200, 100, 200])
    } else {
      stopRingtone()
      if (navigator.vibrate) navigator.vibrate(0)
    }
    return () => stopRingtone()
  }, [callStatus])

  function startRingtone() {
    stopRingtone()
    try {
      const ctx = new AudioContext()
      ringtoneRef.current = ctx
      const playTone = () => {
        if (!ringtoneRef.current) return
        const osc = ringtoneRef.current.createOscillator()
        const gain = ringtoneRef.current.createGain()
        osc.type = 'sine'
        osc.frequency.setValueAtTime(800, ringtoneRef.current.currentTime)
        gain.gain.setValueAtTime(0.3, ringtoneRef.current.currentTime)
        gain.gain.exponentialRampToValueAtTime(0.01, ringtoneRef.current.currentTime + 0.4)
        osc.connect(gain)
        gain.connect(ringtoneRef.current.destination)
        osc.start()
        osc.stop(ringtoneRef.current.currentTime + 0.4)
      }
      playTone()
      ringIntervalRef.current = window.setInterval(playTone, 1200)
    } catch (e) {
      console.warn('Ringtone failed', e)
    }
  }

  function stopRingtone() {
    if (ringIntervalRef.current) {
      clearInterval(ringIntervalRef.current)
      ringIntervalRef.current = null
    }
    if (ringtoneRef.current) {
      ringtoneRef.current.close().catch(() => {})
      ringtoneRef.current = null
    }
  }

  useEffect(() => {
    if (!code) return
    fetch(`/api/rooms/${code}`)
      .then(r => r.json())
      .then(setRoom)
      .catch(() => alert('Room not found'))
    registerDevice()

    const script = document.createElement('script')
    script.src = '/protocol.js'
    script.async = true
    document.body.appendChild(script)
    return () => {
      if (script.parentNode) script.parentNode.removeChild(script)
    }
  }, [code])

  useEffect(() => {
    if (!room?.id || !deviceId || callStatus !== 'idle') return
    const iv = setInterval(async () => {
      if (callStatusRef.current !== 'idle') return
      try {
        const res = await fetch(`/api/rooms/${room.id}/incoming`)
        if (!res.ok) return
        const data = await res.json()
        if (data.callId && data.status === 'ringing') {
          setCallId(data.callId)
          setCallStatus('incoming')
        }
      } catch {}
    }, 2000)
    return () => clearInterval(iv)
  }, [room, deviceId, callStatus])

  const registerDevice = useCallback(async () => {
    if (!code) return
    const storageKey = `galene-device-${code}`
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
          roomId: code,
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
  }, [code])

  async function startCall() {
    if (!deviceId || !room) {
      alert('Device not registered. Refresh the page.')
      return
    }
    const res = await fetch('/api/calls', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ roomId: room.id, callerDeviceId: deviceId }),
    })
    const data = await res.json()
    setCallId(data.callId)
    setCallStatus('calling')
    pollStatus(data.callId)
  }

  function pollStatus(id: string) {
    const iv = setInterval(async () => {
      try {
        const res = await fetch(`/api/calls/${id}`)
        const data = await res.json()
        if (data.status === 'accepted') {
          clearInterval(iv)
          setCallStatus('active')
          startMedia()
        } else if (['rejected', 'cancelled', 'missed', 'failed'].includes(data.status)) {
          clearInterval(iv)
          setCallStatus('idle')
          setCallId('')
          alert(`Call ${data.status}`)
        }
      } catch {}
    }, 1500)
  }

  async function startMedia() {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: true,
        video: { width: { ideal: 1280 }, height: { ideal: 720 } },
      })
      localStreamRef.current = stream
      if (localVideoRef.current) localVideoRef.current.srcObject = stream
      await connectToGalene(stream)
    } catch (e) {
      console.error(e)
      alert('Could not access camera/microphone')
    }
  }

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
    stopRingtone()
    if (callId) fetch(`/api/calls/${callId}/cancel`, { method: 'POST' })
    localStreamRef.current?.getTracks().forEach(t => t.stop())
    scRef.current?.close()
    setCallStatus('idle')
    setCallId('')
  }

  useEffect(() => {
    const handler = (e: MessageEvent) => {
      if (e.data?.type === 'incoming-call') {
        setCallId(e.data.callId)
        setCallStatus('incoming')
      }
    }
    navigator.serviceWorker?.addEventListener('message', handler)
    return () => navigator.serviceWorker?.removeEventListener('message', handler)
  }, [])

  async function acceptIncoming() {
    stopRingtone()
    await fetch(`/api/calls/${callId}/accept`, { method: 'POST' })
    setCallStatus('active')
    startMedia()
  }

  async function rejectIncoming() {
    stopRingtone()
    await fetch(`/api/calls/${callId}/reject`, { method: 'POST' })
    setCallStatus('idle')
    setCallId('')
  }

  const savedName = code ? contactNameForCode(code) : null
  const contactName = savedName || 'Contact'
  // Display only. Presence fetching stays in the presence layer; until it
  // supplies a value, an active call shows In call and everything else Offline.
  const presence: Presence = callStatus === 'active' ? 'in-call' : 'offline'

  if (!room) {
    return (
      <div className="screen screen--center">
        <p className="eyebrow">Loading…</p>
      </div>
    )
  }

  return (
    <CallExperience
      contactName={contactName}
      callerName={savedName || 'Someone'}
      presence={presence}
      shareUrl={`${window.location.origin}/c/${code}`}
      deviceId={deviceId}
      callReady={Boolean(deviceId)}
      callStatus={callStatus}
      muted={muted}
      cameraOn={cameraOn}
      localVideoRef={localVideoRef}
      remoteVideoRef={remoteVideoRef}
      onStartCall={startCall}
      onCancel={endCall}
      onAccept={acceptIncoming}
      onDecline={rejectIncoming}
      onToggleMute={toggleMute}
      onToggleCamera={toggleCamera}
    />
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
