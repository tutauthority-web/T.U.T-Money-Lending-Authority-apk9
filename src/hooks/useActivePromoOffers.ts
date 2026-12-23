import { useEffect, useState } from "react";
import { collection, getDocs, limit, query, type Firestore } from "firebase/firestore";
import type { PricingOfferLike } from "../utils/subscriptionPricing";
import {
  getCachedConfig,
  isQuotaExceededError,
  recordApproxReads,
  setCachedConfig,
  triggerQuotaExceeded
} from "../utils/quotaCacheAndStats";

const PROMO_OFFERS_CACHE_KEY = "promo_offers";
const PROMO_OFFERS_TTL_MS = 30 * 60 * 1000;

/**
 * Loads active `promo_offers` once with a 30-minute localStorage cache (limit 20)
 * instead of holding an unbounded live onSnapshot listener on every user app open.
 * Still ticks `nowMs` every 30s locally so expired offers revert with zero reads.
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

    const cached = getCachedConfig<PricingOfferLike[]>(
      PROMO_OFFERS_CACHE_KEY,
      "v1",
      PROMO_OFFERS_TTL_MS
    );
    if (cached && Array.isArray(cached)) {
      setOffers(cached);
      setLoaded(true);
      return;
    }

    let active = true;
    getDocs(query(collection(db, "promo_offers"), limit(20)))
      .then((snap) => {
        if (!active) return;
        recordApproxReads(Math.max(1, snap.size));
        const list = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<PricingOfferLike, "id">)
        }));
        setOffers(list);
        setCachedConfig(PROMO_OFFERS_CACHE_KEY, "v1", list);
        setLoaded(true);
      })
      .catch((err) => {
        if (isQuotaExceededError(err)) triggerQuotaExceeded(err);
        if (active) {
          setOffers([]);
          setLoaded(true);
        }
      });

    return () => {
      active = false;
    };
  }, [db]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      setNowMs(Date.now());
    }, 30000);
    return () => window.clearInterval(timer);
  }, []);

  return { offers, nowMs, loaded };
}
