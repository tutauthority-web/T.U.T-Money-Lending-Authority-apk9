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
  const title = payload.notification?.title || payload.data?.title || "T.U.T. PLA";
  const body = payload.notification?.body || payload.data?.body || "You have a new notification";
  self.registration.showNotification(title, { body: body, icon: "/icon-192.png", data: { url: "/notifications" } });
});

// যদি Firebase-টা ফেইল করে, তাও এইটা দেখাবে - এটাই আসল ফিক্স
self.addEventListener('push', (event) => {
  let title = "T.U.T. PLA";
  let body = "You have a new notification";
  try {
    const data = event.data.json();
    title = data.notification?.title || data.data?.title || title;
    body = data.notification?.body || data.data?.body || body;
  } catch (e) {}
  event.waitUntil(
    self.registration.showNotification(title, { body: body, icon: "/icon-192.png", data: { url: "/notifications" } })
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(clients.openWindow('/notifications'));
});
