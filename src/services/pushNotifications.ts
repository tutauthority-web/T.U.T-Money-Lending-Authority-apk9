import firebaseConfig from "../../firebase-applet-config.json";
import { getApp, getApps, initializeApp } from "firebase/app";
import { getMessaging, getToken, onMessage, isSupported } from "firebase/messaging";
import { getFirestore, doc, setDoc } from "firebase/firestore";
import { getAuth, onAuthStateChanged } from "firebase/auth";

const VAPID_KEY = "BLCfp_TFRtEdOa7eMl6j9j1G5Ye5ITz9UvobE_gdGWtPl0kP2fgJuRaYHVM_C4jH9reaLJJn6INOpQxoAujWZZ4";

let latestFcmToken: string | null = null;
let authListenerAttached = false;
let foregroundListenerAttached = false;
let inFlightSetup: Promise<string | null> | null = null;
let cachedRegistration: ServiceWorkerRegistration | null = null;

function resolveFirebaseApp() {
  return getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);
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

async function waitForActiveServiceWorker(registration: ServiceWorkerRegistration): Promise<ServiceWorkerRegistration> {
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
  try {
    return await navigator.serviceWorker.ready;
  } catch {
    return registration;
  }
}

export async function showForegroundSystemNotification(title: string, body: string) {
  if (typeof Notification === "undefined" || Notification.permission !== "granted") return;
  const options: NotificationOptions & { data?: Record<string, string> } = {
    body,
    icon: "/icon-192.png",
    badge: "/icon-192.png",
    data: { url: "/notifications" }
  };

  try {
    const reg = cachedRegistration || (await navigator.serviceWorker?.getRegistration("/"));
    if (reg && typeof reg.showNotification === "function") {
      await reg.showNotification(title, options);
      return;
    }
  } catch {
    // Fallback to Notification constructor on desktop browsers if SW unavailable
  }

  try {
    const n = new Notification(title, options);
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
      const rawRegistration = await navigator.serviceWorker.register("/firebase-messaging-sw.js", { scope: "/" });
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

      if (!token) {
        console.warn("[PushNotifications] getToken returned empty token.");
        return null;
      }

      latestFcmToken = token;

      const authInstance = getAuth(app);
      if (authInstance.currentUser) {
        await saveTokenToFirestore(token, authInstance.currentUser.uid);
      }

      if (!authListenerAttached) {
        authListenerAttached = true;
        onAuthStateChanged(authInstance, async (user) => {
          if (user && latestFcmToken) {
            await saveTokenToFirestore(latestFcmToken, user.uid);
          }
        });
      }

      if (!foregroundListenerAttached) {
        foregroundListenerAttached = true;
        onMessage(messaging, (payload) => {
          const title = payload.notification?.title || payload.data?.title || "T.U.T. PLA";
          const body = payload.notification?.body || payload.data?.body || "You have a new notification";
          showForegroundSystemNotification(title, body);
        });
      }

      return token;
    } catch (err) {
      console.error("[PushNotifications] Push setup failed:", err);
      return null;
    } finally {
      inFlightSetup = null;
    }
  })();

  return inFlightSetup;
}
