import { useEffect, useRef, useState } from 'react'
import { peerFromDevices, sendHeartbeat, startPresence, type PeerPresence, type RoomDevice } from './presence'

/**
 * Heartbeats every 25s while this screen is open, again when the tab becomes
 * visible, and immediately when the in-call flag changes. Polls devices every 20s.
 *
 * Heartbeat body is `{ room_id, in_call }`. The backend can ignore `in_call`
 * if it derives status from the call table; a device is offline after ~60s
 * without a heartbeat.
 */
export function usePresence(deviceId: string, roomId: string, inCall: boolean): PeerPresence {
  const [devices, setDevices] = useState<RoomDevice[] | null>(null)
  const inCallRef = useRef(inCall)
  inCallRef.current = inCall
  const skippedInitial = useRef(false)

  useEffect(() => {
    if (!deviceId || !roomId) return
    return startPresence({
      deviceId,
      roomId,
      inCall: () => inCallRef.current,
      onDevices: setDevices,
    })
  }, [deviceId, roomId])

  useEffect(() => {
    if (!deviceId || !roomId) return
    if (!skippedInitial.current) {
      skippedInitial.current = true
      return
    }
    sendHeartbeat(deviceId, roomId, inCall).catch(() => {})
  }, [deviceId, roomId, inCall])

  return peerFromDevices(devices, deviceId)
}
