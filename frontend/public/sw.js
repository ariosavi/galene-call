self.addEventListener('push', (event) => {
  const data = event.data?.json() || {}
  if (data.type === 'incoming-call') {
    event.waitUntil(
      self.registration.showNotification('Incoming Call', {
        body: 'You have an incoming call',
        icon: '/icon-192.png',
        data,
        requireInteraction: true,
      })
    )
    // Notify open clients
    self.clients.matchAll().then(clients => {
      clients.forEach(client => client.postMessage(data))
    })
  }
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  event.waitUntil(
    self.clients.matchAll({ type: 'window' }).then(clients => {
      if (clients.length > 0) {
        clients[0].focus()
        clients[0].postMessage(event.notification.data)
      } else {
        self.clients.openWindow('/')
      }
    })
  )
})
