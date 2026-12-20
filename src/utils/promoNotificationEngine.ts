import {
  VERIFIED_TIER_BASE_PRICES,
  VERIFIED_TIER_LIMITS,
  computeRoundedDiscountedAmount,
  computeSubscriptionPricing,
  resolveApplicableOffer,
  type PromoOfferAppliesTo
} from "./subscriptionPricing";

export type { PromoOfferAppliesTo };
export type MemberTierKey = "bronze" | "silver" | "gold";

export type PromoCampaignId =
  | "subscription_purchase"
  | "expiry_renewal"
  | "admin_offer"
  | "deposit_reminder"
  | "savings_installment";

export type PromoSegmentId =
  | "near_limit"
  | "good_repayment"
  | "depositor_saver"
  | "new_member"
  | "dormant"
  | "general"
  | "expiry_3d"
  | "expiry_1d"
  | "expiry_0d"
  | "offer_active"
  | "deposit_low"
  | "deposit_idle"
  | "savings_due_tomorrow"
  | "savings_missed_yesterday";

export interface TierPricingInfo {
  key: MemberTierKey;
  label: string;
  labelBn: string;
  monthly: number;
  limit: number;
  accentHex: string;
  badgeBgClass: string;
}

/**
 * Exact real pricing & borrowing limits sourced from src/utils/subscriptionPricing.ts.
 * Never invent fake prices or fake limits.
 */
export const TIER_PRICING: Record<MemberTierKey, TierPricingInfo> = {
  bronze: {
    key: "bronze",
    label: "Bronze",
    labelBn: "Bronze",
    monthly: VERIFIED_TIER_BASE_PRICES.bronze,
    limit: VERIFIED_TIER_LIMITS.bronze,
    accentHex: "#CD7F32",
    badgeBgClass: "bg-amber-900/30 text-amber-300 border-amber-500/30"
  },
  silver: {
    key: "silver",
    label: "Silver",
    labelBn: "Silver",
    monthly: VERIFIED_TIER_BASE_PRICES.silver,
    limit: VERIFIED_TIER_LIMITS.silver,
    accentHex: "#CBD5E1",
    badgeBgClass: "bg-slate-400/20 text-slate-200 border-slate-300/30"
  },
  gold: {
    key: "gold",
    label: "Gold",
    labelBn: "Gold",
    monthly: VERIFIED_TIER_BASE_PRICES.gold,
    limit: VERIFIED_TIER_LIMITS.gold,
    accentHex: "#D4AF37",
    badgeBgClass: "bg-amber-500/20 text-amber-300 border-amber-400/40"
  }
};

export const PROMO_BANNERS: Record<PromoCampaignId, string> = {
  subscription_purchase: "/assets/promo/subscription.jpg",
  expiry_renewal: "/assets/promo/expiry.jpg",
  admin_offer: "/assets/promo/discount.jpg",
  deposit_reminder: "/assets/promo/deposit.jpg",
  savings_installment: "/assets/promo/savings.jpg"
};

export const PROMO_ICON = "/icon-192.png";
export const PROMO_BADGE = "/tut-notification-badge-v2.png";

export const PROMO_PLACEHOLDERS = [
  "{name}",
  "{tier}",
  "{limit}",
  "{nextTier}",
  "{nextLimit}",
  "{price}",
  "{originalPrice}",
  "{discount}",
  "{deadline}",
  "{planName}",
  "{amount}",
  "{balance}"
] as const;

export interface PromoOffer {
  id: string;
  title: string;
  titleBn?: string;
  descriptionBn?: string;
  discountPercent: number;
  eligibleTiers: MemberTierKey[];
  /** Which subscription tier(s) this offer actually discounts (separate from notification focus). */
  appliesTo?: PromoOfferAppliesTo;
  /** Which tier the promotional notification highlights when appliesTo === "all". */
  targetTier?: "silver" | "gold";
  startAt: string; // ISO
  endAt: string;   // ISO
  active: boolean;
  bannerUrl?: string;
  createdAt?: string;
  updatedAt?: string;
  updatedBy?: string;
}

export interface PromoTemplateVariant {
  title: string;
  body: string;
  ctaLabel: string;
}

export interface PromoSettings {
  enabled: boolean;
  campaigns: Record<PromoCampaignId, boolean>;
  welcomeDiscountPercent: number;
  lowBalanceThreshold: number;
  maxPerDay: number;
  maxPerWeek: number;
  quietStartHour: number; // Asia/Dhaka 24h (default 22)
  quietEndHour: number;   // Asia/Dhaka 24h (default 8)
  staggerEnabled: boolean;
  templates: Record<string, PromoTemplateVariant[]>; // keyed by PromoSegmentId
  updatedAt?: string;
  updatedBy?: string;
}

export interface PromoSentLogEntry {
  id: string; // `${campaignId}__${userId}__${dateKey}`
  dedupeKey: string;
  campaignId: PromoCampaignId;
  segmentId: PromoSegmentId;
  userId: string;
  userName?: string;
  dateKey: string; // Asia/Dhaka YYYY-MM-DD
  variantIndex: number;
  title: string;
  body: string;
  targetUrl: string;
  tierPromoted?: MemberTierKey;
  offerId?: string;
  originalPrice?: number;
  discountedPrice?: number;
  discountPercent?: number;
  sentAt: string; // ISO
  status: "sent" | "queued" | "skipped_opt_out" | "skipped_cap" | "skipped_quiet" | "failed";
  clickedAt?: string;
  convertedAt?: string;
  conversionType?: "purchase" | "renewal" | "deposit" | "savings";
}

export interface PromoInboxItem {
  id: string;
  userId: string;
  campaignId: PromoCampaignId;
  segmentId: PromoSegmentId;
  title: string;
  body: string;
  ctaLabel: string;
  bannerUrl: string;
  targetUrl: string;
  tierAccent: MemberTierKey;
  originalPrice?: number;
  discountedPrice?: number;
  discountPercent?: number;
  offerId?: string;
  offerEndAt?: string | null;
  createdAt: string;
  expiresAt?: string | null;
  dismissed?: boolean;
  clicked?: boolean;
  converted?: boolean;
  read?: boolean;
}

export interface PromoStatsBucket {
  key: string; // e.g. `campaign__subscription_purchase` or `segment__near_limit`
  type: "campaign" | "segment";
  id: string;
  sent: number;
  clicked: number;
  purchased: number;
  renewed: number;
  updatedAt: string;
}

export interface MemberPromoContext {
  uid: string;
  name?: string;
  role?: string;
  email?: string;
  tier: MemberTierKey;
  subscriptionExpiresAt?: string | null;
  activeLoanAmount?: number;
  creditScorePercent?: number;
  repaidLoansCount?: number;
  hasOverdueLoan?: boolean;
  flexibleBalance?: number;
  hasActiveSavingsPlan?: boolean;
  nextSavingsDueDate?: string | null;
  nextSavingsPlanId?: string | null;
  nextSavingsPlanName?: string | null;
  nextSavingsAmount?: number;
  lastMissedSavingsDueDate?: string | null;
  lastDepositAt?: string | null;
  createdAt?: string | null;
  lastActiveAt?: string | null;
  promoNotificationsEnabled?: boolean;
  hasNotificationPermission?: boolean;
}

export interface PromoNotificationAction {
  action: string;
  title: string;
}

export interface EvaluatedPromoDecision {
  campaignId: PromoCampaignId;
  segmentId: PromoSegmentId;
  dedupeKey: string;
  dateKey: string;
  variantIndex: number;
  title: string;
  body: string;
  ctaLabel: string;
  bannerUrl: string;
  targetUrl: string;
  actions: PromoNotificationAction[];
  tierAccent: MemberTierKey;
  tierPromoted?: MemberTierKey;
  originalPrice?: number;
  discountedPrice?: number;
  discountPercent?: number;
  offerId?: string;
  offerEndAt?: string | null;
  priority: number; // Lower runs first
  preferredSlotHour: number; // Asia/Dhaka hour 8..20
}

export interface AntiSpamCheckResult {
  allowed: boolean;
  reason?:
    | "opt_out"
    | "quiet_hours"
    | "dedupe"
    | "daily_cap"
    | "weekly_cap"
    | "dormant_cap"
    | "deposit_cap"
    | "no_permission"
    | "offer_expired";
  deferUntil?: string;
}

/**
 * Default Bangla templates — 3 distinct variants per subscription segment so
 * members never get identical copy twice in a row. All figures are populated
 * dynamically from real admin pricing/offers; zero fake scarcity.
 */
export const DEFAULT_PROMO_TEMPLATES: Record<string, PromoTemplateVariant[]> = {
  near_limit: [
    {
      title: "{name}, আপনার লোন সীমা বাড়ান",
      body: "আপনার সীমা ৳{limit} প্রায় শেষ। {nextTier} নিলে সীমা হবে ৳{nextLimit}, মাত্র ৳{price}-তে।",
      ctaLabel: "{nextTier} নিন"
    },
    {
      title: "বেশি প্রয়োজন? ৳{nextLimit} সীমা নিন",
      body: "{name}, বর্তমানে আপনার ৳{limit} সীমার বেশিরভাগ ব্যবহার হয়েছে। মাত্র ৳{price}/মাসে {nextTier}-এ আপগ্রেড করুন।",
      ctaLabel: "{nextTier} নিন"
    },
    {
      title: "হঠাৎ প্রয়োজনে ৳{nextLimit} পাশে থাকুক",
      body: "সীমা শেষ হওয়ার আগেই {name}, {nextTier} মেম্বার হয়ে ৳{nextLimit} পর্যন্ত সুদমুক্ত সুবিধা নিন মাত্র ৳{price}-তে।",
      ctaLabel: "{nextTier} নিন"
    }
  ],
  good_repayment: [
    {
      title: "ধন্যবাদ {name}, আপনার পরিশোধের রেকর্ড চমৎকার!",
      body: "আপনার মতো বিশ্বস্ত সদস্যদের জন্য {nextTier}-এ ৳{nextLimit} সীমা প্রস্তুত, মাত্র ৳{price}/মাসে।",
      ctaLabel: "{nextTier} নিন"
    },
    {
      title: "আপনার বিশ্বস্ততার পুরস্কার — {nextTier}",
      body: "{name}, সময়মতো পরিশোধ করার জন্য আপনি {nextTier} (৳{nextLimit} সীমা) নেওয়ার সেরা যোগ্যতায় আছেন — ৳{price}/মাস।",
      ctaLabel: "{nextTier} নিন"
    },
    {
      title: "ভালো রেকর্ড থেকে বড় সুবিধা",
      body: "{name}, আপনার বর্তমান সীমা ৳{limit}। {nextTier} নিলে সীমা বেড়ে হবে ৳{nextLimit}, সুদ ০%।",
      ctaLabel: "{nextTier} নিন"
    }
  ],
  depositor_saver: [
    {
      title: "{name}, আপনার সঞ্চয়ের সাথে {nextTier} যুক্ত করুন",
      body: "নিয়মিত সঞ্চয় করছেন — এবার {nextTier} নিয়ে ৳{nextLimit} পর্যন্ত জরুরি সীমা নিশ্চিত করুন মাত্র ৳{price}-তে।",
      ctaLabel: "{nextTier} নিন"
    },
    {
      title: "সঞ্চয়কারীর জন্য বাড়তি সুরক্ষা",
      body: "{name}, আপনার জমার পাশাপাশি {nextTier} থাকলে প্রয়োজনে ৳{nextLimit} পর্যন্ত সুদমুক্ত সহায়তা পাবেন — ৳{price}/মাস।",
      ctaLabel: "{nextTier} নিন"
    },
    {
      title: "সঞ্চয় ও জরুরি তহবিল একসাথে",
      body: "{name}, বর্তমান {tier} সীমা ৳{limit} থেকে {nextTier}-এ ৳{nextLimit} সীমায় উন্নীত করুন মাত্র ৳{price}-তে।",
      ctaLabel: "{nextTier} নিন"
    }
  ],
  new_member: [
    {
      title: "স্বাগতম {name}! {nextTier} দিয়ে শুরু করুন",
      body: "প্রথম থেকেই ৳{nextLimit} সুদমুক্ত সীমা ও অগ্রাধিকার সহায়তা পেতে {nextTier} নিন মাত্র ৳{price}-তে।{discount}",
      ctaLabel: "{nextTier} নিন"
    },
    {
      title: "{name}, আপনার নতুন অ্যাকাউন্টে বাড়তি সুবিধা",
      body: "বর্তমান {tier} সীমা ৳{limit}। {nextTier} আপগ্রেড করলে পাবেন ৳{nextLimit} সীমা — ৳{price}/মাস।{discount}",
      ctaLabel: "{nextTier} নিন"
    },
    {
      title: "T.U.T.-এ আপনার পথচলা আরও সহজ হোক",
      body: "{name}, সুদমুক্ত ৳{nextLimit} সীমা ও দ্রুত অনুমোদনের জন্য {nextTier} দেখে নিন (৳{price}/মাস)।{discount}",
      ctaLabel: "{nextTier} নিন"
    }
  ],
  dormant: [
    {
      title: "{name}, আমরা আপনাকে মিস করছি",
      body: "অনেক দিন পর আবার ঘুরে আসুন। চাইলে {nextTier}-এ ৳{nextLimit} সুদমুক্ত সীমা দেখতে পারেন মাত্র ৳{price}-তে।",
      ctaLabel: "সুবিধা দেখুন"
    },
    {
      title: "ফিরে আসুন {name}, আপনার অ্যাকাউন্ট প্রস্তুত",
      body: "আপনার {tier} অ্যাকাউন্ট নিরাপদ আছে। প্রয়োজনে {nextTier} (৳{nextLimit} সীমা) মাত্র ৳{price}/মাসে নিতে পারবেন।",
      ctaLabel: "সুবিধা দেখুন"
    },
    {
      title: "নতুন সুবিধা দেখুন T.U.T.-এ",
      body: "{name}, যখনই প্রয়োজন হবে পাশে আছি। {nextTier}-এর ৳{nextLimit} সুদমুক্ত সীমা মাত্র ৳{price}/মাসে।",
      ctaLabel: "সুবিধা দেখুন"
    }
  ],
  general: [
    {
      title: "{name}, {nextTier}-এ আপগ্রেড করুন",
      body: "০% সুদে ৳{nextLimit} পর্যন্ত সীমা ও দ্রুত অনুমোদন পেতে {nextTier} নিন মাত্র ৳{price}/মাসে।",
      ctaLabel: "{nextTier} নিন"
    },
    {
      title: "Silver ও Gold মেম্বারশিপের সুবিধা দেখুন",
      body: "{name}, আপনার বর্তমান সীমা ৳{limit}। {nextTier} নিলে সীমা হবে ৳{nextLimit}, খরচ মাত্র ৳{price}/মাস।",
      ctaLabel: "{nextTier} নিন"
    },
    {
      title: "বেশি সীমা, দ্রুত সহায়তা — ০% সুদে",
      body: "{name}, জরুরি প্রয়োজনে ভরসা রাখতে {nextTier} বেছে নিন। মাত্র ৳{price}/মাসে সুদমুক্ত সুবিধা।",
      ctaLabel: "{nextTier} নিন"
    }
  ],
  expiry_3d: [
    {
      title: "{name}, আপনার {tier} মেয়াদ ৩ দিন বাকি",
      body: "আপনার ৳{limit} সীমা ও সুবিধা অটুট রাখতে সময়মতো নবায়ন করুন — ৳{price}/মাস।{discount}",
      ctaLabel: "এখনই নবায়ন করুন"
    }
  ],
  expiry_1d: [
    {
      title: "আগামীকালই শেষ হচ্ছে আপনার {tier} মেম্বারশিপ",
      body: "{name}, ৳{limit} সীমা চালু রাখতে আজই {tier} নবায়ন করুন — মাত্র ৳{price}/মাস।{discount}",
      ctaLabel: "এখনই নবায়ন করুন"
    }
  ],
  expiry_0d: [
    {
      title: "আজই আপনার {tier} মেয়াদ শেষ হচ্ছে",
      body: "{name}, মেম্বারশিপ সুবিধা বন্ধ না হতে আজই নবায়ন করুন — ৳{price}/মাস।{discount}",
      ctaLabel: "এখনই নবায়ন করুন"
    }
  ],
  offer_active: [
    {
      title: "{discount} বিশেষ ছাড় — {nextTier}",
      body: "{name}, আসল মূল্য ৳{originalPrice}-এর বদলে মাত্র ৳{price}-তে {nextTier} নিন (সীমা ৳{nextLimit})।{deadline}",
      ctaLabel: "{nextTier} নিন"
    }
  ],
  deposit_low: [
    {
      title: "{name}, আপনার Flexible ব্যালেন্স কম",
      body: "বর্তমান ব্যালেন্স ৳{balance}। যেকোনো সময় উত্তোলনযোগ্য Flexible সঞ্চয়ে কিছু জমা করে রাখুন।",
      ctaLabel: "জমা করুন"
    }
  ],
  deposit_idle: [
    {
      title: "অনেক দিন জমা দেওয়া হয়নি, {name}",
      body: "নিয়মিত ছোট সঞ্চয় বড় কাজে লাগে। আপনার Flexible ব্যালেন্সে আজই জমা করুন।",
      ctaLabel: "জমা করুন"
    }
  ],
  savings_due_tomorrow: [
    {
      title: "আগামীকাল {planName} কিস্তির তারিখ",
      body: "{name}, আপনার ৳{amount} কিস্তি আগামীকাল নির্ধারিত। সময়মতো জমা দিয়ে পুরস্কার নিশ্চিত রাখুন।",
      ctaLabel: "কিস্তি দিন"
    }
  ],
  savings_missed_yesterday: [
    {
      title: "{planName} কিস্তি বাকি আছে",
      body: "{name}, আপনার ৳{amount} সাপ্তাহিক কিস্তির তারিখ গতকাল পেরিয়ে গেছে। সুবিধামতো জমা দিন।",
      ctaLabel: "কিস্তি দিন"
    }
  ]
};

export const DEFAULT_PROMO_SETTINGS: PromoSettings = {
  enabled: true,
  campaigns: {
    subscription_purchase: true,
    expiry_renewal: true,
    admin_offer: true,
    deposit_reminder: true,
    savings_installment: true
  },
  welcomeDiscountPercent: 0,
  lowBalanceThreshold: 100,
  maxPerDay: 1,
  maxPerWeek: 3,
  quietStartHour: 22,
  quietEndHour: 8,
  staggerEnabled: true,
  templates: DEFAULT_PROMO_TEMPLATES
};

// ============================================================================
// ASIA/DHAKA (UTC+6, NO DST) TIME HELPERS
// ============================================================================
const DHAKA_OFFSET_MS = 6 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

function toDhakaDate(input: Date | number | string): Date {
  const ms = input instanceof Date ? input.getTime() : new Date(input).getTime();
  return new Date(ms + DHAKA_OFFSET_MS);
}

export function getDhakaDateKey(now: Date | number | string = new Date()): string {
  const d = toDhakaDate(now);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, "0");
  const day = String(d.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function getDhakaHour(now: Date | number | string = new Date()): number {
  return toDhakaDate(now).getUTCHours();
}

export function isDhakaQuietHours(
  now: Date | number | string = new Date(),
  quietStartHour = 22,
  quietEndHour = 8
): boolean {
  const hour = getDhakaHour(now);
  if (quietStartHour > quietEndHour) {
    // Overnight window, e.g., 22 -> 08
    return hour >= quietStartHour || hour < quietEndHour;
  }
  return hour >= quietStartHour && hour < quietEndHour;
}

export function getNextDhakaMorningIso(
  now: Date | number | string = new Date(),
  quietEndHour = 8
): string {
  const nowMs = now instanceof Date ? now.getTime() : new Date(now).getTime();
  const d = toDhakaDate(nowMs);
  const target = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), quietEndHour, 0, 0, 0));
  if (target.getTime() <= d.getTime()) {
    target.setUTCDate(target.getUTCDate() + 1);
  }
  return new Date(target.getTime() - DHAKA_OFFSET_MS).toISOString();
}

export function daysBetweenDhaka(
  fromInput: Date | number | string,
  toInput: Date | number | string
): number {
  const a = toDhakaDate(fromInput);
  const b = toDhakaDate(toInput);
  const aStart = Date.UTC(a.getUTCFullYear(), a.getUTCMonth(), a.getUTCDate());
  const bStart = Date.UTC(b.getUTCFullYear(), b.getUTCMonth(), b.getUTCDate());
  return Math.round((bStart - aStart) / DAY_MS);
}

export function formatDhakaDeadlineBn(iso?: string | null): string {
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
    return ` অফার শেষ: ${formatted}।`;
  } catch {
    return "";
  }
}

// ============================================================================
// SAFE URL & DETERMINISTIC STAGGER HELPERS
// ============================================================================
export function sanitizePromoUrl(rawUrl?: string | null): string {
  if (!rawUrl || typeof rawUrl !== "string") return "/?tab=subscription";
  const trimmed = rawUrl.trim();
  if (!trimmed.startsWith("/") || trimmed.startsWith("//") || trimmed.includes("\\")) {
    return "/?tab=subscription";
  }
  return trimmed.slice(0, 240);
}

function stableHash(str: string): number {
  let hash = 2166136261;
  for (let i = 0; i < str.length; i++) {
    hash ^= str.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

export function getStaggeredSlotHour(userId: string, segmentId: PromoSegmentId): number {
  const h = stableHash(`${userId}:${segmentId}`);
  if (segmentId === "near_limit" || segmentId === "expiry_0d" || segmentId === "expiry_1d") {
    // Earlier Dhaka morning slots: 8, 9, or 10 AM
    return 8 + (h % 3);
  }
  if (segmentId === "offer_active" || segmentId === "expiry_3d") {
    // Mid-morning to early afternoon: 9..14
    return 9 + (h % 6);
  }
  // Spread across active daytime: 9..20
  return 9 + (h % 12);
}

// ============================================================================
// ACTIVE OFFER RESOLUTION (HONEST PRICING — NO FAKE DISCOUNTS)
// ============================================================================
export function getActiveOfferForMember(
  offers: PromoOffer[],
  tier: MemberTierKey,
  now: Date | number | string = new Date(),
  targetTier?: "silver" | "gold"
): PromoOffer | null {
  if (targetTier) {
    return resolveApplicableOffer(offers, tier, targetTier, now) as PromoOffer | null;
  }
  // When no specific target tier is requested, check both Silver and Gold (Gold-only for Gold members)
  const silverOffer = tier === "gold" ? null : resolveApplicableOffer(offers, tier, "silver", now);
  const goldOffer = resolveApplicableOffer(offers, tier, "gold", now);
  const candidates = [silverOffer, goldOffer].filter(Boolean) as PromoOffer[];
  if (candidates.length === 0) return null;
  candidates.sort((a, b) => {
    const pctDiff = Number(b.discountPercent || 0) - Number(a.discountPercent || 0);
    if (pctDiff !== 0) return pctDiff;
    return new Date(a.endAt).getTime() - new Date(b.endAt).getTime();
  });
  return candidates[0];
}

export function computeDiscountedPrice(originalPrice: number, discountPercent: number): number {
  return computeRoundedDiscountedAmount(originalPrice, discountPercent);
}

// ============================================================================
// TEMPLATE RENDERING & VARIANT ROTATION
// ============================================================================
export function pickVariantIndex(
  variantsLength: number,
  lastVariantIndex?: number | null,
  seed = ""
): number {
  if (variantsLength <= 1) return 0;
  if (typeof lastVariantIndex === "number" && Number.isInteger(lastVariantIndex) && lastVariantIndex >= 0) {
    return (lastVariantIndex + 1) % variantsLength;
  }
  return stableHash(seed) % variantsLength;
}

export function renderPromoTemplate(
  template: string,
  vars: Record<string, string | number | undefined | null>
): string {
  return template.replace(/\{([a-zA-Z0-9_]+)\}/g, (_match, key: string) => {
    const val = vars[key];
    if (val === undefined || val === null) return "";
    return String(val);
  });
}

// ============================================================================
// CAMPAIGN 1 SEGMENTATION (EVERY BRONZE MEMBER ELIGIBLE)
// ============================================================================
export function classifySubscriptionSegment(
  member: MemberPromoContext,
  now: Date | number | string = new Date()
): PromoSegmentId {
  // Overdue members NEVER get a bigger-limit pitch; route strictly to general benefits
  if (member.hasOverdueLoan) {
    return "general";
  }

  const limit = TIER_PRICING[member.tier]?.limit || 500;
  const activeLoan = Math.max(0, Number(member.activeLoanAmount || 0));
  const remaining = Math.max(0, limit - activeLoan);

  if (activeLoan > 0 && (activeLoan / limit >= 0.7 || remaining <= 150)) {
    return "near_limit";
  }

  if (member.createdAt) {
    const daysSinceJoin = daysBetweenDhaka(member.createdAt, now);
    if (daysSinceJoin === 2 || daysSinceJoin === 7) {
      return "new_member";
    }
  }

  if (member.lastActiveAt) {
    const daysInactive = daysBetweenDhaka(member.lastActiveAt, now);
    if (daysInactive >= 21) {
      return "dormant";
    }
  }

  if ((member.repaidLoansCount || 0) >= 1 || (member.creditScorePercent || 0) >= 75) {
    return "good_repayment";
  }

  if ((member.flexibleBalance || 0) > 0 || Boolean(member.hasActiveSavingsPlan)) {
    return "depositor_saver";
  }

  // Mandatory fallback so EVERY Bronze member receives a purchase promo
  return "general";
}

function getSafeOverdueGeneralCopy(memberName: string, nextTier: TierPricingInfo, price: number, discountSuffix: string): PromoTemplateVariant {
  return {
    title: `${memberName}, ${nextTier.label} মেম্বারশিপের সুবিধা দেখুন`,
    body: `অগ্রাধিকার সহায়তা, রশিদ ব্যবস্থাপনা ও বিশেষ মেম্বার সুবিধা পেতে ${nextTier.label} দেখে নিন (৳${price}/মাস)।${discountSuffix}`,
    ctaLabel: "সুবিধা দেখুন"
  };
}

// ============================================================================
// ANTI-SPAM & DEDUPE ENGINE (SHARED ACROSS ALL PROMO TYPES)
// ============================================================================
export function checkPromoAntiSpam(params: {
  member: MemberPromoContext;
  campaignId: PromoCampaignId;
  segmentId: PromoSegmentId;
  dedupeKey: string;
  sentLogs: PromoSentLogEntry[];
  settings: PromoSettings;
  now?: Date | number | string;
  isTransactional?: boolean;
  offerEndAt?: string | null;
}): AntiSpamCheckResult {
  const {
    member,
    segmentId,
    dedupeKey,
    sentLogs,
    settings,
    now = new Date(),
    isTransactional = false,
    offerEndAt = null
  } = params;

  // Transactional notifications are strictly exempt from promo opt-out, quiet hours, and caps
  if (isTransactional) {
    return { allowed: true };
  }

  if (member.promoNotificationsEnabled === false) {
    return { allowed: false, reason: "opt_out" };
  }

  if (member.hasNotificationPermission === false) {
    return { allowed: false, reason: "no_permission" };
  }

  const quietStart = Number.isFinite(settings.quietStartHour) ? settings.quietStartHour : 22;
  const quietEnd = Number.isFinite(settings.quietEndHour) ? settings.quietEndHour : 8;
  if (isDhakaQuietHours(now, quietStart, quietEnd)) {
    const nextMorningIso = getNextDhakaMorningIso(now, quietEnd);
    if (offerEndAt && new Date(offerEndAt).getTime() <= new Date(nextMorningIso).getTime()) {
      return { allowed: false, reason: "offer_expired" };
    }
    return { allowed: false, reason: "quiet_hours", deferUntil: nextMorningIso };
  }

  const userLogs = (sentLogs || []).filter(
    (log) => log.userId === member.uid && log.status === "sent"
  );

  if (userLogs.some((log) => log.dedupeKey === dedupeKey || log.id === dedupeKey)) {
    return { allowed: false, reason: "dedupe" };
  }

  const todayKey = getDhakaDateKey(now);
  const maxPerDay = Math.max(1, Number(settings.maxPerDay || 1));
  const sentToday = userLogs.filter((log) => log.dateKey === todayKey).length;
  if (sentToday >= maxPerDay) {
    return { allowed: false, reason: "daily_cap" };
  }

  const maxPerWeek = Math.max(1, Number(settings.maxPerWeek || 3));
  const sentLast7Days = userLogs.filter((log) => {
    const diff = daysBetweenDhaka(log.sentAt, now);
    return diff >= 0 && diff < 7;
  }).length;
  if (sentLast7Days >= maxPerWeek) {
    return { allowed: false, reason: "weekly_cap" };
  }

  if (segmentId === "dormant") {
    const recentDormant = userLogs.some(
      (log) => log.segmentId === "dormant" && daysBetweenDhaka(log.sentAt, now) < 21
    );
    if (recentDormant) {
      return { allowed: false, reason: "dormant_cap" };
    }
  }

  if (params.campaignId === "deposit_reminder") {
    const recentDepositPromo = userLogs.some(
      (log) => log.campaignId === "deposit_reminder" && daysBetweenDhaka(log.sentAt, now) < 7
    );
    if (recentDepositPromo) {
      return { allowed: false, reason: "deposit_cap" };
    }
  }

  return { allowed: true };
}

// ============================================================================
// FULL CANDIDATE EVALUATION FOR ONE MEMBER
// ============================================================================
export function evaluateMemberPromos(params: {
  member: MemberPromoContext;
  offers: PromoOffer[];
  settings: PromoSettings;
  sentLogs: PromoSentLogEntry[];
  now?: Date | number | string;
}): EvaluatedPromoDecision[] {
  const { member, offers, settings, sentLogs, now = new Date() } = params;
  if (!settings.enabled) return [];

  const dateKey = getDhakaDateKey(now);
  const memberName = (member.name || "সদস্য").trim().split(/\s+/)[0] || "সদস্য";
  const currentTier: MemberTierKey =
    member.tier === "gold" || member.tier === "silver" ? member.tier : "bronze";
  const currentTierInfo = TIER_PRICING[currentTier];
  const decisions: EvaluatedPromoDecision[] = [];

  const getLastVariant = (segmentId: PromoSegmentId): number | null => {
    const relevant = (sentLogs || [])
      .filter((l) => l.userId === member.uid && l.segmentId === segmentId && l.status === "sent")
      .sort((a, b) => new Date(b.sentAt).getTime() - new Date(a.sentAt).getTime());
    return relevant.length > 0 ? relevant[0].variantIndex : null;
  };

  // Active expiry status check
  const daysLeft = member.subscriptionExpiresAt
    ? daysBetweenDhaka(now, member.subscriptionExpiresAt)
    : null;
  const hasActivePaidSub = currentTier !== "bronze" && (daysLeft === null || daysLeft >= 0);

  // --------------------------------------------------------------------------
  // CAMPAIGN 2: EXPIRY & RENEWAL (Silver/Gold at 3, 1, 0 days left)
  // --------------------------------------------------------------------------
  if (
    settings.campaigns.expiry_renewal &&
    hasActivePaidSub &&
    daysLeft !== null &&
    (daysLeft === 3 || daysLeft === 1 || daysLeft === 0)
  ) {
    const segmentId: PromoSegmentId =
      daysLeft === 3 ? "expiry_3d" : daysLeft === 1 ? "expiry_1d" : "expiry_0d";
    const pricing = computeSubscriptionPricing({
      targetTier: currentTier,
      memberTier: currentTier,
      offers,
      durationMonths: 1,
      includeLateBuffer: false,
      now
    });
    const originalPrice = pricing.basePrice;
    const discountPct = pricing.hasActiveOffer ? pricing.discountPercent : 0;
    const finalPrice = pricing.payableAmount;
    const activeOffer = pricing.offerId ? offers.find((o) => o.id === pricing.offerId) || null : null;
    const discountText =
      discountPct > 0
        ? ` এখন ${discountPct}% ছাড়ে (আসল ৳${originalPrice})।${formatDhakaDeadlineBn(pricing.offerEndAt)}`
        : "";
    const variants =
      settings.templates?.[segmentId]?.length
        ? settings.templates[segmentId]
        : DEFAULT_PROMO_TEMPLATES[segmentId];
    const variantIndex = pickVariantIndex(variants.length, getLastVariant(segmentId), `${member.uid}:${segmentId}:${dateKey}`);
    const tpl = variants[variantIndex];
    const vars = {
      name: memberName,
      tier: currentTierInfo.label,
      limit: currentTierInfo.limit,
      nextTier: currentTierInfo.label,
      nextLimit: currentTierInfo.limit,
      price: finalPrice,
      originalPrice,
      discount: discountText,
      deadline: activeOffer ? formatDhakaDeadlineBn(activeOffer.endAt) : ""
    };
    decisions.push({
      campaignId: "expiry_renewal",
      segmentId,
      dedupeKey: `expiry_renewal__${member.uid}__${dateKey}`,
      dateKey,
      variantIndex,
      title: renderPromoTemplate(tpl.title, vars),
      body: renderPromoTemplate(tpl.body, vars),
      ctaLabel: renderPromoTemplate(tpl.ctaLabel, vars) || "এখনই নবায়ন করুন",
      bannerUrl: PROMO_BANNERS.expiry_renewal,
      targetUrl: sanitizePromoUrl(
        `/?tab=subscription&tier=${currentTier}&renew=1${activeOffer ? `&offer=${encodeURIComponent(activeOffer.id)}` : ""}`
      ),
      actions: [
        { action: "open_promo", title: "এখনই নবায়ন করুন" },
        { action: "dismiss_later", title: "পরে দেখব" }
      ],
      tierAccent: currentTier,
      tierPromoted: currentTier,
      originalPrice,
      discountedPrice: finalPrice,
      discountPercent: discountPct,
      offerId: activeOffer?.id,
      offerEndAt: activeOffer?.endAt || null,
      priority: daysLeft === 0 ? 1 : daysLeft === 1 ? 2 : 3,
      preferredSlotHour: getStaggeredSlotHour(member.uid, segmentId)
    });
  }

  // --------------------------------------------------------------------------
  // CAMPAIGN 3: ADMIN TIME-BOUND OFFER (Only while active; honest deadline)
  // --------------------------------------------------------------------------
  if (settings.campaigns.admin_offer) {
    const activeOffer = getActiveOfferForMember(offers, currentTier, now);
    if (activeOffer) {
      // Never promote Silver to a Gold member
      const appliesTo = activeOffer.appliesTo || activeOffer.targetTier || "all";
      const recommendedTier: "silver" | "gold" =
        currentTier === "gold"
          ? "gold"
          : appliesTo === "gold"
          ? "gold"
          : appliesTo === "silver"
          ? "silver"
          : activeOffer.targetTier === "gold"
          ? "gold"
          : "silver";
      const targetInfo = TIER_PRICING[recommendedTier];
      const pricing = computeSubscriptionPricing({
        targetTier: recommendedTier,
        memberTier: currentTier,
        offers,
        durationMonths: 1,
        includeLateBuffer: false,
        now
      });
      const originalPrice = pricing.basePrice;
      const discountPct = pricing.hasActiveOffer ? pricing.discountPercent : 0;
      const finalPrice = pricing.payableAmount;
      const deadlineText = formatDhakaDeadlineBn(pricing.offerEndAt || activeOffer.endAt);
      const variants =
        settings.templates?.offer_active?.length
          ? settings.templates.offer_active
          : DEFAULT_PROMO_TEMPLATES.offer_active;
      const variantIndex = 0;
      const tpl = variants[variantIndex];
      const vars = {
        name: memberName,
        tier: currentTierInfo.label,
        limit: currentTierInfo.limit,
        nextTier: targetInfo.label,
        nextLimit: targetInfo.limit,
        price: finalPrice,
        originalPrice,
        discount: `${discountPct}%`,
        deadline: deadlineText
      };
      const safeBody = member.hasOverdueLoan
        ? `${memberName}, ${activeOffer.title}: আসল ৳${originalPrice}-এর বদলে মাত্র ৳${finalPrice}-তে ${targetInfo.label} নিন।${deadlineText}`
        : renderPromoTemplate(tpl.body, vars);

      decisions.push({
        campaignId: "admin_offer",
        segmentId: "offer_active",
        dedupeKey: `admin_offer__${member.uid}__${dateKey}`,
        dateKey,
        variantIndex,
        title: activeOffer.titleBn || renderPromoTemplate(tpl.title, vars),
        body: activeOffer.descriptionBn
          ? `${activeOffer.descriptionBn}${deadlineText}`
          : safeBody,
        ctaLabel: `${targetInfo.label} নিন`,
        bannerUrl: activeOffer.bannerUrl && activeOffer.bannerUrl.startsWith("/") ? activeOffer.bannerUrl : PROMO_BANNERS.admin_offer,
        targetUrl: sanitizePromoUrl(
          `/?tab=subscription&tier=${recommendedTier}&offer=${encodeURIComponent(activeOffer.id)}`
        ),
        actions: [
          { action: "open_promo", title: `${targetInfo.label} নিন` },
          { action: "dismiss_later", title: "পরে দেখব" }
        ],
        tierAccent: recommendedTier,
        tierPromoted: recommendedTier,
        originalPrice,
        discountedPrice: finalPrice,
        discountPercent: discountPct,
        offerId: activeOffer.id,
        offerEndAt: activeOffer.endAt,
        priority: 4,
        preferredSlotHour: getStaggeredSlotHour(member.uid, "offer_active")
      });
    }
  }

  // --------------------------------------------------------------------------
  // CAMPAIGN 1: SUBSCRIPTION PURCHASE (ALL non-subscribers / Bronze)
  // Stops immediately after purchase (Silver/Gold).
  // --------------------------------------------------------------------------
  if (settings.campaigns.subscription_purchase && currentTier === "bronze") {
    const segmentId = classifySubscriptionSegment(member, now);
    const nextTierInfo = TIER_PRICING.silver;
    const pricing = computeSubscriptionPricing({
      targetTier: "silver",
      memberTier: "bronze",
      offers,
      durationMonths: 1,
      includeLateBuffer: false,
      now
    });
    const activeOffer = pricing.offerId ? offers.find((o) => o.id === pricing.offerId) || null : null;
    const originalPrice = pricing.basePrice;
    const discountPct = pricing.hasActiveOffer ? pricing.discountPercent : 0;
    const finalPrice = pricing.payableAmount;
    const discountSuffix =
      discountPct > 0
        ? ` এখন ${discountPct}% ছাড়ে (আসল ৳${originalPrice})।${pricing.offerEndAt ? formatDhakaDeadlineBn(pricing.offerEndAt) : ""}`
        : "";

    const variants =
      settings.templates?.[segmentId]?.length
        ? settings.templates[segmentId]
        : DEFAULT_PROMO_TEMPLATES[segmentId] || DEFAULT_PROMO_TEMPLATES.general;
    const variantIndex = pickVariantIndex(variants.length, getLastVariant(segmentId), `${member.uid}:${segmentId}:${dateKey}`);
    const tpl = member.hasOverdueLoan
      ? getSafeOverdueGeneralCopy(memberName, nextTierInfo, finalPrice, discountSuffix)
      : variants[variantIndex];

    const vars = {
      name: memberName,
      tier: currentTierInfo.label,
      limit: currentTierInfo.limit,
      nextTier: nextTierInfo.label,
      nextLimit: nextTierInfo.limit,
      price: finalPrice,
      originalPrice,
      discount: discountSuffix,
      deadline: activeOffer ? formatDhakaDeadlineBn(activeOffer.endAt) : ""
    };

    const ctaLabel = renderPromoTemplate(tpl.ctaLabel, vars) || `${nextTierInfo.label} নিন`;
    decisions.push({
      campaignId: "subscription_purchase",
      segmentId,
      dedupeKey: `subscription_purchase__${member.uid}__${dateKey}`,
      dateKey,
      variantIndex,
      title: renderPromoTemplate(tpl.title, vars),
      body: renderPromoTemplate(tpl.body, vars),
      ctaLabel,
      bannerUrl: PROMO_BANNERS.subscription_purchase,
      targetUrl: sanitizePromoUrl(
        `/?tab=subscription&tier=silver${activeOffer ? `&offer=${encodeURIComponent(activeOffer.id)}` : ""}`
      ),
      actions: [
        { action: "open_promo", title: ctaLabel },
        { action: "dismiss_later", title: "পরে দেখব" }
      ],
      tierAccent: "silver",
      tierPromoted: "silver",
      originalPrice,
      discountedPrice: finalPrice,
      discountPercent: discountPct,
      offerId: activeOffer?.id,
      offerEndAt: activeOffer?.endAt || null,
      priority: segmentId === "near_limit" ? 5 : segmentId === "new_member" ? 6 : 7,
      preferredSlotHour: getStaggeredSlotHour(member.uid, segmentId)
    });
  }

  // --------------------------------------------------------------------------
  // CAMPAIGN 4A: SAVINGS INSTALLMENT (day before due, or once day after missed)
  // Never promote starting savings to member who already has an active plan.
  // --------------------------------------------------------------------------
  if (settings.campaigns.savings_installment && member.hasActiveSavingsPlan) {
    let seg: PromoSegmentId | null = null;
    if (member.nextSavingsDueDate && daysBetweenDhaka(now, member.nextSavingsDueDate) === 1) {
      seg = "savings_due_tomorrow";
    } else if (
      member.lastMissedSavingsDueDate &&
      daysBetweenDhaka(member.lastMissedSavingsDueDate, now) === 1
    ) {
      seg = "savings_missed_yesterday";
    }

    if (seg) {
      const variants =
        settings.templates?.[seg]?.length
          ? settings.templates[seg]
          : DEFAULT_PROMO_TEMPLATES[seg];
      const tpl = variants[0];
      const vars = {
        name: memberName,
        planName: member.nextSavingsPlanName || "Amanah Goal",
        amount: Math.round(Number(member.nextSavingsAmount || 0))
      };
      const planParam = member.nextSavingsPlanId
        ? `&planId=${encodeURIComponent(member.nextSavingsPlanId)}`
        : "";
      decisions.push({
        campaignId: "savings_installment",
        segmentId: seg,
        dedupeKey: `savings_installment__${member.uid}__${dateKey}`,
        dateKey,
        variantIndex: 0,
        title: renderPromoTemplate(tpl.title, vars),
        body: renderPromoTemplate(tpl.body, vars),
        ctaLabel: tpl.ctaLabel || "কিস্তি দিন",
        bannerUrl: PROMO_BANNERS.savings_installment,
        targetUrl: sanitizePromoUrl(`/?action=view_savings${planParam}`),
        actions: [
          { action: "open_promo", title: "কিস্তি দিন" },
          { action: "dismiss_later", title: "পরে দেখব" }
        ],
        tierAccent: "gold",
        priority: seg === "savings_missed_yesterday" ? 8 : 9,
        preferredSlotHour: getStaggeredSlotHour(member.uid, seg)
      });
    }
  }

  // --------------------------------------------------------------------------
  // CAMPAIGN 4B: DEPOSIT REMINDER (low Flexible balance or idle 14+ days)
  // Max 1/week, NEVER if deposited today.
  // --------------------------------------------------------------------------
  if (settings.campaigns.deposit_reminder) {
    const depositedToday =
      member.lastDepositAt && getDhakaDateKey(member.lastDepositAt) === dateKey;
    if (!depositedToday) {
      const threshold = Math.max(10, Number(settings.lowBalanceThreshold ?? 100));
      const balance = Math.max(0, Math.round(Number(member.flexibleBalance || 0)));
      const idleDays = member.lastDepositAt ? daysBetweenDhaka(member.lastDepositAt, now) : 30;
      const isLow = balance < threshold;
      const isIdle = idleDays >= 14;

      if (isLow || isIdle) {
        const seg: PromoSegmentId = isLow ? "deposit_low" : "deposit_idle";
        const variants =
          settings.templates?.[seg]?.length
            ? settings.templates[seg]
            : DEFAULT_PROMO_TEMPLATES[seg];
        const tpl = variants[0];
        const vars = { name: memberName, balance };
        decisions.push({
          campaignId: "deposit_reminder",
          segmentId: seg,
          dedupeKey: `deposit_reminder__${member.uid}__${dateKey}`,
          dateKey,
          variantIndex: 0,
          title: renderPromoTemplate(tpl.title, vars),
          body: renderPromoTemplate(tpl.body, vars),
          ctaLabel: tpl.ctaLabel || "জমা করুন",
          bannerUrl: PROMO_BANNERS.deposit_reminder,
          targetUrl: sanitizePromoUrl("/?action=deposit"),
          actions: [
            { action: "open_promo", title: "জমা করুন" },
            { action: "dismiss_later", title: "পরে দেখব" }
          ],
          tierAccent: "silver",
          priority: 10,
          preferredSlotHour: getStaggeredSlotHour(member.uid, seg)
        });
      }
    }
  }

  decisions.sort((a, b) => a.priority - b.priority);
  return decisions;
}
