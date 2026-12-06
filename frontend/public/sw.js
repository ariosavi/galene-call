/* eslint-disable no-restricted-globals */
import { precacheAndRoute } from 'workbox-precaching'
import { clientToFocus, planPush } from '../src/push/payload.ts'
import { actionsFromFetch, performNotificationAction } from '../src/push/notificationAction.ts'

// VitePWA injectManifest requires this.
precacheAndRoute(self.__WB_MANIFEST)

// Same-origin call actions send the HttpOnly gc_token cookie (credentials: 'include').
// serviceWorkerAuthHeaders() in src/call/auth.ts adds no Authorization header.

async function broadcast(message) {
  const clients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
  clients.forEach(client => client.postMessage(message))
}

async function focus(url) {
  const clients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
  const index = clientToFocus(clients, url, self.location.origin)
  if (index >= 0) {
    await clients[index].focus()
    return
  }
  const absolute = new URL(url, self.location.origin)
  await self.clients.openWindow(`${absolute.pathname}${absolute.search}${absolute.hash}`)
}

async function applyPushPlan(plan) {
  if (plan.type === 'ignore') return
  if (plan.type === 'drop') {
    const existing = await self.registration.getNotifications({ tag: plan.tag })
    existing.forEach(note => note.close())
    await broadcast(plan.message)
    return
  }
  const note = plan.notification
  await self.registration.showNotification(note.title, {
    body: note.body,
    tag: note.tag,
    renotify: note.renotify,
    requireInteraction: note.requireInteraction,
    vibrate: note.vibrate,
    data: note.data,
    actions: note.actions,
  })
  await broadcast(plan.message)
}

self.addEventListener('push', event => {
  let data = {}
  try {
    data = event.data ? event.data.json() : {}
  } catch {
    data = {}
  }
  const plan = planPush(data)
  event.waitUntil(applyPushPlan(plan))
})

self.addEventListener('notificationclick', event => {
  event.notification.close()
  event.waitUntil(performNotificationAction(event.action || '', event.notification.data, {
    ...actionsFromFetch(),
    broadcast,
    focus,
  }))
})
