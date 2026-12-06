import { useEffect, useRef } from 'react'
import { parseClientMessage, type ClientMessage } from './payload'

export const PUSH_EVENT = 'galene-push'

export function useClientPush(handler: (message: ClientMessage) => void): void {
  const handlerRef = useRef(handler)
  handlerRef.current = handler

  useEffect(() => {
    const onEvent = (event: Event) => {
      const message = parseClientMessage((event as CustomEvent).detail)
      if (message) handlerRef.current(message)
    }
    window.addEventListener(PUSH_EVENT, onEvent)
    return () => window.removeEventListener(PUSH_EVENT, onEvent)
  }, [])
}
