importScripts('https://www.gstatic.com/firebasejs/10.12.2/firebase-app-compat.js');
importScripts('https://www.gstatic.com/firebasejs/10.12.2/firebase-messaging-compat.js');

firebase.initializeApp({
  apiKey: "AIzaSyBWYtSU0nHhJVXFxfZdVW8SRogpt01Xt5k",
  authDomain: "gen-lang-client-0312572565.firebaseapp.com",
  projectId: "gen-lang-client-0312572565",
  storageBucket: "gen-lang-client-0312572565.firebasestorage.app",
  messagingSenderId: "278919564636",
  appId: "1:278919564636:web:1ed2471933bef5bb820599",
  measurementId: "G-RND7L64Q8M"
});

const messaging = firebase.messaging();

messaging.onBackgroundMessage((payload) => {
  const title = payload.notification?.title || "T.U.T. PLA";
  const options = {
    body: payload.notification?.body || "You have a new notification",
    icon: "/icon-192.png",
    badge: "/icon-192.png",
    data: { url: "/notifications" }
  };
  self.registration.showNotification(title, options);
});

// ট্যাপ করলে Notifications পেজ খুলবে
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(
    clients.openWindow('/notifications')
  );
});
