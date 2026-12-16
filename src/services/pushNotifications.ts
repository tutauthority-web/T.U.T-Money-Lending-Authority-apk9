import { getMessaging, getToken, onMessage } from "firebase/messaging";
import { getFirestore, doc, setDoc } from "firebase/firestore";
import { getAuth } from "firebase/auth";
import { app } from "../firebase"; // <-- if your firebase file is in a different place, tell me its path

// 1. Get this from Firebase Console > Project Settings > Cloud Messaging > Web Push certificates > Generate key pair
const VAPID_KEY = "BLCfp_TFRtEdOa7eMl6j9j1G5Ye5ITz9UvobE_gdGWtPl0kP2fgJuRaYHVM_C4jH9reaLJJn6INOpQxoAujWZZ4";

export async function setupPushNotifications() {
  try {
    // Register the service worker we made in Step 1
    const registration = await navigator.serviceWorker.register("/firebase-messaging-sw.js");

    const permission = await Notification.requestPermission();
    if (permission !== "granted") {
      console.log("Notification permission denied");
      return null;
    }

    const messaging = getMessaging(app);
    const token = await getToken(messaging, {
      vapidKey: VAPID_KEY,
      serviceWorkerRegistration: registration,
    });

    if (token) {
      console.log("FCM Token:", token);
      // Save token so admin can send to this user later
      const user = getAuth(app).currentUser;
      if (user) {
        const db = getFirestore(app);
        await setDoc(doc(db, "fcmTokens", user.uid), {
          token: token,
          uid: user.uid,
          updatedAt: new Date().toISOString(),
        }, { merge: true });
      }
    }

    // Show notification when app is open
    onMessage(messaging, (payload) => {
      const title = payload.notification?.title || "T.U.T. PLA";
      const body = payload.notification?.body || "You have a new notification";
      new Notification(title, { body, icon: "/icon-192.png" });
    });

    return token;
  } catch (err) {
    console.log("Push setup failed:", err);
    return null;
  }
}
