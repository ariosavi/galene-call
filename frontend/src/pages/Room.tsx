import { useEffect, useState, useRef, useCallback } from 'react'
import { useParams } from 'react-router-dom'

const GALENE_BASE = import.meta.env.VITE_GALENE_URL || 'https://localhost:8443'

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

  useEffect(() => {
    if (!code) return
    fetch(`/api/rooms/${code}`)
      .then(r => r.json())
      .then(setRoom)
      .catch(() => alert('Room not found'))
    registerDevice()
  }, [code])

  const registerDevice = useCallback(async () => {
    if (!('serviceWorker' in navigator) || !('PushManager' in window)) {
      console.warn('Push not supported')
      return
    }
    try {
      const reg = await navigator.serviceWorker.ready
      const vapidRes = await fetch('/api/vapid-public')
      const { publicKey } = await vapidRes.json()
      if (!publicKey) {
        console.warn('No VAPID public key')
        return
      }
      let sub = await reg.pushManager.getSubscription()
      if (!sub) {
        sub = await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(publicKey),
        })
      }
      const res = await fetch('/api/devices', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          roomId: code,
          name: localStorage.getItem('displayName') || 'User',
          subscription: sub,
        }),
      })
      const data = await res.json()
      setDeviceId(data.deviceId)
      console.log('Device registered', data.deviceId)
    } catch (e) {
      console.warn('Push registration failed', e)
    }
  }, [code])

  async function startCall() {
    if (!deviceId || !room) {
      alert('Device not registered yet. Refresh the page.')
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
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: true })
      localStreamRef.current = stream
      if (localVideoRef.current) localVideoRef.current.srcObject = stream
      connectToGalene()
    } catch (e) {
      alert('Could not access camera/microphone')
    }
  }

  function connectToGalene() {
    console.log('Connecting to Galene group:', room?.galeneGroup, 'at', GALENE_BASE)
  }

  function toggleMute() {
    const tracks = localStreamRef.current?.getAudioTracks() || []
    tracks.forEach(t => (t.enabled = muted))
    setMuted(!muted)
  }

  function toggleCamera() {
    const tracks = localStreamRef.current?.getVideoTracks() || []
    tracks.forEach(t => (t.enabled = !cameraOn))
    setCameraOn(!cameraOn)
  }

  function endCall() {
    if (callId) fetch(`/api/calls/${callId}/cancel`, { method: 'POST' })
    localStreamRef.current?.getTracks().forEach(t => t.stop())
    setCallStatus('idle')
    setCallId('')
  }

  useEffect(() => {
    const handler = (e: MessageEvent) => {
      console.log('SW message', e.data)
      if (e.data?.type === 'incoming-call') {
        setCallId(e.data.callId)
        setCallStatus('incoming')
      }
    }
    navigator.serviceWorker?.addEventListener('message', handler)
    return () => navigator.serviceWorker?.removeEventListener('message', handler)
  }, [])

  async function acceptIncoming() {
    await fetch(`/api/calls/${callId}/accept`, { method: 'POST' })
    setCallStatus('active')
    startMedia()
  }

  async function rejectIncoming() {
    await fetch(`/api/calls/${callId}/reject`, { method: 'POST' })
    setCallStatus('idle')
    setCallId('')
  }

  if (!room) return <div className="container">Loading room...</div>

  return (
    <div className="container">
      <h1>Room {code}</h1>
      <p>Share this link: <strong>{window.location.origin}/c/{code}</strong></p>
      <p style={{ fontSize: '0.8rem', color: '#888' }}>Device: {deviceId || 'registering...'}</p>

      {callStatus === 'idle' && <button onClick={startCall} disabled={!deviceId}>Call</button>}

      {callStatus === 'calling' && (
        <div>
          <p>Calling…</p>
          <button className="danger" onClick={endCall}>Cancel</button>
        </div>
      )}

      {callStatus === 'incoming' && (
        <div>
          <p>Incoming call</p>
          <button onClick={acceptIncoming}>Accept</button>
          <button className="danger" onClick={rejectIncoming}>Reject</button>
        </div>
      )}

      {callStatus === 'active' && (
        <div>
          <div className="video-container">
            <video ref={localVideoRef} autoPlay muted playsInline />
            <video ref={remoteVideoRef} autoPlay playsInline />
          </div>
          <div style={{ marginTop: '1rem', display: 'flex', gap: '0.5rem', justifyContent: 'center' }}>
            <button className="secondary" onClick={toggleMute}>{muted ? 'Unmute' : 'Mute'}</button>
            <button className="secondary" onClick={toggleCamera}>{cameraOn ? 'Camera Off' : 'Camera On'}</button>
            <button className="danger" onClick={endCall}>End Call</button>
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
