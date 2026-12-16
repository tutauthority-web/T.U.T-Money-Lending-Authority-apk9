importScripts('https://www.gstatic.com/firebasejs/10.12.2/firebase-app-compat.js');
importScripts('https://www.gstatic.com/firebasejs/10.12.2/firebase-messaging-compat.js');

firebase.initializeApp({
  apiKey: "AIzaSyBWYtSU0nHhJVXFxfZdVW8SRogpt01Xt5k",
  authDomain: "gen-lang-client-0312572565.firebaseapp.com",
  projectId: "gen-lang-client-0312572565",
  storageBucket: "gen-lang-client-0312572565.firebasestorage.app",
  messagingSenderId: "278919564636",
  appId: "1:278919564636:web:1ed2471933bef5bb820599"
});

const messaging = firebase.messaging();

messaging.onBackgroundMessage((payload) => {
  const data = payload.data || {};
  const notification = payload.notification || {};
  const title = data.title || notification.title || "T.U.T. PLA";
  const body = data.body || notification.body || "You have a new notification";
  const url = data.url || "/notifications";
  self.registration.showNotification(title, {
    body: body,
    icon: "/icon-192.png",
    badge: "/icon-192.png",
    data: { url: url }
  });
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(clients.openWindow(event.notification.data.url || '/notifications'));
});
