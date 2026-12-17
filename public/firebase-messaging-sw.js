const SW_VERSION = '1.0.0';
const SHELL_CACHE = `tut-shell-v${SW_VERSION}`;
const ASSETS_CACHE = `tut-assets-v${SW_VERSION}`;
const CORE_SHELL_URLS = [
  '/index.html',
  '/icon-192.png',
  '/icon-512.png',
  '/tut-notification-badge-v2.png',
  '/favicon.ico',
  '/favicon-32x32.png',
];

let messaging = null;
try {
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

  messaging = firebase.messaging();
} catch (err) {
  // Fail gracefully when offline or if CDN scripts cannot be loaded immediately
  messaging = null;
}

// IMPORTANT: Never call self.skipWaiting() inside 'install'.
// Updates wait safely in background until client confirms or launches a fresh session.
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(SHELL_CACHE).then(async (cache) => {
      await Promise.all(
        CORE_SHELL_URLS.map((url) =>
          fetch(url, { cache: 'no-store' })
            .then((res) => {
              if (res && res.ok) {
                return cache.put(url, res);
              }
              return undefined;
            })
            .catch(() => undefined)
        )
      );
    }).catch(() => undefined)
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const cacheKeys = await caches.keys();
      await Promise.all(
        cacheKeys.map((key) => {
          if (key !== SHELL_CACHE && key !== ASSETS_CACHE) {
            return caches.delete(key);
          }
          return undefined;
        })
      );
      await self.clients.claim();
    })()
  );
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (!request || request.method !== 'GET') return;

  let url;
  try {
    url = new URL(request.url);
  } catch {
    return;
  }

  // Never intercept or cache cross-origin calls (Firebase, Google Auth, Firestore, FCM, fonts, etc.)
  if (url.origin !== self.location.origin) {
    return;
  }

  const pathname = url.pathname;

  // Never cache dynamic backend APIs, service worker scripts, or manifest
  if (
    pathname.startsWith('/api/') ||
    pathname === '/firebase-messaging-sw.js' ||
    pathname === '/sw.js' ||
    pathname === '/manifest.json' ||
    pathname.startsWith('/push/')
  ) {
    return;
  }

  // Network-first for HTML / SPA navigation routes so fresh app versions load cleanly online
  if (request.mode === 'navigate' || pathname === '/' || pathname === '/index.html') {
    event.respondWith(
      (async () => {
        try {
          const networkResponse = await fetch(request, { cache: 'no-store' });
          if (networkResponse && networkResponse.ok) {
            const shellCache = await caches.open(SHELL_CACHE);
            shellCache.put('/index.html', networkResponse.clone()).catch(() => {});
          }
          return networkResponse;
        } catch {
          const shellCache = await caches.open(SHELL_CACHE);
          const cachedShell = (await shellCache.match('/index.html')) || (await caches.match('/index.html'));
          if (cachedShell) return cachedShell;
          return new Response(
            '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>T.U.T. Private Lending Authority</title></head><body style="margin:0;background:#0a1128;color:#f8fafc;font-family:sans-serif;display:flex;align-items:center;justify-content:center;min-height:100vh;text-align:center;padding:24px;"><div><h2 style="margin:0 0 8px">ইন্টারনেট সংযোগ নেই</h2><p style="margin:0;color:#94a3b8;font-size:14px">অনুগ্রহ করে ইন্টারনেট সংযোগ পরীক্ষা করে পুনরায় চেষ্টা করুন।</p></div></body></html>',
            { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8' } }
          );
        }
      })()
    );
    return;
  }

  // Cache-first for Vite hashed bundles (/assets/*) and static local UI/icon assets
  const isStaticAsset =
    pathname.startsWith('/assets/') ||
    /\.(js|css|png|jpg|jpeg|svg|ico|webp|woff2?)$/i.test(pathname);

  if (isStaticAsset) {
    event.respondWith(
      (async () => {
        const cached = await caches.match(request);
        if (cached) return cached;
        try {
          const networkResponse = await fetch(request);
          if (networkResponse && networkResponse.ok && networkResponse.type === 'basic') {
            const assetsCache = await caches.open(ASSETS_CACHE);
            assetsCache.put(request, networkResponse.clone()).catch(() => {});
          }
          return networkResponse;
        } catch {
          return new Response('', { status: 504, statusText: 'Offline' });
        }
      })()
    );
  }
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
  const title = raw?.title || raw?.notification?.title || raw?.data?.title || "T.U.T. PLA";
  const body = raw?.body || raw?.notification?.body || raw?.data?.body || "You have a new notification";
  const targetUrl = raw?.url || raw?.data?.url || "/notifications";
  const tag = raw?.tag || raw?.data?.tag || raw?.fcmMessageId || `tut-${String(title).slice(0, 24)}`;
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
        url: targetUrl,
        memoUrl: "/memo",
        vaultUrl: "/vault"
      }
    }
  };
}

if (messaging) {
  messaging.onBackgroundMessage((payload) => {
    const { title, options } = buildNotificationPayload(payload);
    return self.registration.showNotification(title, options);
  });
}

// Unified push handler for closed-app W3C Web Push delivery & non-FCM payloads
self.addEventListener('push', (event) => {
  if (!event.data) return;
  let parsed = null;
  try {
    parsed = event.data.json();
  } catch {
    try {
      const text = event.data.text();
      if (text) parsed = { body: text };
    } catch {
      return;
    }
  }
  if (!parsed) return;
  // If Firebase compat messaging is active and payload is an FCM notification payload, let onBackgroundMessage display it
  if (messaging && (parsed.notification || parsed.fcmMessageId)) {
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
