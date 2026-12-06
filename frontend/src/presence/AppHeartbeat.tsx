import { useEffect, useState } from 'react'
import { DEVICE_READY_EVENT, readSavedDeviceId } from '../call/deviceRegistration'
import { startAppHeartbeat } from './presence'

/** Keeps this device online while any screen of the app is visible. */
export default function AppHeartbeat() {
  const [deviceId, setDeviceId] = useState(readSavedDeviceId)

  useEffect(() => {
    const sync = () => setDeviceId(readSavedDeviceId())
    window.addEventListener(DEVICE_READY_EVENT, sync)
    window.addEventListener('storage', sync)
    return () => {
      window.removeEventListener(DEVICE_READY_EVENT, sync)
      window.removeEventListener('storage', sync)
    }
  }, [])

  useEffect(() => {
    if (!deviceId) return
    const handle = startAppHeartbeat({ deviceId })
    return () => handle.stop()
  }, [deviceId])

  return null
}
