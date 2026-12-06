// Thin wrapper around Galene's protocol.js (served from /public/protocol.js).
//
// The deployment terminates Galene behind the same origin:
//   nginx/Vite  /galene/*  ->  Galene /*
// so the websocket the browser must open is /galene/ws, which Galene sees as /ws.

export interface GaleneStream {
  label: string | null
  localId: string
  stream: MediaStream | null
  pc: RTCPeerConnection
  username: string | null
  setStream(stream: MediaStream): void
  close(replace?: boolean): void
  ondowntrack:
    | ((
        this: GaleneStream,
        track: MediaStreamTrack,
        transceiver: RTCRtpTransceiver,
        stream: MediaStream,
      ) => void)
    | null
  onclose: ((this: GaleneStream, replace: boolean) => void) | null
  onstatus: ((this: GaleneStream, status: string) => void) | null
  onerror: ((this: GaleneStream, error: unknown) => void) | null
}

export interface GaleneConnection {
  username: string | null
  permissions: string[]
  connect(url: string): void
  join(
    group: string,
    username: string,
    credentials: string | { type: string; password?: string; token?: string },
    data?: Record<string, unknown>,
  ): Promise<void>
  request(what: Record<string, string[]>): void
  newUpStream(localId?: string): GaleneStream
  close(): void
  rtcConfiguration: RTCConfiguration | null
  onpeerconnection: (() => RTCConfiguration | null) | null
  onconnected: (() => void) | null
  onclose: ((code: number, reason: string) => void) | null
  onerror: ((error: unknown) => void) | null
  onjoined:
    | ((
        kind: string,
        group: string,
        permissions: string[],
        status: Record<string, unknown>,
        data: Record<string, unknown>,
        error: string,
        message: string,
      ) => void)
    | null
  ondownstream: ((stream: GaleneStream) => void) | null
}

interface ServerConnectionCtor {
  new (): GaleneConnection
}

declare global {
  interface Window {
    ServerConnection?: ServerConnectionCtor
  }
}

export type GaleneEvent =
  | { type: 'status'; state: string }
  | { type: 'remote-track'; stream: MediaStream; kind: string }
  | { type: 'remote-ended' }
  | { type: 'error'; message: string }
  | { type: 'closed' }

export interface GaleneCall {
  close(): void
  setMuted(muted: boolean): void
  setCamera(on: boolean): Promise<void>
  switchCamera(): Promise<void>
}

let protocolPromise: Promise<void> | null = null

export function loadGaleneProtocol(): Promise<void> {
  if (window.ServerConnection) return Promise.resolve()
  if (!protocolPromise) {
    protocolPromise = injectProtocol().catch((err: unknown) => {
      protocolPromise = null
      throw err
    })
  }
  return protocolPromise
}

function injectProtocol(): Promise<void> {
  return new Promise((resolve, reject) => {
    const script = document.createElement('script')
    script.src = '/protocol.js'
    script.async = true
    script.dataset.galeneProtocol = '1'
    script.onload = () => {
      if (window.ServerConnection) resolve()
      else reject(new Error('protocol.js did not define ServerConnection'))
    }
    script.onerror = () => reject(new Error('Failed to load protocol.js'))
    document.head.appendChild(script)
  })
}

/** Websocket URL for the reverse proxy in nginx.conf and vite.config.ts. */
export function galeneWebSocketURL(): string {
  const scheme = window.location.protocol === 'https:' ? 'wss:' : 'ws:'
  return `${scheme}//${window.location.host}/galene/ws`
}

/**
 * TURN/STUN servers from GET /api/ice-servers.
 * The body is either an array of RTCIceServer or `{ iceServers: [...] }`.
 * Missing endpoint, non-JSON, and an empty list all mean "use whatever
 * Galene put in the joined message".
 */
export function parseIceServers(body: unknown): RTCIceServer[] {
  const list = Array.isArray(body)
    ? body
    : isRecord(body) && Array.isArray(body.iceServers)
      ? body.iceServers
      : []
  const servers: RTCIceServer[] = []
  for (const item of list) {
    if (!isRecord(item)) continue
    const urls = item.urls
    if (typeof urls !== 'string' && !Array.isArray(urls)) continue
    if (typeof urls === 'string' && urls === '') continue
    if (Array.isArray(urls) && urls.some((url) => typeof url !== 'string')) continue
    const server: RTCIceServer = { urls: urls as string | string[] }
    if (typeof item.username === 'string' && item.username) server.username = item.username
    if (typeof item.credential === 'string' && item.credential) server.credential = item.credential
    servers.push(server)
  }
  return servers
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

async function fetchApiIceServers(): Promise<RTCIceServer[]> {
  try {
    const res = await fetch('/api/ice-servers', { credentials: 'include' })
    if (!res.ok) return []
    return parseIceServers(await res.json())
  } catch {
    return []
  }
}

export function galeneUsername(deviceId: string): string {
  const clean = deviceId.replace(/[^A-Za-z0-9]/g, '').slice(0, 16)
  return `u${clean || 'guest'}`
}

/**
 * Confirm the group exists, then join it and publish `localStream`.
 * Remote tracks are reported through `onEvent`. The MediaStream passed there
 * is the third `ondowntrack` argument — the second is an RTCRtpTransceiver.
 */
export async function connectGalene(options: {
  group: string
  username: string
  displayName: string
  localStream: MediaStream
  onEvent: (event: GaleneEvent) => void
}): Promise<GaleneCall> {
  await loadGaleneProtocol()
  const Ctor = window.ServerConnection
  if (!Ctor) throw new Error('Galene client failed to load')

  const statusURL = `/galene/group/${encodeURIComponent(options.group)}/.status`
  const [statusRes, apiServers] = await Promise.all([
    fetch(statusURL).then(
      (res) => res.ok,
      () => false,
    ),
    fetchApiIceServers(),
  ])
  const statusOk = statusRes
  if (apiServers.length > 0) {
    console.log(
      'ICE servers from /api/ice-servers',
      apiServers.map((server) => server.urls),
    )
  }
  if (!statusOk) {
    throw new Error(
      'The media server has no group for this call. Check that Galene is running and that /galene is proxied to it.',
    )
  }

  const sc = new Ctor()
  const local = options.localStream
  let up: GaleneStream | null = null
  let videoSender: RTCRtpSender | null = null
  let facing: 'user' | 'environment' = 'user'
  let intentional = false
  let settled = false

  const endpoint = galeneWebSocketURL()
  // null keeps Galene's rtcConfiguration from the joined message (built-in
  // TURN or data/ice-servers.json). A non-empty /api/ice-servers list is
  // tried first, then Galene's own servers.
  sc.onpeerconnection = () => {
    if (apiServers.length === 0) return null
    const galene = sc.rtcConfiguration
    const galeneServers = galene?.iceServers ?? []
    return {
      ...(galene ?? {}),
      iceServers: [...apiServers, ...galeneServers],
    }
  }

  await new Promise<void>((resolve, reject) => {
    const timer = window.setTimeout(() => {
      fail('Timed out connecting to the media server')
    }, 12000)

    const fail = (message: string) => {
      if (settled) {
        options.onEvent({ type: 'error', message })
        return
      }
      settled = true
      intentional = true
      window.clearTimeout(timer)
      try {
        sc.close()
      } catch {
        /* not open yet */
      }
      reject(new Error(message))
    }

    const succeed = () => {
      if (settled) return
      settled = true
      window.clearTimeout(timer)
      resolve()
    }

    sc.onconnected = () => {
      // protocol.js signature is (group, username, credentials, data).
      // A wildcard password accepts the empty string and grants "present".
      sc.join(options.group, options.username, '', {
        displayName: options.displayName,
      }).catch((err: unknown) => {
        fail(err instanceof Error ? err.message : 'Could not join the call')
      })
    }

    sc.onjoined = (kind, _group, permissions, _status, _data, error, message) => {
      if (kind === 'fail') {
        fail(text(message) || text(error) || 'Could not join the call.')
        return
      }
      if (kind !== 'join') return
      const granted = permissionList(permissions)
      if (!granted.includes('present')) {
        const got = granted.length ? granted.join(', ') : 'none'
        fail(`This call did not grant permission to send audio and video (${got}).`)
        return
      }
      try {
        // Default request: every label, full audio and video.
        sc.request({ '': ['audio', 'video'] })
        up = publishCamera(sc, local)
        videoSender = senderOfKind(up, 'video')
        up.onstatus = (state) => options.onEvent({ type: 'status', state })
        up.onerror = (err) =>
          options.onEvent({ type: 'error', message: errorMessage(err) })
        succeed()
      } catch (err) {
        fail(errorMessage(err))
      }
    }

    sc.ondownstream = (down) => {
      if (down.label === 'screenshare') return
      down.onstatus = (state) => options.onEvent({ type: 'status', state })
      down.onerror = (err) =>
        options.onEvent({ type: 'error', message: errorMessage(err) })
      down.onclose = (replace) => {
        if (replace) return
        options.onEvent({ type: 'remote-ended' })
      }
      // Must be assigned before the offer is applied. protocol.js calls
      // ondownstream, then setRemoteDescription, which fires ontrack.
      // Arguments are (track, transceiver, mediaStream) — not (track, stream).
      down.ondowntrack = (track, _transceiver, stream) => {
        options.onEvent({ type: 'remote-track', stream, kind: track.kind })
      }
    }

    sc.onerror = (err) => fail(errorMessage(err))

    sc.onclose = () => {
      if (settled && !intentional) options.onEvent({ type: 'closed' })
    }

    sc.connect(endpoint)
  })

  return {
    setMuted(muted: boolean) {
      local.getAudioTracks().forEach((track) => {
        track.enabled = !muted
      })
    },
    async setCamera(on: boolean) {
      if (!up) throw new Error('Not publishing')
      if (!on) {
        const track = videoSender?.track ?? null
        if (videoSender && track) await videoSender.replaceTrack(null)
        if (track) {
          local.removeTrack(track)
          track.stop()
        }
        return
      }
      const fresh = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { ...cameraConstraints(), facingMode: facing },
      })
      const track = fresh.getVideoTracks()[0]
      if (!track) throw new Error('No camera is available')
      if (videoSender) {
        await videoSender.replaceTrack(track)
      } else {
        videoSender = addSendonlyTrack(up, track, local)
      }
      local.getVideoTracks().forEach((existing) => {
        if (existing !== track) {
          local.removeTrack(existing)
          existing.stop()
        }
      })
      if (!local.getVideoTracks().includes(track)) local.addTrack(track)
    },
    async switchCamera() {
      if (!up) throw new Error('Not publishing')
      facing = facing === 'user' ? 'environment' : 'user'
      const fresh = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { ...cameraConstraints(), facingMode: { exact: facing } },
      }).catch(async () => navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { ...cameraConstraints(), facingMode: facing },
      }))
      const track = fresh.getVideoTracks()[0]
      if (!track) throw new Error('No camera is available')
      if (videoSender) {
        await videoSender.replaceTrack(track)
      } else {
        videoSender = addSendonlyTrack(up, track, local)
      }
      local.getVideoTracks().forEach((existing) => {
        if (existing !== track) {
          local.removeTrack(existing)
          existing.stop()
        }
      })
      if (!local.getVideoTracks().includes(track)) local.addTrack(track)
    },
    close() {
      intentional = true
      try {
        up?.close()
      } catch {
        /* socket may already be gone */
      }
      local.getTracks().forEach((track) => track.stop())
      try {
        sc.close()
      } catch {
        /* already closed */
      }
    },
  }
}

export function cameraConstraints(): MediaTrackConstraints {
  return {
    facingMode: 'user',
    width: { ideal: 1280 },
    height: { ideal: 720 },
  }
}

export async function captureLocalMedia(): Promise<MediaStream> {
  try {
    return await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true },
      video: cameraConstraints(),
    })
  } catch (withVideo) {
    try {
      return await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true },
        video: false,
      })
    } catch {
      throw withVideo instanceof Error
        ? withVideo
        : new Error('Could not access the camera or microphone')
    }
  }
}

/**
 * Galene up streams are sendonly (the offerer is the RTP sender).
 * RTCPeerConnection.addTrack defaults to sendrecv, so use addTransceiver.
 * Label is set by the caller before this runs; onnegotiationneeded then
 * sends it with the offer.
 */
function addSendonlyTrack(
  up: GaleneStream,
  track: MediaStreamTrack,
  stream: MediaStream,
): RTCRtpSender {
  const transceiver = up.pc.addTransceiver(track, {
    direction: 'sendonly',
    streams: [stream],
  })
  return transceiver.sender
}

function publishCamera(sc: GaleneConnection, local: MediaStream): GaleneStream {
  const up = sc.newUpStream('camera')
  up.label = 'camera'
  up.setStream(local)
  local.getTracks().forEach((track) => addSendonlyTrack(up, track, local))
  return up
}

function senderOfKind(up: GaleneStream, kind: string): RTCRtpSender | null {
  return up.pc.getSenders().find((sender) => sender.track?.kind === kind) ?? null
}

function permissionList(permissions: unknown): string[] {
  if (Array.isArray(permissions)) return permissions.map((p) => String(p).toLowerCase())
  if (typeof permissions === 'string') return [permissions.toLowerCase()]
  return []
}

function text(value: unknown): string {
  return typeof value === 'string' ? value : ''
}

function errorMessage(err: unknown): string {
  if (err instanceof Error) return err.message
  if (typeof err === 'string') return err
  return 'Media connection failed'
}
