import { useEffect, useSyncExternalStore } from 'react'
import { contactsStore } from '../contacts/store'
import { titleFor, visibleContacts } from '../contacts/model'
import { CONTACTS_POLL_MS } from '../contacts/types'
import { useDisplayName } from '../profile/displayName'

export function useContacts(options?: { poll?: boolean }) {
  const selfName = useDisplayName()
  const poll = options?.poll === true
  const snapshot = useSyncExternalStore(
    contactsStore.subscribe,
    contactsStore.getSnapshot,
    contactsStore.getSnapshot,
  )

  useEffect(() => {
    if (!poll) return
    let stopped = false
    const run = () => {
      if (stopped || document.visibilityState === 'hidden') return
      void contactsStore.syncFromServer()
    }
    run()
    const timer = window.setInterval(run, CONTACTS_POLL_MS)
    const onVisibility = () => {
      if (document.visibilityState === 'visible') run()
    }
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      stopped = true
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [poll])

  return {
    contacts: visibleContacts(snapshot, selfName),
    createContact: contactsStore.createContact,
    renameContact: contactsStore.renameContact,
    removeContact: contactsStore.removeContact,
  }
}

export function useContactTitle(id: string | undefined, code: string | undefined): string {
  const selfName = useDisplayName()
  const snapshot = useSyncExternalStore(
    contactsStore.subscribe,
    contactsStore.getSnapshot,
    contactsStore.getSnapshot,
  )
  return titleFor(snapshot, id, code, selfName)
}
