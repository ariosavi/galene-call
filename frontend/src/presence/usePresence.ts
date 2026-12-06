import { useCallback, useEffect, useRef, useState } from 'react'
import { peerFromDevices, startPresence, type PeerPresence, type RoomDevice } from './presence'

/**
 * Heartbeats every 25s while this screen is open, and again when the tab
 * becomes visible. Polls devices about every 15s. `refresh` reloads the list
 * after a call action. The server decides `in_call`: the caller of a ringing
 * call is in a call, and the callee is not until they accept.
 */
export function usePresence(deviceId: string, roomId: string, userId: string): {
  peer: PeerPresence
  refresh: () => void
} {
  const [devices, setDevices] = useState<RoomDevice[] | null>(null)
  const refreshRef = useRef<() => void>(() => {})

  useEffect(() => {
    if (!deviceId || !roomId) return
    const handle = startPresence({
      deviceId,
      roomId,
      onDevices: setDevices,
    })
    refreshRef.current = handle.refresh
    return () => {
      refreshRef.current = () => {}
      handle.stop()
    }
  }, [deviceId, roomId])

  const refresh = useCallback(() => {
    refreshRef.current()
  }, [])

  return {
    peer: peerFromDevices(devices, deviceId, userId),
    refresh,
  }
}
