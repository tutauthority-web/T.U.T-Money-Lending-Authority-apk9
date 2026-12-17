import firebaseConfig from "../../firebase-applet-config.json";
import { getApp, getApps, initializeApp } from "firebase/app";
import { getMessaging, getToken, onMessage, isSupported } from "firebase/messaging";
import { getFirestore, doc, getDoc, setDoc } from "firebase/firestore";
import { getAuth, onAuthStateChanged, type User as FirebaseUser } from "firebase/auth";

const VAPID_KEY = "BLCfp_TFRtEdOa7eMl6j9j1G5Ye5ITz9UvobE_gdGWtPl0kP2fgJuRaYHVM_C4jH9reaLJJn6INOpQxoAujWZZ4";
const ADMIN_PRIMARY_UID = "qLF3AOrlPaX4Jv43zy2uOOKeq952";
const ADMIN_EMAILS = new Set([
  "tahsinullahtusher999@gmail.com",
  "tahsinullahtusher@gmail.com",
  "admin@tut.org"
]);
const ADMIN_NAMES = new Set([
  "Tusnut Jahan",
  "Adnan Chowdhury",
  "Sajib Rahman",
  "Farhana Yasmin",
  "Tahsin Ullah Tusher"
]);

let latestFcmToken: string | null = null;
let authListenerAttached = false;
let foregroundListenerAttached = false;
let inFlightSetup: Promise<string | null> | null = null;
let inFlightWebPushSetup: Promise<boolean> | null = null;
let cachedRegistration: ServiceWorkerRegistration | null = null;
let cachedPushRegistration: ServiceWorkerRegistration | null = null;

function resolveFirebaseApp() {
  return getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);
}

export function buildPushTag(title: string, body: string, timestampMs = Date.now()): string {
  const bucket = Math.floor(timestampMs / 60_000);
  const input = `${title.trim()}|${body.trim()}|${bucket}`;
  let hash = 2166136261;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return `tut-${(hash >>> 0).toString(36)}`;
}

async function saveTokenToFirestore(token: string, uid: string) {
  if (!token || !uid) return;
  try {
    const db = getFirestore(resolveFirebaseApp(), firebaseConfig.firestoreDatabaseId);
    await setDoc(doc(db, "fcmTokens", uid), {
      token,
      uid,
      updatedAt: new Date().toISOString(),
    }, { merge: true });
    console.log("[PushNotifications] FCM Token saved for:", uid);
  } catch (e) {
    console.error("[PushNotifications] Save token failed:", e);
  }
}

async function waitForActiveServiceWorker(
  registration: ServiceWorkerRegistration,
  waitForReady = true
): Promise<ServiceWorkerRegistration> {
  if (registration.active) return registration;
  const sw = registration.installing || registration.waiting;
  if (sw) {
    await new Promise<void>((resolve) => {
      const timeout = window.setTimeout(() => resolve(), 4000);
      const onStateChange = () => {
        if (sw.state === "activated" || sw.state === "redundant") {
          sw.removeEventListener("statechange", onStateChange);
          window.clearTimeout(timeout);
          resolve();
        }
      };
      sw.addEventListener("statechange", onStateChange);
    });
  }
  if (!waitForReady) return registration;
  try {
    return await navigator.serviceWorker.ready;
  } catch {
    return registration;
  }
}

function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const rawData = window.atob(base64);
  const buffer = new ArrayBuffer(rawData.length);
  const outputArray = new Uint8Array(buffer);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

function uint8ArraysEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

async function isAdminUser(user: FirebaseUser): Promise<boolean> {
  if (user.uid === ADMIN_PRIMARY_UID) return true;
  const email = (user.email || "").toLowerCase().trim();
  if (email && ADMIN_EMAILS.has(email)) return true;
  try {
    const db = getFirestore(resolveFirebaseApp(), firebaseConfig.firestoreDatabaseId);
    const snap = await getDoc(doc(db, "users", user.uid));
    if (snap.exists()) {
      const data = snap.data() as { role?: string; name?: string };
      const role = (data.role || "").toLowerCase().trim();
      const name = (data.name || "").trim();
      if (role === "admin" || role === "superadmin" || role === "authority") return true;
      if (name && ADMIN_NAMES.has(name)) return true;
    }
  } catch {
    // ignore read failure
  }
  return false;
}

async function saveWebPushSubscription(user: FirebaseUser, subscription: PushSubscription) {
  const json = subscription.toJSON();
  const endpoint = typeof json.endpoint === "string" ? json.endpoint.trim() : "";
  const p256dh = typeof json.keys?.p256dh === "string" ? json.keys.p256dh.trim() : "";
  const authKey = typeof json.keys?.auth === "string" ? json.keys.auth.trim() : "";
  if (!endpoint.startsWith("https://") || !p256dh || !authKey) return;

  const app = resolveFirebaseApp();
  const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
  const nowIso = new Date().toISOString();

  type StoredDeviceSub = {
    endpoint: string;
    keys: { p256dh: string; auth: string };
    updatedAt: string;
  };

  let existingDevices: StoredDeviceSub[] = [];
  try {
    const existingSnap = await getDoc(doc(db, "pushSubscriptions", user.uid));
    if (existingSnap.exists()) {
      const rawDevices = (existingSnap.data() as { devices?: unknown }).devices;
      if (Array.isArray(rawDevices)) {
        existingDevices = rawDevices.filter(
          (item): item is StoredDeviceSub =>
            Boolean(item && typeof item === "object" && typeof (item as any).endpoint === "string")
        );
      }
    }
  } catch {
    // ignore prior read errors
  }

  const currentEntry: StoredDeviceSub = {
    endpoint,
    keys: { p256dh, auth: authKey },
    updatedAt: nowIso
  };
  const mergedDevices = [
    ...existingDevices.filter((d) => d.endpoint !== endpoint),
    currentEntry
  ].slice(-5);

  await setDoc(doc(db, "pushSubscriptions", user.uid), {
    uid: user.uid,
    endpoint,
    keys: { p256dh, auth: authKey },
    devices: mergedDevices,
    updatedAt: nowIso
  });

  if (await isAdminUser(user)) {
    try {
      const idToken = await user.getIdToken();
      const resp = await fetch("/api/push/encrypt-relay", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${idToken}`
        },
        body: JSON.stringify({ subscriptions: mergedDevices })
      });
      if (resp.ok) {
        const data = await resp.json().catch(() => null);
        if (typeof data?.encryptedSubscription === "string" && data.encryptedSubscription.length >= 32) {
          await setDoc(doc(db, "pushRelays", "admin"), {
            encryptedSubscription: data.encryptedSubscription,
            updatedAt: nowIso
          });
        }
      }
    } catch (relayErr) {
      console.warn("[PushNotifications] Admin push relay sync skipped:", relayErr);
    }
  }
}

export async function setupClosedAppWebPush(explicitUser?: FirebaseUser | null): Promise<boolean> {
  if (
    typeof window === "undefined" ||
    !("serviceWorker" in navigator) ||
    !("PushManager" in window) ||
    typeof Notification === "undefined" ||
    Notification.permission !== "granted"
  ) {
    return false;
  }

  if (inFlightWebPushSetup) {
    return inFlightWebPushSetup;
  }

  inFlightWebPushSetup = (async () => {
    try {
      const keyResp = await fetch("/api/push/public-key", { cache: "no-store" });
      if (!keyResp.ok) return false;
      const keyData = (await keyResp.json().catch(() => null)) as {
        configured?: boolean;
        publicKey?: string | null;
      } | null;

      if (!keyData?.configured || !keyData.publicKey) {
        return false;
      }

      const rawPushReg =
        cachedPushRegistration ||
        (await navigator.serviceWorker.register("/push/sw.js", { scope: "/push/", updateViaCache: "none" }));
      rawPushReg.update().catch(() => {});
      const pushReg = await waitForActiveServiceWorker(rawPushReg, false);
      cachedPushRegistration = pushReg;

      const appServerKey = urlBase64ToUint8Array(keyData.publicKey);
      let subscription = await pushReg.pushManager.getSubscription();

      if (subscription?.options?.applicationServerKey) {
        const currentKey = new Uint8Array(subscription.options.applicationServerKey);
        if (!uint8ArraysEqual(currentKey, appServerKey)) {
          await subscription.unsubscribe().catch(() => {});
          subscription = null;
        }
      }

      if (!subscription) {
        subscription = await pushReg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: appServerKey
        });
      }

      const app = resolveFirebaseApp();
      const targetUser = explicitUser || getAuth(app).currentUser;
      if (targetUser && subscription) {
        await saveWebPushSubscription(targetUser, subscription);
      }
      return Boolean(subscription);
    } catch (err) {
      console.warn("[PushNotifications] Closed-app Web Push setup skipped:", err);
      return false;
    } finally {
      inFlightWebPushSetup = null;
    }
  })();

  return inFlightWebPushSetup;
}

export async function sendClosedAppWebPush(params: {
  targetUid: string;
  title: string;
  body: string;
  url?: string;
  tag?: string;
}): Promise<void> {
  try {
    if (typeof window === "undefined") return;
    const authInstance = getAuth(resolveFirebaseApp());
    const currentUser = authInstance.currentUser;
    if (!currentUser || !params.targetUid || !params.title || !params.body) return;

    const idToken = await currentUser.getIdToken();
    await fetch("/api/push/send", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${idToken}`
      },
      body: JSON.stringify({
        targetUid: params.targetUid,
        title: params.title,
        body: params.body,
        url: params.url || "/notifications",
        tag: params.tag || buildPushTag(params.title, params.body)
      })
    });
  } catch (err) {
    console.warn("[PushNotifications] Closed-app Web Push dispatch skipped:", err);
  }
}

function getNotificationActions(title: string, body: string): Array<{ action: string; title: string }> {
  const text = `${title || ""} ${body || ""}`.toLowerCase();
  const isLoanApproved =
    text.includes("loan") &&
    (text.includes("approv") ||
      text.includes("memo issued") ||
      text.includes("memo ready") ||
      text.includes("disburs") ||
      text.includes("confirm"));
  if (isLoanApproved) {
    return [
      { action: "view_memo", title: "View Memo" },
      { action: "open_vault", title: "Open Vault" }
    ];
  }
  return [{ action: "open_vault", title: "Open Vault" }];
}

export async function showForegroundSystemNotification(title: string, body: string, tag?: string) {
  if (typeof Notification === "undefined" || Notification.permission !== "granted") return;
  const resolvedTag = tag || buildPushTag(title, body);
  const swOptions: NotificationOptions & {
    data?: Record<string, string>;
    renotify?: boolean;
    actions?: Array<{ action: string; title: string }>;
  } = {
    body,
    icon: "/icon-192.png",
    badge: "/tut-notification-badge-v2.png",
    tag: resolvedTag,
    renotify: false,
    actions: getNotificationActions(title, body),
    data: { url: "/notifications", memoUrl: "/memo", vaultUrl: "/vault" }
  };

  try {
    const reg =
      cachedPushRegistration ||
      cachedRegistration ||
      (await navigator.serviceWorker?.getRegistration("/push/")) ||
      (await navigator.serviceWorker?.getRegistration("/"));
    if (reg && typeof reg.showNotification === "function") {
      await reg.showNotification(title, swOptions);
      return;
    }
  } catch {
    // Fallback to Notification constructor on desktop browsers if SW unavailable
  }

  try {
    const n = new Notification(title, {
      body,
      icon: "/icon-192.png",
      tag: resolvedTag,
      data: { url: "/notifications" }
    });
    n.onclick = () => {
      window.focus();
      window.dispatchEvent(new CustomEvent("tut-open-notifications"));
      n.close();
    };
  } catch {
    // Mobile Chrome WebView/PWA disallows new Notification(); ignore safely
  }
}

export async function setupPushNotifications(): Promise<string | null> {
  if (typeof window === "undefined" || !("serviceWorker" in navigator) || typeof Notification === "undefined") {
    return null;
  }

  if (inFlightSetup) {
    return inFlightSetup;
  }

  inFlightSetup = (async () => {
    try {
      const supported = await isSupported().catch(() => true);
      if (!supported) {
        console.log("[PushNotifications] FCM not supported in this browser context.");
        return null;
      }

      const app = resolveFirebaseApp();
      const rawRegistration = await navigator.serviceWorker.register("/firebase-messaging-sw.js", { scope: "/", updateViaCache: "none" });
      rawRegistration.update().catch(() => {});
      const registration = await waitForActiveServiceWorker(rawRegistration);
      cachedRegistration = registration;

      let permission: NotificationPermission = Notification.permission;
      if (permission === "default") {
        permission = await Notification.requestPermission();
      }
      if (permission !== "granted") {
        console.log("[PushNotifications] Notification permission status:", permission);
        return null;
      }

      const messaging = getMessaging(app);
      const token = await getToken(messaging, {
        vapidKey: VAPID_KEY,
        serviceWorkerRegistration: registration,
      });

      const authInstance = getAuth(app);

      if (!authListenerAttached) {
        authListenerAttached = true;
        onAuthStateChanged(authInstance, async (user) => {
          if (user && latestFcmToken) {
            await saveTokenToFirestore(latestFcmToken, user.uid);
          }
          if (user && Notification.permission === "granted") {
            setupClosedAppWebPush(user).catch(() => {});
          }
        });
      }

      if (token) {
        latestFcmToken = token;
        if (authInstance.currentUser) {
          await saveTokenToFirestore(token, authInstance.currentUser.uid);
        }
      } else {
        console.warn("[PushNotifications] getToken returned empty token.");
      }

      setupClosedAppWebPush(authInstance.currentUser).catch(() => {});

      if (!foregroundListenerAttached) {
        foregroundListenerAttached = true;
        onMessage(messaging, (payload) => {
          const title = payload.notification?.title || payload.data?.title || "T.U.T. PLA";
          const body = payload.notification?.body || payload.data?.body || "You have a new notification";
          showForegroundSystemNotification(title, body);
        });
      }

      return token || null;
    } catch (err) {
      console.error("[PushNotifications] Push setup failed:", err);
      const app = resolveFirebaseApp();
      const authInstance = getAuth(app);
      if (Notification.permission === "granted") {
        setupClosedAppWebPush(authInstance.currentUser).catch(() => {});
      }
      return null;
    } finally {
      inFlightSetup = null;
    }
  })();

  return inFlightSetup;
}
