/* eslint-disable no-restricted-globals */
import { precacheAndRoute } from 'workbox-precaching'

// VitePWA injectManifest requires this
precacheAndRoute(self.__WB_MANIFEST)

const RING_VIBRATE = [400, 180, 400, 180, 400, 900]

self.addEventListener('push', (event) => {
  const data = event.data?.json() || {}
  if (data.type !== 'incoming-call') return
  event.waitUntil(showIncomingCall(data))
})

async function showIncomingCall(data) {
  const roomPath = data.url || (data.roomId ? `/c/${data.roomId}` : '/')
  const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
  const onRoom = windows.filter((client) => {
    try {
      return new URL(client.url).pathname === roomPath
    } catch {
      return false
    }
  })
  onRoom.forEach((client) => client.postMessage(data))
  const focusedOnRoom = onRoom.some((client) => client.focused)
  if (focusedOnRoom) return

  const title = data.callerName ? `${data.callerName} is calling` : 'Incoming call'
  await self.registration.showNotification(title, {
    body: 'Tap to answer',
    tag: `incoming-call-${data.callId || 'live'}`,
    renotify: true,
    requireInteraction: true,
    vibrate: RING_VIBRATE,
    data: { ...data, url: roomPath },
    actions: [
      { action: 'open', title: 'Answer' },
      { action: 'decline', title: 'Decline' },
    ],
  })
}

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const data = event.notification.data || {}
  if (event.action === 'decline' && data.callId) {
    event.waitUntil(
      fetch(`/api/calls/${data.callId}/reject`, { method: 'POST' }).catch(() => {})
    )
    return
  }
  const url = data.url || (data.roomId ? `/c/${data.roomId}` : '/')
  event.waitUntil(openRoom(url, data))
})

async function openRoom(url, data) {
  const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
  for (const client of windows) {
    let path = ''
    try {
      path = new URL(client.url).pathname
    } catch {
      path = ''
    }
    if (path === url && 'focus' in client) {
      await client.focus()
      client.postMessage(data)
      return
    }
  }
  await self.clients.openWindow(url)
}
