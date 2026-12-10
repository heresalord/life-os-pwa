// push-sw.js — imported by the Workbox-generated service worker via importScripts().
// Handles Web Push notification display and notification-click routing.
// Keep this file free of ES-module syntax (importScripts requires classic scripts).
//
// Payload contract (send-push): { title, body, url, action_url }.
// Click targets are restricted to allowlisted in-app paths on this origin.

var SAFE_PATH_PREFIXES = [
  '/projects', '/tasks', '/friends', '/finance', '/messages', '/notes',
  '/books', '/goals', '/day', '/settings', '/inbox', '/agenda', '/profile',
  '/more', '/trash'
]

function safeInternalUrl(value) {
  if (typeof value !== 'string') return '/'
  var path = value.trim()
  if (
    path.charAt(0) !== '/' ||
    path.indexOf('//') === 0 ||
    path.indexOf('\\') !== -1 ||
    path.length > 512 ||
    /[\u0000-\u0020\u007f]/.test(path)
  ) {
    return '/'
  }
  var pathname = path.split(/[?#]/)[0]
  if (pathname === '/') return path
  for (var i = 0; i < SAFE_PATH_PREFIXES.length; i++) {
    var prefix = SAFE_PATH_PREFIXES[i]
    if (pathname === prefix || pathname.indexOf(prefix + '/') === 0) {
      return path
    }
  }
  return '/'
}

function boundedText(value, fallback, maxLength) {
  return typeof value === 'string' && value.trim()
    ? value.slice(0, maxLength)
    : fallback
}

self.addEventListener('push', function (event) {
  if (!event.data) return

  var payload
  try {
    payload = event.data.json()
  } catch (e) {
    payload = { title: 'Kairo', body: event.data.text() }
  }
  if (!payload || typeof payload !== 'object') payload = {}

  var title = boundedText(payload.title, 'Kairo', 200)
  var url = safeInternalUrl(payload.url || payload.action_url)
  var options = {
    body: boundedText(payload.body, '', 1000),
    icon: '/icons/icon-192.png',
    badge: '/icons/icon-192.png',
    data: { url: url, action_url: url },
    requireInteraction: false
  }

  event.waitUntil(self.registration.showNotification(title, options))
})

self.addEventListener('notificationclick', function (event) {
  event.notification.close()
  var data = event.notification.data || {}
  var url = safeInternalUrl(data.url || data.action_url)
  var target = new URL(url, self.location.origin).href

  event.waitUntil(
    clients
      .matchAll({ type: 'window', includeUncontrolled: true })
      .then(function (windowClients) {
        for (var i = 0; i < windowClients.length; i++) {
          var client = windowClients[i]
          try {
            if (new URL(client.url).origin !== self.location.origin) continue
          } catch (e) {
            continue
          }
          if ('navigate' in client && 'focus' in client) {
            return client.navigate(target).then(function (focused) {
              return focused ? focused.focus() : client.focus()
            })
          }
          if ('focus' in client) return client.focus()
        }
        if (clients.openWindow) return clients.openWindow(target)
      })
  )
})
