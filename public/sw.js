// Legacy SW retired: self-unregister immediately so only /firebase-messaging-sw.js handles push notifications.
self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.registration.unregister().catch(() => undefined));
});
