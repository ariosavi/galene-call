import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type RefObject } from 'react'
import Avatar from './Avatar'
import PresenceBadge, { type Presence } from './PresenceBadge'

export type ConnectionState = 'connecting' | 'reconnecting' | 'connected'

const CONNECTION_LABEL: Record<ConnectionState, string> = {
  connecting: 'Connecting',
  reconnecting: 'Reconnecting',
  connected: 'Connected',
}

type Props = {
  localRef: RefObject<HTMLVideoElement>
  remoteRef: RefObject<HTMLVideoElement>
  remoteAudioRef?: RefObject<HTMLAudioElement>
  cameraOn: boolean
  localName: string
  remoteName: string
  presence?: Presence
  connection?: ConnectionState
  needsTap?: boolean
  onEnableSound?: () => void
}

type Point = { x: number; y: number }

const PIP_TOP_INSET = 96

function clamp(value: number, min: number, max: number) {
  return Math.min(Math.max(value, min), max)
}

function pipLimits(stage: HTMLElement, pip: HTMLElement) {
  const bounds = stage.getBoundingClientRect()
  const box = pip.getBoundingClientRect()
  const maxX = Math.max(0, bounds.width - box.width)
  const maxY = Math.max(0, bounds.height - box.height)
  return { maxX, maxY, minY: Math.min(PIP_TOP_INSET, maxY) }
}

function formatDuration(ms: number) {
  const total = Math.max(0, Math.floor(ms / 1000))
  const hours = Math.floor(total / 3600)
  const minutes = Math.floor((total % 3600) / 60)
  const seconds = total % 60
  const pad = (n: number) => String(n).padStart(2, '0')
  if (hours > 0) return `${hours}:${pad(minutes)}:${pad(seconds)}`
  return `${pad(minutes)}:${pad(seconds)}`
}

function useVideoLive(ref: RefObject<HTMLVideoElement>) {
  const [live, setLive] = useState(false)

  useEffect(() => {
    const el = ref.current
    if (!el) return
    const update = () => setLive(el.videoWidth > 0 && el.readyState >= 2)
    update()
    el.addEventListener('loadedmetadata', update)
    el.addEventListener('loadeddata', update)
    el.addEventListener('playing', update)
    el.addEventListener('resize', update)
    el.addEventListener('emptied', update)
    const id = window.setInterval(update, 600)
    return () => {
      window.clearInterval(id)
      el.removeEventListener('loadedmetadata', update)
      el.removeEventListener('loadeddata', update)
      el.removeEventListener('playing', update)
      el.removeEventListener('resize', update)
      el.removeEventListener('emptied', update)
    }
  }, [ref])

  return live
}

export default function VideoStage({
  localRef,
  remoteRef,
  remoteAudioRef,
  cameraOn,
  localName,
  remoteName,
  presence,
  connection,
  needsTap = false,
  onEnableSound,
}: Props) {
  const stageRef = useRef<HTMLDivElement>(null)
  const pipRef = useRef<HTMLDivElement>(null)
  const drag = useRef<{ dx: number; dy: number } | null>(null)
  const [pos, setPos] = useState<Point | null>(null)
  const [elapsed, setElapsed] = useState(0)
  const remoteLive = useVideoLive(remoteRef)
  const localLive = useVideoLive(localRef)
  const showLocalAvatar = !cameraOn || !localLive

  useEffect(() => {
    const started = Date.now()
    const id = window.setInterval(() => setElapsed(Date.now() - started), 1000)
    return () => window.clearInterval(id)
  }, [])

  useEffect(() => {
    const stage = stageRef.current
    const video = remoteRef.current
    if (!stage || !video) return
    const query = window.matchMedia('(min-width: 840px) and (min-height: 640px)')

    function place() {
      if (!stage || !video || !query.matches || video.videoWidth === 0 || video.videoHeight === 0) {
        stage?.style.removeProperty('--pip-inset-right')
        stage?.style.removeProperty('--pip-inset-bottom')
        return
      }
      const box = stage.getBoundingClientRect()
      const scale = Math.min(box.width / video.videoWidth, box.height / video.videoHeight)
      const frameW = video.videoWidth * scale
      const frameH = video.videoHeight * scale
      const letterX = Math.max(0, (box.width - frameW) / 2)
      const letterY = Math.max(0, (box.height - frameH) / 2)
      const pip = pipRef.current?.getBoundingClientRect()
      const pipW = pip?.width ?? 0
      const pipH = pip?.height ?? 0
      const right = Math.min(letterX + 16, Math.max(16, box.width - letterX - pipW - 16))
      const bottom = Math.min(letterY + 16, Math.max(16, box.height - letterY - pipH - 16))
      stage.style.setProperty('--pip-inset-right', `${Math.round(right)}px`)
      stage.style.setProperty('--pip-inset-bottom', `${Math.round(bottom)}px`)
    }

    place()
    video.addEventListener('resize', place)
    window.addEventListener('resize', place)
    query.addEventListener('change', place)
    return () => {
      video.removeEventListener('resize', place)
      window.removeEventListener('resize', place)
      query.removeEventListener('change', place)
    }
  }, [remoteRef, remoteLive])

  useEffect(() => {
    function onResize() {
      const stage = stageRef.current
      const pip = pipRef.current
      if (!stage || !pip) return
      setPos((current) => {
        if (!current) return current
        const limits = pipLimits(stage, pip)
        return {
          x: clamp(current.x, 0, limits.maxX),
          y: clamp(current.y, limits.minY, limits.maxY),
        }
      })
    }
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])

  function place(clientX: number, clientY: number) {
    const stage = stageRef.current
    const pip = pipRef.current
    const offset = drag.current
    if (!stage || !pip || !offset) return
    const bounds = stage.getBoundingClientRect()
    const limits = pipLimits(stage, pip)
    setPos({
      x: clamp(clientX - bounds.left - offset.dx, 0, limits.maxX),
      y: clamp(clientY - bounds.top - offset.dy, limits.minY, limits.maxY),
    })
  }

  function onPointerDown(event: PointerEvent<HTMLDivElement>) {
    if (event.button !== 0) return
    const stage = stageRef.current
    const pip = pipRef.current
    if (!stage || !pip) return
    const bounds = stage.getBoundingClientRect()
    const box = pip.getBoundingClientRect()
    drag.current = { dx: event.clientX - box.left, dy: event.clientY - box.top }
    setPos({ x: box.left - bounds.left, y: box.top - bounds.top })
    event.currentTarget.setPointerCapture(event.pointerId)
  }

  function onPointerMove(event: PointerEvent<HTMLDivElement>) {
    if (!drag.current) return
    place(event.clientX, event.clientY)
  }

  function onPointerUp(event: PointerEvent<HTMLDivElement>) {
    drag.current = null
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId)
    }
  }

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const stage = stageRef.current
    const pip = pipRef.current
    if (!stage || !pip) return
    const step = event.shiftKey ? 32 : 16
    const bounds = stage.getBoundingClientRect()
    const box = pip.getBoundingClientRect()
    const current = pos ?? { x: box.left - bounds.left, y: box.top - bounds.top }
    let next = current
    if (event.key === 'ArrowLeft') next = { ...current, x: current.x - step }
    else if (event.key === 'ArrowRight') next = { ...current, x: current.x + step }
    else if (event.key === 'ArrowUp') next = { ...current, y: current.y - step }
    else if (event.key === 'ArrowDown') next = { ...current, y: current.y + step }
    else return
    event.preventDefault()
    const limits = pipLimits(stage, pip)
    setPos({
      x: clamp(next.x, 0, limits.maxX),
      y: clamp(next.y, limits.minY, limits.maxY),
    })
  }

  const duration = formatDuration(elapsed)

  return (
    <div className="stage" ref={stageRef}>
      <div className="stage__remote">
        <video ref={remoteRef} className={remoteLive ? undefined : 'is-hidden'} autoPlay playsInline muted />
        {remoteAudioRef ? <audio ref={remoteAudioRef} autoPlay /> : null}
        {needsTap ? (
          <button type="button" className="btn btn--primary stage__hear" onClick={onEnableSound}>
            Tap to hear
          </button>
        ) : null}
        <div className={remoteLive ? 'stage__placeholder is-hidden' : 'stage__placeholder'}>
          <Avatar name={remoteName} size="lg" />
          <p className="stage__placeholder-name">{remoteName}</p>
          {presence ? <PresenceBadge presence={presence} /> : null}
          <p className="stage__placeholder-note">Camera is off</p>
        </div>
      </div>

      <div className="stage__bar">
        {connection ? (
          <span className={`chip chip--${connection}`}>
            <span className="chip__dot" aria-hidden="true" />
            {CONNECTION_LABEL[connection]}
          </span>
        ) : (
          <span />
        )}
        <time className="chip timer" dateTime={`PT${Math.floor(elapsed / 1000)}S`}>
          <span className="sr-only">Call duration </span>
          {duration}
        </time>
      </div>

      {remoteLive ? (
        <div className="stage__name">
          <span className="stage__name-text">{remoteName}</span>
          {presence ? <PresenceBadge presence={presence} /> : null}
        </div>
      ) : null}

      <div
        ref={pipRef}
        className="stage__pip"
        style={pos ? { left: pos.x, top: pos.y, right: 'auto', bottom: 'auto' } : undefined}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onKeyDown={onKeyDown}
        tabIndex={0}
        role="group"
        aria-label={`${localName}. Drag to move, or use arrow keys.`}
      >
        <video
          ref={localRef}
          className={showLocalAvatar ? 'is-hidden' : undefined}
          autoPlay
          muted
          playsInline
        />
        {showLocalAvatar ? (
          <div className="stage__pip-fallback">
            <Avatar name={localName} size="sm" />
          </div>
        ) : null}
        <span className="stage__pip-label">{localName}</span>
      </div>
    </div>
  )
}
