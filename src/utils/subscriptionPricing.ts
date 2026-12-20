/**
 * Single shared source of truth for subscription pricing across:
 * - Promotional notifications & in-app promo cards
 * - Premium / Membership catalog page
 * - Checkout / payment pages & billing breakdowns
 * - Server-side purchase validation & snapshotting
 * - Admin payment verification
 *
 * Rules:
 * - Base prices come from Verified Tier Pricing (Bronze ৳0, Silver ৳50, Gold ৳100).
 * - Borrowing limits remain unchanged (Bronze ৳500, Silver ৳1,500, Gold ৳2,500).
 * - Offers never stack; when multiple active offers apply, only the single
 *   highest discountPercent is applied.
 * - Multi-month duration discounts do not stack on top of admin offers; the single
 *   highest discount applies so advertised prices always match payable amounts.
 * - Payable amount is always rounded to a whole taka.
 */

export type SubscriptionTierKey = "bronze" | "silver" | "gold";
export type PaidSubscriptionTierKey = "silver" | "gold";
export type PromoOfferAppliesTo = "silver" | "gold" | "all";

export interface VerifiedTierConfig {
  key: SubscriptionTierKey;
  label: string;
  monthlyPrice: number;
  borrowingLimit: number;
}

export const VERIFIED_TIER_CONFIG: Record<SubscriptionTierKey, VerifiedTierConfig> = {
  bronze: {
    key: "bronze",
    label: "Bronze",
    monthlyPrice: 0,
    borrowingLimit: 500
  },
  silver: {
    key: "silver",
    label: "Silver",
    monthlyPrice: 50,
    borrowingLimit: 1500
  },
  gold: {
    key: "gold",
    label: "Gold",
    monthlyPrice: 100,
    borrowingLimit: 2500
  }
};

export const VERIFIED_TIER_BASE_PRICES: Record<SubscriptionTierKey, number> = {
  bronze: 0,
  silver: 50,
  gold: 100
};

export const VERIFIED_TIER_LIMITS: Record<SubscriptionTierKey, number> = {
  bronze: 500,
  silver: 1500,
  gold: 2500
};

export interface SubscriptionDurationOption {
  dur: 1 | 3 | 6 | 12;
  name: string;
  off: number;
}

export const SUBSCRIPTION_DURATION_OPTIONS: SubscriptionDurationOption[] = [
  { dur: 1, name: "Monthly", off: 0 },
  { dur: 3, name: "Quarter", off: 10 },
  { dur: 6, name: "Semi Annual", off: 15 },
  { dur: 12, name: "Annual", off: 20 }
];

export interface PricingOfferLike {
  id: string;
  title: string;
  titleBn?: string;
  descriptionBn?: string;
  discountPercent: number;
  eligibleTiers: SubscriptionTierKey[];
  /** Which subscription tier(s) this offer discounts (separate from notification targetTier). */
  appliesTo?: PromoOfferAppliesTo;
  /** Which tier the promotional notification highlights. */
  targetTier?: PaidSubscriptionTierKey;
  startAt: string;
  endAt: string;
  active: boolean;
}

export interface ComputedSubscriptionPricing {
  tier: SubscriptionTierKey;
  durationMonths: 1 | 3 | 6 | 12;
  baseMonthly: number;
  basePrice: number;
  discountPercent: number;
  discountAmount: number;
  discountedPrice: number;
  lateBuffer: number;
  payableAmount: number;
  hasActiveOffer: boolean;
  discountSource: "offer" | "duration" | "none";
  offerId: string | null;
  offerTitle: string | null;
  offerEndAt: string | null;
  discountBadgeBn: string;
  offerEndBn: string;
  label: string;
}

export interface SubscriptionPricingSnapshot {
  offerId: string | null;
  offerTitle: string | null;
  basePrice: number;
  discountPercent: number;
  discountAmount: number;
  payableAmount: number;
  offerEndAt: string | null;
  pricingSnapshotAt: string;
}

export interface SnapshotVerificationResult {
  expectedPayable: number;
  basePrice: number;
  discountPercent: number;
  discountAmount: number;
  offerId: string | null;
  offerTitle: string | null;
  offerEndAt: string | null;
  paidAmount: number;
  delta: number;
  isUnderpaid: boolean;
  isOverpaid: boolean;
  honoredSnapshot: boolean;
  offerExpiredSinceSubmit: boolean;
}

const BANGLA_DIGITS = ["০", "১", "২", "৩", "৪", "৫", "৬", "৭", "৮", "৯"];

export function toBanglaDigits(value: number | string): string {
  return String(value).replace(/\d/g, (digit) => BANGLA_DIGITS[Number(digit)] ?? digit);
}

export function formatDiscountBadgeBn(discountPercent: number): string {
  const pct = Math.max(0, Math.min(90, Math.round(Number(discountPercent) || 0)));
  if (pct <= 0) return "";
  return `${toBanglaDigits(pct)}% ছাড়`;
}

export function formatOfferEndBn(iso?: string | null): string {
  if (!iso) return "";
  const ms = new Date(iso).getTime();
  if (!Number.isFinite(ms)) return "";
  try {
    const formatted = new Intl.DateTimeFormat("bn-BD", {
      timeZone: "Asia/Dhaka",
      day: "numeric",
      month: "long",
      hour: "numeric",
      minute: "2-digit"
    }).format(new Date(ms));
    return `শেষ ${formatted}`;
  } catch {
    return "";
  }
}

export function normalizeTierKey(raw?: string | null): SubscriptionTierKey {
  const v = String(raw || "").trim().toLowerCase();
  if (v === "gold" || v.includes("gold")) return "gold";
  if (v === "silver" || v.includes("silver")) return "silver";
  return "bronze";
}

export function normalizeDurationMonths(raw?: number | string | null): 1 | 3 | 6 | 12 {
  const n = Number(raw);
  if (n === 12) return 12;
  if (n === 6) return 6;
  if (n === 3) return 3;
  return 1;
}

export function getDurationDiscountPercent(durationMonths: number): number {
  const d = normalizeDurationMonths(durationMonths);
  const opt = SUBSCRIPTION_DURATION_OPTIONS.find((item) => item.dur === d);
  return opt ? opt.off : 0;
}

export function resolveOfferAppliesTo(
  offer: Pick<PricingOfferLike, "appliesTo" | "targetTier">
): PromoOfferAppliesTo {
  if (offer.appliesTo === "silver" || offer.appliesTo === "gold" || offer.appliesTo === "all") {
    return offer.appliesTo;
  }
  if (offer.targetTier === "silver" || offer.targetTier === "gold") {
    return offer.targetTier;
  }
  return "all";
}

export function computeRoundedDiscountedAmount(baseAmount: number, discountPercent: number): number {
  const safeBase = Math.max(0, Math.round(Number(baseAmount) || 0));
  const pct = Math.max(0, Math.min(90, Number(discountPercent) || 0));
  if (pct <= 0) return safeBase;
  return Math.max(0, Math.round(safeBase * (1 - pct / 100)));
}

/**
 * Returns the single highest active, unexpired offer applicable to:
 * - the member's current tier (`eligibleTiers`)
 * - the subscription tier being purchased (`appliesTo`: silver | gold | all)
 *
 * Overlapping offers NEVER stack. Tie-breaker: soonest `endAt`.
 */
export function resolveApplicableOffer(
  offers: PricingOfferLike[] | null | undefined,
  memberTier: string | null | undefined,
  targetTier: string | null | undefined,
  now: Date | number | string = new Date()
): PricingOfferLike | null {
  const normTarget = normalizeTierKey(targetTier);
  if (normTarget === "bronze") return null;

  const normMember = normalizeTierKey(memberTier);
  const nowMs = now instanceof Date ? now.getTime() : new Date(now).getTime();
  if (!Number.isFinite(nowMs)) return null;

  const eligible = (offers || []).filter((offer) => {
    if (!offer || !offer.active) return false;
    const startMs = new Date(offer.startAt).getTime();
    const endMs = new Date(offer.endAt).getTime();
    if (!Number.isFinite(startMs) || !Number.isFinite(endMs)) return false;
    if (nowMs < startMs || nowMs >= endMs) return false;

    const pct = Number(offer.discountPercent || 0);
    if (!Number.isFinite(pct) || pct <= 0 || pct > 90) return false;

    const eligibleList = Array.isArray(offer.eligibleTiers)
      ? offer.eligibleTiers.map((t) => normalizeTierKey(t))
      : [];
    if (!eligibleList.includes(normMember)) return false;

    const appliesTo = resolveOfferAppliesTo(offer);
    return appliesTo === "all" || appliesTo === normTarget;
  });

  if (eligible.length === 0) return null;

  eligible.sort((a, b) => {
    const pctDiff = Number(b.discountPercent || 0) - Number(a.discountPercent || 0);
    if (pctDiff !== 0) return pctDiff;
    return new Date(a.endAt).getTime() - new Date(b.endAt).getTime();
  });

  return eligible[0];
}

/**
 * Single authoritative pricing calculation function for every screen and API route.
 */
export function computeSubscriptionPricing(params: {
  targetTier: string | null | undefined;
  memberTier?: string | null | undefined;
  offers?: PricingOfferLike[] | null | undefined;
  durationMonths?: number | null | undefined;
  includeLateBuffer?: boolean;
  now?: Date | number | string;
}): ComputedSubscriptionPricing {
  const tier = normalizeTierKey(params.targetTier);
  const durationMonths = normalizeDurationMonths(params.durationMonths);
  const baseMonthly = VERIFIED_TIER_BASE_PRICES[tier];

  if (tier === "bronze") {
    return {
      tier: "bronze",
      durationMonths,
      baseMonthly: 0,
      basePrice: 0,
      discountPercent: 0,
      discountAmount: 0,
      discountedPrice: 0,
      lateBuffer: 0,
      payableAmount: 0,
      hasActiveOffer: false,
      discountSource: "none",
      offerId: null,
      offerTitle: null,
      offerEndAt: null,
      discountBadgeBn: "",
      offerEndBn: "",
      label: "Bronze Basic (100% Free Tier)"
    };
  }

  const basePrice = Math.round(baseMonthly * durationMonths);
  const durationDiscountPct = getDurationDiscountPercent(durationMonths);
  const activeOffer = resolveApplicableOffer(
    params.offers,
    params.memberTier,
    tier,
    params.now ?? new Date()
  );
  const offerDiscountPct = activeOffer
    ? Math.max(0, Math.min(90, Number(activeOffer.discountPercent || 0)))
    : 0;

  let discountPercent = 0;
  let discountSource: "offer" | "duration" | "none" = "none";
  let appliedOffer: PricingOfferLike | null = null;

  // Never stack offers; pick the single highest valid discount percentage.
  if (offerDiscountPct > 0 && offerDiscountPct >= durationDiscountPct) {
    discountPercent = offerDiscountPct;
    discountSource = "offer";
    appliedOffer = activeOffer;
  } else if (durationDiscountPct > 0) {
    discountPercent = durationDiscountPct;
    discountSource = "duration";
  }

  const discountedPrice = computeRoundedDiscountedAmount(basePrice, discountPercent);
  const discountAmount = Math.max(0, basePrice - discountedPrice);
  const lateBuffer = params.includeLateBuffer ? 10 : 0;
  const payableAmount = Math.max(0, discountedPrice + lateBuffer);

  const label = appliedOffer
    ? `${VERIFIED_TIER_CONFIG[tier].label} (${appliedOffer.titleBn || appliedOffer.title} - ${Math.round(discountPercent)}% off)`
    : durationMonths === 1
    ? `${VERIFIED_TIER_CONFIG[tier].label} (1-Month standard fee)`
    : `${VERIFIED_TIER_CONFIG[tier].label} (${durationMonths}-Month plan${discountPercent > 0 ? `, ${discountPercent}% off` : ""})`;

  return {
    tier,
    durationMonths,
    baseMonthly,
    basePrice,
    discountPercent,
    discountAmount,
    discountedPrice,
    lateBuffer,
    payableAmount,
    hasActiveOffer: Boolean(appliedOffer),
    discountSource,
    offerId: appliedOffer ? appliedOffer.id : null,
    offerTitle: appliedOffer ? appliedOffer.titleBn || appliedOffer.title : null,
    offerEndAt: appliedOffer ? appliedOffer.endAt : null,
    discountBadgeBn: discountPercent > 0 ? formatDiscountBadgeBn(discountPercent) : "",
    offerEndBn: appliedOffer ? formatOfferEndBn(appliedOffer.endAt) : "",
    label
  };
}

export function buildPricingSnapshot(
  pricing: ComputedSubscriptionPricing,
  nowIso: string = new Date().toISOString()
): SubscriptionPricingSnapshot {
  return {
    offerId: pricing.offerId,
    offerTitle: pricing.offerTitle,
    basePrice: pricing.basePrice,
    discountPercent: pricing.discountPercent,
    discountAmount: pricing.discountAmount,
    payableAmount: pricing.payableAmount,
    offerEndAt: pricing.offerEndAt,
    pricingSnapshotAt: nowIso
  };
}

/**
 * Resolves the expected payable amount for admin payment verification.
 * Always honors the immutable pricing snapshot created at purchase start,
 * even if the promotional offer expired while payment was pending.
 */
export function resolveExpectedPayableFromSnapshot(
  txDoc: Record<string, any> | null | undefined,
  fallbackOffers: PricingOfferLike[] = [],
  memberTier: string | null | undefined = "bronze",
  now: Date | number | string = new Date()
): SnapshotVerificationResult {
  const safeTx = txDoc || {};
  const nowMs = now instanceof Date ? now.getTime() : new Date(now).getTime();
  const paidAmount = Math.max(0, Math.round(Number(safeTx.amount) || 0));

  const hasSnapshotPayable =
    typeof safeTx.payableAmount === "number" &&
    Number.isFinite(safeTx.payableAmount) &&
    safeTx.payableAmount >= 0;

  if (hasSnapshotPayable) {
    const expectedPayable = Math.round(Number(safeTx.payableAmount));
    const basePrice =
      typeof safeTx.basePrice === "number" && Number.isFinite(safeTx.basePrice)
        ? Math.round(Number(safeTx.basePrice))
        : expectedPayable;
    const discountPercent =
      typeof safeTx.discountPercent === "number" && Number.isFinite(safeTx.discountPercent)
        ? Math.max(0, Math.min(90, Number(safeTx.discountPercent)))
        : 0;
    const discountAmount =
      typeof safeTx.discountAmount === "number" && Number.isFinite(safeTx.discountAmount)
        ? Math.max(0, Math.round(Number(safeTx.discountAmount)))
        : Math.max(0, basePrice - expectedPayable);
    const offerEndAt = typeof safeTx.offerEndAt === "string" && safeTx.offerEndAt ? safeTx.offerEndAt : null;
    const offerExpiredSinceSubmit = Boolean(
      offerEndAt &&
        Number.isFinite(new Date(offerEndAt).getTime()) &&
        new Date(offerEndAt).getTime() <= nowMs
    );
    const delta = paidAmount - expectedPayable;

    return {
      expectedPayable,
      basePrice,
      discountPercent,
      discountAmount,
      offerId: typeof safeTx.offerId === "string" && safeTx.offerId ? safeTx.offerId : null,
      offerTitle: typeof safeTx.offerTitle === "string" && safeTx.offerTitle ? safeTx.offerTitle : null,
      offerEndAt,
      paidAmount,
      delta,
      isUnderpaid: delta < 0,
      isOverpaid: delta > 0,
      honoredSnapshot: true,
      offerExpiredSinceSubmit
    };
  }

  // Legacy transaction fallback (created before snapshot fields existed)
  const fallbackPricing = computeSubscriptionPricing({
    targetTier: safeTx.subscriptionTier || "silver",
    memberTier,
    offers: fallbackOffers,
    durationMonths: Number(safeTx.subscriptionMonths) || 1,
    includeLateBuffer: false,
    now
  });
  const legacyExpected = paidAmount > 0 ? paidAmount : fallbackPricing.payableAmount;
  const delta = paidAmount - legacyExpected;

  return {
    expectedPayable: legacyExpected,
    basePrice: fallbackPricing.basePrice,
    discountPercent: 0,
    discountAmount: 0,
    offerId: null,
    offerTitle: null,
    offerEndAt: null,
    paidAmount,
    delta,
    isUnderpaid: delta < 0,
    isOverpaid: delta > 0,
    honoredSnapshot: false,
    offerExpiredSinceSubmit: false
  };
}
