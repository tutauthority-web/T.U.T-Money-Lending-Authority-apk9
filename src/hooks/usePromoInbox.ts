import { useEffect, useState, useCallback } from "react";
import { collection, doc, limit, onSnapshot, query, updateDoc, where, type Firestore } from "firebase/firestore";
import { getAuth } from "firebase/auth";
import type { PromoInboxItem } from "../utils/promoNotificationEngine";

export function usePromoInbox(
  db: Firestore | null | undefined,
  profile: {
    uid?: string;
    subscriptionTier?: string;
    promoNotificationsEnabled?: boolean;
  } | null | undefined
) {
  const [items, setItems] = useState<PromoInboxItem[]>([]);

  useEffect(() => {
    if (!db || !profile?.uid || profile.promoNotificationsEnabled === false) {
      setItems([]);
      return;
    }

    const q = query(
      collection(db, "promo_inbox"),
      where("userId", "==", profile.uid),
      limit(20)
    );

    const unsub = onSnapshot(
      q,
      (snap) => {
        const currentTier = String(profile.subscriptionTier || "bronze").toLowerCase();
        const isPaid = currentTier.includes("silver") || currentTier.includes("gold");
        const isGold = currentTier.includes("gold");
        const nowMs = Date.now();

        const filtered = snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<PromoInboxItem, "id">) }))
          .filter((item) => {
            if (item.dismissed) return false;
            if (item.offerEndAt && Number.isFinite(new Date(item.offerEndAt).getTime())) {
              if (new Date(item.offerEndAt).getTime() <= nowMs) return false;
            }
            // Stop showing purchase promos immediately once member upgraded
            if (item.campaignId === "subscription_purchase" && isPaid) return false;
            // Never show Silver promo to a Gold member
            if (isGold && item.tierAccent === "silver" && item.campaignId !== "deposit_reminder") {
              return false;
            }
            return true;
          })
          .sort((a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime());

        setItems(filtered.slice(0, 5));
      },
      () => {
        setItems([]);
      }
    );

    return () => unsub();
  }, [db, profile?.uid, profile?.subscriptionTier, profile?.promoNotificationsEnabled]);

  const trackEvent = useCallback(
    async (inboxId: string, eventType: "click" | "dismiss") => {
      if (!inboxId || !db) return;
      try {
        const authUser = getAuth().currentUser;
        const idToken = authUser ? await authUser.getIdToken().catch(() => null) : null;
        if (idToken) {
          await fetch("/api/promotions/track-event", {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${idToken}`
            },
            body: JSON.stringify({ inboxId, eventType })
          }).catch(() => null);
        } else {
          await updateDoc(doc(db, "promo_inbox", inboxId), {
            read: true,
            ...(eventType === "click" ? { clicked: true } : { dismissed: true })
          }).catch(() => {});
        }
      } catch {
        // Non-blocking analytics
      }
    },
    [db]
  );

  const handleAction = useCallback(
    (targetUrl: string, inboxId?: string) => {
      if (inboxId) {
        trackEvent(inboxId, "click");
      }
      window.dispatchEvent(
        new CustomEvent("tut-navigate-notification", {
          detail: { url: targetUrl }
        })
      );
    },
    [trackEvent]
  );

  const handleDismiss = useCallback(
    (inboxId?: string) => {
      if (!inboxId) return;
      setItems((prev) => prev.filter((item) => item.id !== inboxId));
      trackEvent(inboxId, "dismiss");
    },
    [trackEvent]
  );

  return { promoItems: items, handlePromoAction: handleAction, handlePromoDismiss: handleDismiss };
}
