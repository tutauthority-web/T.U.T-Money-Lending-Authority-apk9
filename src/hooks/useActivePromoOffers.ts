import { useEffect, useState } from "react";
import { collection, onSnapshot, type Firestore } from "firebase/firestore";
import type { PricingOfferLike } from "../utils/subscriptionPricing";

/**
 * Subscribes live to `promo_offers` so pricing across the Premium page,
 * checkout flows, and dashboard updates immediately when admin creates, edits,
 * pauses, or deletes an offer. Also ticks `nowMs` every 30s so expired offers
 * automatically revert prices to normal with no reload or manual action.
 */
export function useActivePromoOffers(db: Firestore | null | undefined) {
  const [offers, setOffers] = useState<PricingOfferLike[]>([]);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    if (!db) {
      setOffers([]);
      setLoaded(true);
      return;
    }

    const unsub = onSnapshot(
      collection(db, "promo_offers"),
      (snap) => {
        const list = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<PricingOfferLike, "id">)
        }));
        setOffers(list);
        setLoaded(true);
      },
      () => {
        setOffers([]);
        setLoaded(true);
      }
    );

    return () => unsub();
  }, [db]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      setNowMs(Date.now());
    }, 30000);
    return () => window.clearInterval(timer);
  }, []);

  return { offers, nowMs, loaded };
}
