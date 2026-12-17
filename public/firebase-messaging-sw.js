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

self.addEventListener('install', (event) => {
  event.waitUntil(self.skipWaiting());
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

function isLoanApprovedNotification(title, body) {
  const text = `${title || ''} ${body || ''}`.toLowerCase();
  return text.includes('loan') && (
    text.includes('approv') ||
    text.includes('memo issued') ||
    text.includes('memo ready') ||
    text.includes('disburs') ||
    text.includes('confirm')
  );
}

function getNotificationActions(title, body) {
  if (isLoanApprovedNotification(title, body)) {
    return [
      { action: 'view_memo', title: 'View Memo' },
      { action: 'open_vault', title: 'Open Vault' }
    ];
  }
  return [
    { action: 'open_vault', title: 'Open Vault' }
  ];
}

function buildNotificationPayload(raw) {
  const title = raw?.notification?.title || raw?.data?.title || "T.U.T. PLA";
  const body = raw?.notification?.body || raw?.data?.body || "You have a new notification";
  const tag = raw?.data?.tag || raw?.fcmMessageId || `tut-${title.slice(0, 24)}`;
  return {
    title,
    options: {
      body,
      icon: "/icon-192.png",
      badge: "/tut-notification-badge-v2.png",
      tag,
      renotify: false,
      actions: getNotificationActions(title, body),
      data: {
        url: "/notifications",
        memoUrl: "/memo",
        vaultUrl: "/vault"
      }
    }
  };
}

messaging.onBackgroundMessage((payload) => {
  const { title, options } = buildNotificationPayload(payload);
  return self.registration.showNotification(title, options);
});

// Fallback for non-FCM or direct Web Push payloads; shares tag to avoid duplicate notifications
self.addEventListener('push', (event) => {
  if (!event.data) return;
  let parsed = null;
  try {
    parsed = event.data.json();
  } catch (e) {
    return;
  }
  // If standard FCM notification payload is present, Firebase compat messaging handles display
  if (parsed && (parsed.notification || parsed.fcmMessageId)) {
    return;
  }
  const { title, options } = buildNotificationPayload(parsed);
  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const notifData = event.notification.data || {};
  let targetUrl = notifData.url || '/notifications';
  let messageType = 'OPEN_NOTIFICATIONS';

  if (event.action === 'view_memo') {
    targetUrl = notifData.memoUrl || '/memo';
    messageType = 'OPEN_MEMO';
  } else if (event.action === 'open_vault') {
    targetUrl = notifData.vaultUrl || '/vault';
    messageType = 'OPEN_VAULT';
  } else if (targetUrl === '/memo') {
    messageType = 'OPEN_MEMO';
  } else if (targetUrl === '/vault') {
    messageType = 'OPEN_VAULT';
  }

  event.waitUntil(
    clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      for (let i = 0; i < clientList.length; i++) {
        const client = clientList[i];
        if ('focus' in client) {
          client.postMessage({ type: messageType, action: event.action || null, url: targetUrl });
          return client.focus();
        }
      }
      return clients.openWindow(targetUrl);
    })
  );
});
