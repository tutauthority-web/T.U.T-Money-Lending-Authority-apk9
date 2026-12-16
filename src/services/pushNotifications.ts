import firebaseConfig from "../../firebase-applet-config.json";
import { getApp } from "firebase/app";
import { getMessaging, getToken, onMessage } from "firebase/messaging";
import { getFirestore, doc, setDoc } from "firebase/firestore";
import { getAuth, onAuthStateChanged } from "firebase/auth";

const VAPID_KEY = "BLCfp_TFRtEdOa7eMl6j9j1G5Ye5ITz9UvobE_gdGWtPl0kP2fgJuRaYHVM_C4jH9reaLJJn6INOpQxoAujWZZ4";

async function saveTokenToFirestore(token: string, uid: string) {
  try {
    const db = getFirestore(getApp(), firebaseConfig.firestoreDatabaseId);
    await setDoc(doc(db, "fcmTokens", uid), {
      token: token,
      uid: uid,
      updatedAt: new Date().toISOString(),
    }, { merge: true });
    console.log("FCM Token saved for:", uid);
  } catch (e) {
    console.log("Save token failed:", e);
  }
}

export async function setupPushNotifications() {
  try {
    const app = getApp();
    const registration = await navigator.serviceWorker.register("/firebase-messaging-sw.js");

    const permission = await Notification.requestPermission();
    if (permission !== "granted") return null;

    const messaging = getMessaging(app);
    const token = await getToken(messaging, {
      vapidKey: VAPID_KEY,
      serviceWorkerRegistration: registration,
    });

    if (!token) return null;

    // যদি ইউজার আগেই লগইন থাকে, এখনই সেভ করো
    const currentUser = getAuth(app).currentUser;
    if (currentUser) {
      await saveTokenToFirestore(token, currentUser.uid);
    }

    // যদি ইউজার পরে লগইন করে, তখন সেভ করো - এটাই আসল ফিক্স
    onAuthStateChanged(getAuth(app), async (user) => {
      if (user) {
        await saveTokenToFirestore(token, user.uid);
      }
    });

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
