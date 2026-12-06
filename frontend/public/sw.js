/* eslint-disable no-restricted-globals */
import { precacheAndRoute } from 'workbox-precaching'

// VitePWA injectManifest requires this
precacheAndRoute(self.__WB_MANIFEST)

self.addEventListener('push', (event) => {
  const data = event.data?.json() || {}
  console.log('Push received', data)
  if (data.type === 'incoming-call') {
    event.waitUntil(
      self.registration.showNotification('Incoming Call', {
        body: 'You have an incoming call',
        data,
        requireInteraction: true,
      })
    )
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(clients => {
      clients.forEach(client => client.postMessage(data))
    })
  }
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const data = event.notification.data
  event.waitUntil(
    self.clients.matchAll({ type: 'window' }).then(clients => {
      if (clients.length > 0) {
        clients[0].focus()
        clients[0].postMessage(data)
      } else {
        self.clients.openWindow('/')
      }
    })
  )
})
