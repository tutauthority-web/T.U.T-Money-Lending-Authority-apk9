// Dedicated W3C Web Push Service Worker (scope: /push/) for true closed-app push notifications (v2-badge)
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

self.addEventListener('install', (event) => {
  event.waitUntil(self.skipWaiting());
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('push', (event) => {
  let title = 'T.U.T. PLA';
  let body = 'You have a new notification';
  let targetUrl = '/notifications';
  let tag = 'tut-web-push';

  if (event.data) {
    try {
      const payload = event.data.json();
      if (payload && typeof payload === 'object') {
        title = payload.title || payload.notification?.title || title;
        body = payload.body || payload.notification?.body || body;
        targetUrl = payload.url || payload.data?.url || targetUrl;
        tag = payload.tag || payload.data?.tag || `tut-${String(title).slice(0, 24)}`;
      }
    } catch {
      try {
        const text = event.data.text();
        if (text) body = text;
      } catch {}
    }
  }

  event.waitUntil(
    self.registration.showNotification(title, {
      body,
      icon: '/icon-192.png',
      badge: '/tut-notification-badge-v2.png',
      tag,
      renotify: false,
      actions: getNotificationActions(title, body),
      data: {
        url: targetUrl,
        memoUrl: '/memo',
        vaultUrl: '/vault'
      }
    })
  );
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
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      for (let i = 0; i < clientList.length; i++) {
        const client = clientList[i];
        if ('focus' in client) {
          client.postMessage({ type: messageType, action: event.action || null, url: targetUrl });
          return client.focus();
        }
      }
      return self.clients.openWindow(targetUrl);
    })
  );
});
