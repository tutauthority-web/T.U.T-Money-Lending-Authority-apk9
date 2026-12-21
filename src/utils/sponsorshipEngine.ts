import type {
  EffectivePackagePrice,
  LiveSponsoredCampaign,
  SponsorCategory,
  SponsorCouponDoc,
  SponsorCouponStatus,
  SponsorPackageConfig,
  SponsorPackageId,
  SponsorPaymentStatus,
  SponsorshipConfigDoc
} from '../types/sponsorship';

export const SPONSOR_CATEGORIES: SponsorCategory[] = [
  'Coaching',
  'Food',
  'Books',
  'Mobile',
  'Online Shop',
  'Others'
];

export const SPONSOR_CATEGORY_LABELS_BN: Record<SponsorCategory, string> = {
  Coaching: 'কোচিং',
  Food: 'খাবার',
  Books: 'বই ও স্টেশনারি',
  Mobile: 'মোবাইল ও টেক',
  'Online Shop': 'অনলাইন শপ',
  Others: 'অন্যান্য'
};

export const SPONSOR_PACKAGE_ORDER: SponsorPackageId[] = [
  'listing',
  'banner',
  'banner_popup'
];

export const DEFAULT_FOUNDING_LIMIT = 10;

export const DEFAULT_SPONSOR_PACKAGES: Record<SponsorPackageId, SponsorPackageConfig> = {
  listing: {
    id: 'listing',
    nameEn: 'Listing',
    nameBn: 'লিস্টিং প্যাকেজ',
    subtitleBn: 'Deals পেজে আপনার অফার কার্ড থাকবে',
    foundingPrice: 19,
    regularPrice: 39,
    durationDays: 7,
    includesBanner: false,
    includesPopup: false,
    placement: 'partner_grid',
    featuresBn: [
      'Deals পেজে Sponsored ডিল কার্ড',
      'সদস্যদের জন্য ইউনিক কুপন কোড ক্লেইম',
      '৪-ডিজিট PIN দিয়ে রিডেম যাচাই',
      'সত্য ভিউ, ক্লেইম ও রিডিম হিসাব'
    ]
  },
  banner: {
    id: 'banner',
    nameEn: 'Banner',
    nameBn: 'ব্যানার প্যাকেজ',
    subtitleBn: 'Deals পেজের উপরে ব্যানার + লিস্টিং',
    foundingPrice: 29,
    regularPrice: 59,
    durationDays: 7,
    includesBanner: true,
    includesPopup: false,
    placement: 'deals_hero',
    featuresBn: [
      'লিস্টিং প্যাকেজের সব সুবিধা',
      'Deals পেজের শীর্ষে Sponsored ব্যানার',
      'লোগো ও অফার হাইলাইট রোটেশন',
      '৪-ডিজিট PIN দিয়ে রিডেম যাচাই'
    ]
  },
  banner_popup: {
    id: 'banner_popup',
    nameEn: 'Banner + Popup',
    nameBn: 'ব্যানার + পপআপ',
    subtitleBn: 'ব্যানার + লিস্টিং + দৈনিক সর্বোচ্চ ১টি পপআপ',
    foundingPrice: 49,
    regularPrice: 99,
    durationDays: 7,
    includesBanner: true,
    includesPopup: true,
    placement: 'entrance_popup',
    featuresBn: [
      'ব্যানার ও লিস্টিং-এর সব সুবিধা',
      'অ্যাপে প্রবেশের পর দিনে ১বার পপআপ',
      'সর্বোচ্চ ভিজিবিলিটি ও ক্লেইম সুবিধা',
      '৪-ডিজিট PIN দিয়ে রিডেম যাচাই'
    ]
  }
};

export const DEFAULT_SPONSORSHIP_CONFIG: SponsorshipConfigDoc = {
  foundingLimit: DEFAULT_FOUNDING_LIMIT,
  foundingUsedCount: 0,
  packages: DEFAULT_SPONSOR_PACKAGES,
  bkashNumber: '',
  nagadNumber: '',
  whatsappNumber: '8801713710607',
  studentReachLabel: 'সক্রিয় শিক্ষার্থী সদস্যদের কাছে সরাসরি আপনার অফার পৌঁছান'
};

export const HALAL_CHECKLIST_ITEMS = [
  { key: 'businessHalal', label: 'ব্যবসাটি সম্পূর্ণ হালাল ও বৈধ (Business is halal & lawful)' },
  { key: 'offerReal', label: 'অফারটি বাস্তব এবং যাচাইযোগ্য (Offer is genuine & verifiable)' },
  { key: 'noHaramProducts', label: 'কোনো সুদ, জুয়া, অ্যালকোহল বা হারাম পণ্য নেই (No interest/gambling/alcohol/haram)' },
  { key: 'termsClear', label: 'শর্তাবলী ও মেয়াদ পরিষ্কারভাবে লেখা আছে (Terms & expiry are clear)' }
] as const;

export const HALAL_REJECT_REASONS = [
  'Haram product or service (interest, gambling, alcohol, or prohibited goods)',
  'Unclear or misleading offer terms',
  'Offer could not be verified as real',
  'Invalid or unmatched payment / TrxID',
  'Inappropriate or low-quality content',
  'Duplicate or expired promotion'
];

export const DEFAULT_POPUP_COOLDOWN_HOURS = 24;
export const ALLOWED_POPUP_COOLDOWN_HOURS = [24, 48, 72] as const;

export function getDhakaDateKey(date: Date = new Date()): string {
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Dhaka',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit'
    }).formatToParts(date);
    const y = parts.find((p) => p.type === 'year')?.value || String(date.getUTCFullYear());
    const m = parts.find((p) => p.type === 'month')?.value || String(date.getUTCMonth() + 1).padStart(2, '0');
    const d = parts.find((p) => p.type === 'day')?.value || String(date.getUTCDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  } catch {
    const dhakaMs = date.getTime() + 6 * 60 * 60 * 1000;
    return new Date(dhakaMs).toISOString().slice(0, 10);
  }
}

export function addDaysToDateKey(dateKey: string, days: number): string {
  const safe = /^\d{4}-\d{2}-\d{2}$/.test(dateKey) ? dateKey : getDhakaDateKey();
  const dt = new Date(`${safe}T00:00:00Z`);
  dt.setUTCDate(dt.getUTCDate() + Math.max(1, Math.round(days || 7)));
  return dt.toISOString().slice(0, 10);
}

export function mergeSponsorshipConfig(raw?: Partial<SponsorshipConfigDoc> | null): SponsorshipConfigDoc {
  const src = raw || {};
  const pkgs: Record<SponsorPackageId, SponsorPackageConfig> = {
    listing: { ...DEFAULT_SPONSOR_PACKAGES.listing, ...(src.packages?.listing || {}) },
    banner: { ...DEFAULT_SPONSOR_PACKAGES.banner, ...(src.packages?.banner || {}) },
    banner_popup: { ...DEFAULT_SPONSOR_PACKAGES.banner_popup, ...(src.packages?.banner_popup || {}) }
  };

  for (const id of SPONSOR_PACKAGE_ORDER) {
    const p = pkgs[id];
    const def = DEFAULT_SPONSOR_PACKAGES[id];
    p.id = id;
    p.foundingPrice = Math.max(1, Number(p.foundingPrice) || def.foundingPrice);
    p.regularPrice = Math.max(1, Number(p.regularPrice) || def.regularPrice);
    p.durationDays = Math.max(1, Math.min(365, Math.round(Number(p.durationDays) || def.durationDays)));
    p.includesBanner = def.includesBanner;
    p.includesPopup = def.includesPopup;
    p.placement = def.placement;
    if (!Array.isArray(p.featuresBn) || p.featuresBn.length === 0) {
      p.featuresBn = def.featuresBn;
    }
  }

  return {
    foundingLimit: Math.max(0, Math.round(Number(src.foundingLimit ?? DEFAULT_FOUNDING_LIMIT))),
    foundingUsedCount: Math.max(0, Math.round(Number(src.foundingUsedCount ?? 0))),
    packages: pkgs,
    bkashNumber: String(src.bkashNumber || '').trim(),
    nagadNumber: String(src.nagadNumber || '').trim(),
    whatsappNumber: String(src.whatsappNumber || DEFAULT_SPONSORSHIP_CONFIG.whatsappNumber).replace(/[^\d]/g, ''),
    studentReachLabel: String(src.studentReachLabel || DEFAULT_SPONSORSHIP_CONFIG.studentReachLabel).trim(),
    updatedAt: src.updatedAt,
    updatedBy: src.updatedBy
  };
}

export function resolveEffectivePackagePrice(
  packageId: SponsorPackageId,
  config: SponsorshipConfigDoc
): EffectivePackagePrice {
  const safeCfg = mergeSponsorshipConfig(config);
  const pkg = safeCfg.packages[packageId] || safeCfg.packages.listing;
  const remainingFoundingSlots = Math.max(0, safeCfg.foundingLimit - safeCfg.foundingUsedCount);
  const isFoundingActive = remainingFoundingSlots > 0;
  return {
    packageId,
    activePrice: isFoundingActive ? pkg.foundingPrice : pkg.regularPrice,
    regularPrice: pkg.regularPrice,
    foundingPrice: pkg.foundingPrice,
    isFoundingActive,
    remainingFoundingSlots,
    durationDays: pkg.durationDays
  };
}

export function getMinimumLivePackagePrice(config: SponsorshipConfigDoc): number {
  const prices = SPONSOR_PACKAGE_ORDER.map((id) => resolveEffectivePackagePrice(id, config).activePrice);
  return Math.min(...prices);
}

export function normalizeSponsorCategory(raw?: string | null): SponsorCategory {
  const val = String(raw || '').trim();
  if ((SPONSOR_CATEGORIES as string[]).includes(val)) {
    return val as SponsorCategory;
  }
  const lower = val.toLowerCase();
  if (lower.includes('coach') || lower.includes('edu') || lower.includes('tutor') || lower.includes('class')) return 'Coaching';
  if (lower.includes('food') || lower.includes('cafe') || lower.includes('rest')) return 'Food';
  if (lower.includes('book') || lower.includes('station') || lower.includes('library')) return 'Books';
  if (lower.includes('mobile') || lower.includes('telecom') || lower.includes('tech') || lower.includes('phone')) return 'Mobile';
  if (lower.includes('shop') || lower.includes('store') || lower.includes('fashion') || lower.includes('online')) return 'Online Shop';
  return 'Others';
}

export function isCampaignLiveNow(
  campaign: Partial<LiveSponsoredCampaign>,
  todayDateKey: string = getDhakaDateKey()
): boolean {
  if (!campaign || !campaign.id) return false;
  if (campaign.id === 'config_seeded') return false;
  if (campaign.status !== 'active') return false;
  const start = String(campaign.startDate || '').slice(0, 10);
  const end = String(campaign.endDate || '').slice(0, 10);
  if (start && /^\d{4}-\d{2}-\d{2}$/.test(start) && todayDateKey < start) return false;
  if (end && /^\d{4}-\d{2}-\d{2}$/.test(end) && todayDateKey > end) return false;
  if (
    typeof campaign.maxImpressions === 'number' &&
    campaign.maxImpressions > 0 &&
    (campaign.impressions || 0) >= campaign.maxImpressions
  ) {
    return false;
  }
  return true;
}

export function isBannerEligibleCampaign(campaign: Partial<LiveSponsoredCampaign>): boolean {
  if (campaign.packageId === 'banner' || campaign.packageId === 'banner_popup') return true;
  return campaign.placement === 'deals_hero' || campaign.placement === 'entrance_popup' || campaign.placement === 'all';
}

export function isPopupEligibleCampaign(
  campaign: Partial<LiveSponsoredCampaign>,
  todayDateKey: string = getDhakaDateKey()
): boolean {
  if (!isCampaignLiveNow(campaign, todayDateKey)) return false;
  if (campaign.packageId === 'banner_popup') return true;
  if (campaign.packageId === 'listing' || campaign.packageId === 'banner') return false;
  return campaign.placement === 'entrance_popup';
}

export function shouldShowEntrancePopupNow(params: {
  enabled: boolean;
  isPaymentOrCheckoutOpen: boolean;
  lastShownDateKey: string | null;
  lastShownTimestampMs: number;
  cooldownHours: number;
  todayDateKey?: string;
  nowMs?: number;
}): boolean {
  if (!params.enabled) return false;
  if (params.isPaymentOrCheckoutOpen) return false;
  const today = params.todayDateKey || getDhakaDateKey();
  // Hard cap: max once per Dhaka calendar day per member
  if (params.lastShownDateKey === today) return false;
  // Minimum 24h cooldown (never "Every Session" / 0)
  const effectiveCooldownHours = Math.max(24, Number(params.cooldownHours) || 24);
  const now = params.nowMs ?? Date.now();
  if (params.lastShownTimestampMs > 0 && now - params.lastShownTimestampMs < effectiveCooldownHours * 3600 * 1000) {
    return false;
  }
  return true;
}

export function computeCouponEffectiveStatus(
  coupon: Pick<SponsorCouponDoc, 'status' | 'expiryDate'>,
  todayDateKey: string = getDhakaDateKey()
): SponsorCouponStatus {
  if (coupon.status === 'used') return 'used';
  const exp = String(coupon.expiryDate || '').slice(0, 10);
  if (exp && /^\d{4}-\d{2}-\d{2}$/.test(exp) && todayDateKey > exp) {
    return 'expired';
  }
  return coupon.status === 'expired' ? 'expired' : 'active';
}

export function computeSponsorPaymentStatus(expectedAmount: number, paidAmount: number): SponsorPaymentStatus {
  const exp = Math.max(0, Number(expectedAmount) || 0);
  const paid = Math.max(0, Number(paidAmount) || 0);
  if (exp <= 0 && paid > 0) return 'paid';
  if (paid >= exp && exp > 0) return 'paid';
  if (paid > 0 && paid < exp) return 'partial';
  return 'due';
}

export function sanitizeExternalUrl(raw?: string | null): string {
  const val = String(raw || '').trim();
  if (!val) return '';
  if (val.startsWith('/')) return val;
  if (/^https?:\/\//i.test(val)) return val;
  return '';
}

export function buildMemberCouponDocId(campaignId: string, userId: string): string {
  const safeCamp = String(campaignId || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
  const safeUid = String(userId || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
  return `${safeCamp}__${safeUid}`;
}

export function buildDailyImpressionDocId(campaignId: string, userId: string, dateKey: string = getDhakaDateKey()): string {
  const safeCamp = String(campaignId || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 56);
  const safeUid = String(userId || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 56);
  const safeDay = String(dateKey || '').replace(/[^0-9-]/g, '').slice(0, 10);
  return `${safeCamp}__${safeUid}__${safeDay}`;
}

export function generateUniqueCouponCode(businessName: string, seedSuffix?: string): string {
  const prefix = String(businessName || 'TUT')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 4)
    .padEnd(3, 'T');

  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let suffix = '';
  if (seedSuffix && seedSuffix.length >= 4) {
    suffix = seedSuffix.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
  } else if (typeof globalThis.crypto !== 'undefined' && typeof globalThis.crypto.getRandomValues === 'function') {
    const bytes = new Uint8Array(6);
    globalThis.crypto.getRandomValues(bytes);
    for (let i = 0; i < 6; i++) {
      suffix += alphabet[bytes[i] % alphabet.length];
    }
  } else {
    for (let i = 0; i < 6; i++) {
      suffix += alphabet[Math.floor(Math.random() * alphabet.length)];
    }
  }

  return `TUT-${prefix}-${suffix}`;
}

export function generateSponsorPin(): string {
  if (typeof globalThis.crypto !== 'undefined' && typeof globalThis.crypto.getRandomValues === 'function') {
    const arr = new Uint32Array(1);
    globalThis.crypto.getRandomValues(arr);
    return String(1000 + (arr[0] % 9000));
  }
  return String(1000 + Math.floor(Math.random() * 9000));
}

export function isValidFourDigitPin(pin: string): boolean {
  return /^\d{4}$/.test(String(pin || '').trim());
}

/**
 * Generates a long, cryptographically random, URL-safe record token (192 bits of entropy).
 */
export function generateSponsorRecordToken(): string {
  const bytes = new Uint8Array(24);
  if (typeof globalThis.crypto !== 'undefined' && typeof globalThis.crypto.getRandomValues === 'function') {
    globalThis.crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i++) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes[i];
    const b1 = bytes[i + 1] ?? 0;
    const b2 = bytes[i + 2] ?? 0;
    out += alphabet[b0 >> 2];
    out += alphabet[((b0 & 3) << 4) | (b1 >> 4)];
    out += alphabet[((b1 & 15) << 2) | (b2 >> 6)];
    out += alphabet[b2 & 63];
  }
  return out;
}

export function isCampaignExpiredByDate(
  campaign?: Partial<Pick<LiveSponsoredCampaign, 'endDate' | 'status'>> | null,
  todayDateKey: string = getDhakaDateKey()
): boolean {
  if (!campaign) return false;
  if (campaign.status === 'completed') return true;
  const end = String(campaign.endDate || '').slice(0, 10);
  return Boolean(end && /^\d{4}-\d{2}-\d{2}$/.test(end) && todayDateKey > end);
}

export function formatReadableDateTime(iso?: string | null): string {
  if (!iso) return '';
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return String(iso).slice(0, 16);
    return d.toLocaleString('en-GB', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit'
    });
  } catch {
    return String(iso).slice(0, 16);
  }
}

export function formatReceiptNumber(campaignId: string, dateKey: string = getDhakaDateKey()): string {
  const shortDay = dateKey.replace(/-/g, '').slice(2);
  const tail = String(campaignId || '').replace(/[^a-zA-Z0-9]/g, '').toUpperCase().slice(-5).padStart(5, '0');
  return `SP-${shortDay}-${tail}`;
}

export function isBangladeshPhone(raw: string): boolean {
  const digits = String(raw || '').replace(/[^\d]/g, '');
  return /^(?:88)?01[3-9]\d{8}$/.test(digits);
}

export function normalizeBangladeshWhatsapp(raw: string): string {
  const digits = String(raw || '').replace(/[^\d]/g, '');
  if (digits.startsWith('8801') && digits.length === 13) return digits;
  if (digits.startsWith('01') && digits.length === 11) return `88${digits}`;
  return digits;
}

export function packageIdToCampaignType(
  packageId: SponsorPackageId
): 'Premium Partner' | 'Strategic Collab' | 'Community Sponsor' {
  if (packageId === 'banner_popup') return 'Premium Partner';
  if (packageId === 'banner') return 'Strategic Collab';
  return 'Community Sponsor';
}

export function packageIdToLabel(packageId: SponsorPackageId, lang: 'en' | 'bn' = 'en'): string {
  const pkg = DEFAULT_SPONSOR_PACKAGES[packageId] || DEFAULT_SPONSOR_PACKAGES.listing;
  return lang === 'bn' ? pkg.nameBn : pkg.nameEn;
}
