import { useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import { isLocalCaller } from '../call/localDevice'
import { parseClientMessage, pushNavigationDecision } from './payload'
import { PUSH_EVENT } from './useClientPush'

/**
 * Turns service-worker postMessages into navigation or an in-page event.
 * Mounted once under the router so a push can open the room from any screen.
 */
export function PushBridge() {
  const navigate = useNavigate()

  useEffect(() => {
    const worker = navigator.serviceWorker
    if (!worker) return
    const onMessage = (event: MessageEvent) => {
      const message = parseClientMessage(event.data)
      if (!message) return
      const caller = message.type === 'incoming_call' && isLocalCaller(message.room_id, message.caller.id)
      const decision = pushNavigationDecision(
        `${window.location.pathname}${window.location.search}`,
        message,
        caller,
      )
      if (decision.navigateTo) navigate(decision.navigateTo)
      if (decision.forward) {
        window.dispatchEvent(new CustomEvent(PUSH_EVENT, { detail: decision.forward }))
      }
    }
    worker.addEventListener('message', onMessage)
    return () => worker.removeEventListener('message', onMessage)
  }, [navigate])

  return null
}
