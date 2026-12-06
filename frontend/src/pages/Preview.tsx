import { useEffect, useRef, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import CallControls from '../components/CallControls'
import CallingScreen from '../components/CallingScreen'
import ContactsHome from '../components/ContactsHome'
import EndedScreen from '../components/EndedScreen'
import IncomingCallScreen from '../components/IncomingCallScreen'
import { contactNameError, normalizeContactName } from '../components/NewContactForm'
import type { ContactListItem } from '../components/ContactsList'
import StartCallScreen from '../components/StartCallScreen'
import VideoStage from '../components/VideoStage'

const SAMPLE: ContactListItem[] = [
  { id: 'alex', name: 'Alex Rivera', presence: 'online' },
  { id: 'sam', name: 'Sam Okonkwo', presence: 'in-call' },
  { id: 'mina', name: 'Mina Cho', presence: 'offline' },
]

const STATES: { id: string; label: string }[] = [
  { id: 'home-empty', label: 'Home, no contacts' },
  { id: 'home', label: 'Contacts' },
  { id: 'home-error', label: 'New contact validation' },
  { id: 'home-failed', label: 'New contact error' },
  { id: 'idle', label: 'Idle' },
  { id: 'calling', label: 'Calling' },
  { id: 'incoming', label: 'Incoming' },
  { id: 'active', label: 'Active call' },
  { id: 'audio', label: 'Camera off' },
  { id: 'ended', label: 'Ended' },
  { id: 'error', label: 'Error' },
]

function paintFrame(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  colors: [string, string],
  tick: number,
) {
  const gradient = ctx.createLinearGradient(0, 0, width, height)
  gradient.addColorStop(0, colors[0])
  gradient.addColorStop(1, colors[1])
  ctx.fillStyle = gradient
  ctx.fillRect(0, 0, width, height)

  const bob = Math.sin(tick / 24) * 8
  ctx.fillStyle = 'rgba(255,255,255,0.14)'
  ctx.beginPath()
  ctx.arc(width * 0.5, height * 0.42 + bob, Math.min(width, height) * 0.16, 0, Math.PI * 2)
  ctx.fill()
  ctx.fillStyle = 'rgba(255,255,255,0.1)'
  ctx.beginPath()
  ctx.ellipse(width * 0.5, height * 0.72 + bob, Math.min(width, height) * 0.28, Math.min(width, height) * 0.16, 0, 0, Math.PI * 2)
  ctx.fill()
}

function useDemoStream(enabled: boolean, from: string, to: string) {
  const ref = useRef<HTMLVideoElement>(null)

  useEffect(() => {
    if (!enabled) return
    const canvas = document.createElement('canvas')
    canvas.width = 960
    canvas.height = 540
    const ctx = canvas.getContext('2d')
    if (!ctx || typeof canvas.captureStream !== 'function') return

    let frame = 0
    let raf = 0
    const draw = () => {
      frame += 1
      paintFrame(ctx, canvas.width, canvas.height, [from, to], frame)
      raf = requestAnimationFrame(draw)
    }
    draw()

    const stream = canvas.captureStream(30)
    const video = ref.current
    if (video) {
      video.muted = true
      video.srcObject = stream
      void video.play().catch(() => {})
    }

    return () => {
      cancelAnimationFrame(raf)
      stream.getTracks().forEach((track) => track.stop())
      if (video) video.srcObject = null
    }
  }, [enabled, from, to])

  return ref
}

export default function Preview() {
  const { state } = useParams()
  const remoteRef = useDemoStream(state === 'active', '#14343c', '#1d4e5a')
  const localRef = useDemoStream(state === 'active', '#3a2d22', '#5a4634')
  const [selfName, setSelfName] = useState('Jordan Lee')
  const [contactName, setContactName] = useState(state === 'home-failed' ? 'Alex Rivera' : '')
  const [fieldError, setFieldError] = useState(
    state === 'home-error' ? 'Enter a name for this contact.' : '',
  )
  const [error, setError] = useState(
    state === 'home-failed'
      ? "Couldn't create this contact. Check your connection and try again."
      : '',
  )
  const [contacts, setContacts] = useState<ContactListItem[]>(state === 'home' ? SAMPLE : [])
  const [muted, setMuted] = useState(false)
  const [cameraOn, setCameraOn] = useState(true)

  useEffect(() => {
    setFieldError(state === 'home-error' ? 'Enter a name for this contact.' : '')
    setError(
      state === 'home-failed'
        ? "Couldn't create this contact. Check your connection and try again."
        : '',
    )
    setContactName(state === 'home-failed' ? 'Alex Rivera' : '')
    setContacts(state === 'home' ? SAMPLE : [])
    setSelfName('Jordan Lee')
    setMuted(false)
    setCameraOn(true)
  }, [state])

  if (!state) {
    return (
      <div className="preview-index">
        <h1>Screen preview</h1>
        <p>Static layouts for review. These screens are not connected to a live call.</p>
        <ul>
          {STATES.map((item) => (
            <li key={item.id}>
              <Link to={`/preview/${item.id}`}>{item.label}</Link>
            </li>
          ))}
        </ul>
      </div>
    )
  }

  if (state === 'home' || state === 'home-empty' || state === 'home-error' || state === 'home-failed') {
    return (
      <ContactsHome
        selfName={selfName}
        onSelfNameChange={setSelfName}
        onSelfNameBlur={() => setSelfName(normalizeContactName(selfName))}
        contactName={contactName}
        onContactNameChange={(value) => {
          setContactName(value)
          if (fieldError) setFieldError('')
        }}
        onCreate={() => {
          const problem = contactNameError(contactName)
          if (problem) {
            setFieldError(problem)
            setError('')
            return
          }
          const name = normalizeContactName(contactName)
          setContacts((current) => [{ id: name, name, presence: 'offline' }, ...current])
          setContactName('')
          setFieldError('')
          setError('')
        }}
        error={error}
        fieldError={fieldError}
        contacts={contacts}
        onSelect={() => {}}
      />
    )
  }

  if (state === 'idle') {
    return (
      <StartCallScreen
        contactName="Alex Rivera"
        presence="online"
        shareUrl="https://calls.example/c/a8f3k2"
        deviceId="9f3a21bc88"
        callReady
        onCall={() => {}}
      />
    )
  }

  if (state === 'calling') {
    return <CallingScreen calleeName="Alex Rivera" presence="online" onCancel={() => {}} />
  }

  if (state === 'incoming') {
    return (
      <IncomingCallScreen
        callerName="Alex Rivera"
        presence="online"
        onAccept={() => {}}
        onDecline={() => {}}
      />
    )
  }

  if (state === 'active' || state === 'audio') {
    const cameraOff = state === 'audio' || !cameraOn
    return (
      <div className="call-shell">
        <h1 className="sr-only">Call with Alex Rivera</h1>
        <VideoStage
          localRef={localRef}
          remoteRef={remoteRef}
          cameraOn={!cameraOff}
          localName="You"
          remoteName="Alex Rivera"
          presence="in-call"
          connection={state === 'audio' ? 'reconnecting' : 'connected'}
        />
        <CallControls
          muted={state === 'audio' ? true : muted}
          cameraOn={!cameraOff}
          onToggleMute={() => setMuted((value) => !value)}
          onToggleCamera={() => setCameraOn((value) => !value)}
          onHangUp={() => {}}
          onSwitchCamera={() => {}}
        />
      </div>
    )
  }

  if (state === 'error') {
    return (
      <EndedScreen
        tone="error"
        title="Call failed"
        message="The call couldn't connect. Check the camera and microphone permissions, then try again."
        actionLabel="Back"
        onDone={() => {}}
      />
    )
  }

  return (
    <EndedScreen
      title="No answer"
      message="The call wasn't picked up. You can try again from the contact."
      actionLabel="OK"
      onDone={() => {}}
    />
  )
}
