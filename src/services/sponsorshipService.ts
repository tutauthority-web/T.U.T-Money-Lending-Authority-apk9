import {
  Firestore,
  collection,
  doc,
  getDoc,
  getDocs,
  increment,
  query,
  runTransaction,
  setDoc,
  updateDoc,
  where,
  writeBatch
} from 'firebase/firestore';
import type {
  LiveSponsoredCampaign,
  SponsorshipApplicationDoc,
  SponsorCategory,
  SponsorCouponDoc,
  SponsorLedgerEntryDoc,
  SponsorPackageId,
  SponsorPaymentMethod,
  SponsorPinDoc,
  SponsorRecordTokenDoc,
  SponsorRedemptionLogDoc,
  SponsorDeletedLogDoc,
  SponsorshipConfigDoc,
  CreativeFocalPoints,
  MerchantMemberDoc
} from '../types/sponsorship';
import { extractCreativesPayloadForSave, resolveCampaignCreatives } from '../utils/creativeEngine';
import {
  DEFAULT_SPONSORSHIP_CONFIG,
  addDaysToDateKey,
  buildDailyImpressionDocId,
  buildMemberCouponDocId,
  computeCouponEffectiveStatus,
  computeSponsorPaymentStatus,
  formatReceiptNumber,
  generateSponsorPin,
  generateSponsorRecordToken,
  generateUniqueCouponCode,
  getDhakaDateKey,
  isBangladeshPhone,
  isCampaignLiveNow,
  mergeSponsorshipConfig,
  normalizeSponsorCategory,
  packageIdToCampaignType,
  resolveEffectivePackagePrice,
  sanitizeExternalUrl
} from '../utils/sponsorshipEngine';

export async function sha256HexClient(input: string): Promise<string> {
  if (typeof globalThis.crypto !== 'undefined' && globalThis.crypto.subtle) {
    const data = new TextEncoder().encode(input);
    const digest = await globalThis.crypto.subtle.digest('SHA-256', data);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  // Minimal deterministic fallback (only used if SubtleCrypto is absent)
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(16).padStart(8, '0').repeat(8);
}

export async function loadSponsorshipConfig(db: Firestore): Promise<SponsorshipConfigDoc> {
  try {
    const snap = await getDoc(doc(db, 'sponsorship_config', 'default'));
    if (!snap.exists()) return mergeSponsorshipConfig(DEFAULT_SPONSORSHIP_CONFIG);
    return mergeSponsorshipConfig(snap.data() as Partial<SponsorshipConfigDoc>);
  } catch (err) {
    console.warn('Could not read sponsorship_config/default, using defaults:', err);
    return mergeSponsorshipConfig(DEFAULT_SPONSORSHIP_CONFIG);
  }
}

export async function saveSponsorshipConfig(
  db: Firestore,
  config: SponsorshipConfigDoc,
  adminEmail: string
): Promise<SponsorshipConfigDoc> {
  const safe = mergeSponsorshipConfig({
    ...config,
    updatedAt: new Date().toISOString(),
    updatedBy: adminEmail
  });
  await setDoc(doc(db, 'sponsorship_config', 'default'), safe);
  return safe;
}

export interface SubmitSponsorApplicationInput {
  businessName: string;
  category: SponsorCategory;
  ownerName: string;
  whatsappNumber: string;
  offerHeadline: string;
  offerTerms: string;
  discountBadge: string;
  logoUrl: string;
  imageUrl?: string;
  bannerImage?: string;
  popupImage?: string;
  logoImage?: string;
  galleryImages?: string[];
  videoUrl?: string;
  imageFocalPoints?: CreativeFocalPoints;
  targetUrl?: string;
  applicantUid?: string;
  applicantEmail?: string;
  packageId: SponsorPackageId;
  paymentMethod: SponsorPaymentMethod;
  senderNumber: string;
  trxId: string;
  renewFromCampaignId?: string;
}

export async function submitSponsorApplication(
  db: Firestore,
  input: SubmitSponsorApplicationInput
): Promise<{ applicationId: string; expectedAmount: number; isFoundingPrice: boolean }> {
  const businessName = input.businessName.trim();
  const ownerName = input.ownerName.trim();
  const whatsappNumber = input.whatsappNumber.trim();
  const offerHeadline = input.offerHeadline.trim();
  const offerTerms = input.offerTerms.trim();
  const discountBadge = input.discountBadge.trim();
  const senderNumber = input.senderNumber.trim();
  const trxId = input.trxId.trim().toUpperCase();

  if (!businessName || businessName.length > 120) throw new Error('ব্যবসার নাম লিখুন (সর্বোচ্চ ১২০ অক্ষর)।');
  if (!ownerName || ownerName.length > 120) throw new Error('মালিকের নাম লিখুন।');
  if (!isBangladeshPhone(whatsappNumber)) throw new Error('সঠিক WhatsApp নম্বর দিন (01XXXXXXXXX)।');
  if (!offerHeadline || offerHeadline.length > 160) throw new Error('অফারের শিরোনাম লিখুন।');
  if (!offerTerms || offerTerms.length > 400) throw new Error('অফারের শর্তাবলী লিখুন।');
  if (!discountBadge || discountBadge.length > 40) throw new Error('ডিসকাউন্ট ব্যাজ লিখুন (যেমন: 15% OFF)।');
  if (!isBangladeshPhone(senderNumber)) throw new Error('সঠিক পেমেন্ট প্রেরক নম্বর দিন (01XXXXXXXXX)।');
  if (trxId.length < 4 || trxId.length > 40) throw new Error('সঠিক TrxID দিন।');

  const config = await loadSponsorshipConfig(db);
  const effective = resolveEffectivePackagePrice(input.packageId, config);
  const pkg = config.packages[input.packageId] || config.packages.listing;

  const appId = `spa-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  const safeTargetUrl = sanitizeExternalUrl(input.targetUrl);

  const resolvedCreatives = resolveCampaignCreatives({
    bannerImage: input.bannerImage || input.imageUrl || '',
    popupImage: input.popupImage || '',
    logoImage: input.logoImage || input.logoUrl || '',
    galleryImages: input.galleryImages || [],
    videoUrl: input.videoUrl || '',
    imageFocalPoints: input.imageFocalPoints
  });
  const creativesSave = extractCreativesPayloadForSave(resolvedCreatives);

  const payload: SponsorshipApplicationDoc = {
    id: appId,
    businessName,
    category: normalizeSponsorCategory(input.category),
    ownerName,
    whatsappNumber,
    offerHeadline,
    offerTerms,
    discountBadge,
    logoUrl: creativesSave.logoUrl || '',
    imageUrl: creativesSave.imageUrl || '',
    bannerImage: creativesSave.bannerImage || '',
    popupImage: creativesSave.popupImage || '',
    logoImage: creativesSave.logoImage || '',
    galleryImages: creativesSave.galleryImages || [],
    ...(creativesSave.videoUrl ? { videoUrl: creativesSave.videoUrl } : {}),
    imageFocalPoints: creativesSave.imageFocalPoints,
    targetUrl: safeTargetUrl,
    ...(input.applicantUid ? { applicantUid: input.applicantUid } : {}),
    ...(input.applicantEmail ? { applicantEmail: input.applicantEmail } : {}),
    packageId: input.packageId,
    packageName: pkg.nameEn,
    durationDays: effective.durationDays,
    isFoundingPrice: effective.isFoundingActive,
    expectedAmount: effective.activePrice,
    paymentMethod: input.paymentMethod,
    senderNumber,
    trxId,
    status: 'pending',
    ...(input.renewFromCampaignId?.trim()
      ? { renewFromCampaignId: input.renewFromCampaignId.trim() }
      : {}),
    createdAt: new Date().toISOString()
  };

  await setDoc(doc(db, 'sponsorship_applications', appId), payload);
  return {
    applicationId: appId,
    expectedAmount: effective.activePrice,
    isFoundingPrice: effective.isFoundingActive
  };
}

export async function approveSponsorApplication(params: {
  db: Firestore;
  application: SponsorshipApplicationDoc;
  adminEmail: string;
  paidAmount?: number;
  halalChecklist: {
    businessHalal: boolean;
    offerReal: boolean;
    noHaramProducts: boolean;
    termsClear: boolean;
  };
}): Promise<{
  campaignId: string;
  pin: string;
  recordToken: string;
  receiptNo: string;
  startDate: string;
  endDate: string;
}> {
  const { db, application, adminEmail, halalChecklist } = params;
  if (
    !halalChecklist.businessHalal ||
    !halalChecklist.offerReal ||
    !halalChecklist.noHaramProducts ||
    !halalChecklist.termsClear
  ) {
    throw new Error('Please confirm all 4 halal & safety checklist items before approving.');
  }

  const startDate = getDhakaDateKey();
  const durationDays = Math.max(1, Number(application.durationDays) || 7);
  const endDate = addDaysToDateKey(startDate, durationDays);
  const campaignId = `sp-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`;
  const receiptNo = formatReceiptNumber(campaignId, startDate);
  const pin = generateSponsorPin();
  const recordToken = generateSponsorRecordToken();
  const pinHash = await sha256HexClient(`${campaignId}:${pin}`);

  const expectedAmount = Math.max(0, Number(application.expectedAmount) || 0);
  const paidAmount = Math.max(0, Number(params.paidAmount ?? expectedAmount));
  const dueAmount = Math.max(0, expectedAmount - paidAmount);
  const paymentStatus = computeSponsorPaymentStatus(expectedAmount, paidAmount);

  const placement =
    application.packageId === 'banner_popup'
      ? 'entrance_popup'
      : application.packageId === 'banner'
      ? 'deals_hero'
      : 'partner_grid';

  const nowIso = new Date().toISOString();

  const resolvedAppCreatives = resolveCampaignCreatives({
    bannerImage: application.bannerImage || application.imageUrl || '',
    popupImage: application.popupImage || '',
    logoImage: application.logoImage || application.logoUrl || '',
    galleryImages: application.galleryImages || [],
    videoUrl: application.videoUrl || '',
    imageFocalPoints: application.imageFocalPoints
  });
  const savedAppCreatives = extractCreativesPayloadForSave(resolvedAppCreatives);

  const campaignPayload: Omit<LiveSponsoredCampaign, 'id'> = {
    companyName: application.businessName,
    dealValue: expectedAmount,
    paidAmount,
    dueAmount,
    paymentStatus,
    paymentMethod: application.paymentMethod,
    senderNumber: application.senderNumber,
    trxId: application.trxId,
    receiptNo,
    packageId: application.packageId,
    applicationId: application.id,
    campaignType: packageIdToCampaignType(application.packageId),
    promotionText: application.offerHeadline,
    specialOffer: application.offerHeadline,
    offerTerms: application.offerTerms,
    status: 'active',
    impressions: 0,
    clicks: 0,
    claimsCount: 0,
    redeemedCount: 0,
    startDate,
    endDate,
    logoUrl: savedAppCreatives.logoUrl || '',
    imageUrl: savedAppCreatives.imageUrl || '',
    bannerImage: savedAppCreatives.bannerImage || '',
    popupImage: savedAppCreatives.popupImage || '',
    logoImage: savedAppCreatives.logoImage || '',
    galleryImages: savedAppCreatives.galleryImages || [],
    ...(savedAppCreatives.videoUrl ? { videoUrl: savedAppCreatives.videoUrl } : {}),
    imageFocalPoints: savedAppCreatives.imageFocalPoints,
    targetUrl: sanitizeExternalUrl(application.targetUrl),
    placement,
    targetAudience: 'all',
    priority: application.packageId === 'banner_popup' ? 9 : application.packageId === 'banner' ? 7 : 5,
    isPinned: application.packageId !== 'listing',
    category: normalizeSponsorCategory(application.category),
    discountBadge: application.discountBadge,
    ctaLabel: 'Claim Coupon',
    accentColor: '#D97706',
    maxImpressions: 0,
    frequencyCapHours: 24,
    isSponsored: true,
    updatedAt: nowIso,
    createdBy: adminEmail
  };

  const ledgerEntry: SponsorLedgerEntryDoc = {
    id: `led-${campaignId}`,
    campaignId,
    applicationId: application.id,
    businessName: application.businessName,
    packageId: application.packageId,
    packageName: application.packageName,
    expectedAmount,
    paidAmount,
    dueAmount,
    paymentStatus,
    paymentMethod: application.paymentMethod,
    senderNumber: application.senderNumber,
    trxId: application.trxId,
    receiptNo,
    startDate,
    endDate,
    recordedAt: nowIso,
    recordedBy: adminEmail,
    notes: application.isFoundingPrice ? 'Founding Sponsor Offer' : 'Regular Package Rate'
  };

  const pinDoc: SponsorPinDoc = {
    campaignId,
    businessName: application.businessName,
    pin,
    pinHash,
    recordToken,
    createdAt: nowIso
  };

  const tokenDoc: SponsorRecordTokenDoc = {
    token: recordToken,
    campaignId,
    active: true,
    createdAt: nowIso,
    createdBy: adminEmail
  };

  const batch = writeBatch(db);
  batch.set(doc(db, 'sponsorships', campaignId), campaignPayload);
  batch.set(doc(db, 'sponsorship_ledger', ledgerEntry.id), ledgerEntry);
  batch.set(doc(db, 'sponsor_pins', campaignId), pinDoc);
  batch.set(doc(db, 'sponsor_record_tokens', recordToken), tokenDoc);
  batch.update(doc(db, 'sponsorship_applications', application.id), {
    status: 'approved',
    halalChecklist,
    approvedCampaignId: campaignId,
    reviewedBy: adminEmail,
    reviewedAt: nowIso
  });

  // Automatically link logged-in applicant as verified owner in merchantMembers
  if (application.applicantUid && application.applicantUid.trim().length > 0) {
    const ownerUid = application.applicantUid.trim();
    const memberDocId = `${campaignId}__${ownerUid}`;
    const ownerMember: MerchantMemberDoc = {
      id: memberDocId,
      campaignId,
      businessId: campaignId,
      uid: ownerUid,
      role: 'owner',
      status: 'active',
      memberEmail: application.applicantEmail || '',
      memberName: application.ownerName || application.businessName,
      linkedAt: nowIso,
      linkedBy: `approval:${adminEmail}`
    };
    batch.set(doc(db, 'merchantMembers', memberDocId), ownerMember);
  }

  if (application.isFoundingPrice) {
    batch.set(
      doc(db, 'sponsorship_config', 'default'),
      {
        foundingUsedCount: increment(1),
        updatedAt: nowIso,
        updatedBy: adminEmail
      },
      { merge: true }
    );
  }

  await batch.commit();
  return { campaignId, pin, recordToken, receiptNo, startDate, endDate };
}

export async function rejectSponsorApplication(params: {
  db: Firestore;
  applicationId: string;
  reason: string;
  adminEmail: string;
}): Promise<void> {
  const reason = params.reason.trim();
  if (!reason) throw new Error('Rejection reason is required.');
  await updateDoc(doc(params.db, 'sponsorship_applications', params.applicationId), {
    status: 'rejected',
    rejectionReason: reason,
    reviewedBy: params.adminEmail,
    reviewedAt: new Date().toISOString()
  });
}

export async function claimSponsorCoupon(params: {
  db: Firestore;
  campaign: LiveSponsoredCampaign;
  userId: string;
  memberName?: string;
  memberId?: string;
}): Promise<{ coupon: SponsorCouponDoc; alreadyClaimed: boolean }> {
  const { db, campaign, userId, memberName, memberId } = params;
  if (!userId) throw new Error('Please sign in to claim a coupon.');
  if (!isCampaignLiveNow(campaign)) {
    throw new Error('This offer is no longer active.');
  }

  const couponDocId = buildMemberCouponDocId(campaign.id, userId);
  const couponRef = doc(db, 'sponsorship_coupons', couponDocId);
  const campaignRef = doc(db, 'sponsorships', campaign.id);

  return runTransaction(db, async (tx) => {
    const existingSnap = await tx.get(couponRef);
    if (existingSnap.exists()) {
      const existing = existingSnap.data() as SponsorCouponDoc;
      return {
        coupon: { ...existing, status: computeCouponEffectiveStatus(existing) },
        alreadyClaimed: true
      };
    }

    const code = generateUniqueCouponCode(campaign.companyName);
    const coupon: SponsorCouponDoc = {
      id: couponDocId,
      campaignId: campaign.id,
      businessName: campaign.companyName,
      category: normalizeSponsorCategory(campaign.category),
      offerHeadline: campaign.specialOffer || campaign.promotionText,
      offerTerms: campaign.offerTerms || campaign.promotionText,
      discountBadge: campaign.discountBadge || 'OFFER',
      logoUrl: campaign.logoUrl || '',
      code,
      userId,
      memberName: memberName || '',
      memberId: memberId || '',
      status: 'active',
      expiryDate: String(campaign.endDate || '').slice(0, 10),
      claimedAt: new Date().toISOString()
    };

    tx.set(couponRef, coupon);
    tx.update(campaignRef, { claimsCount: increment(1) });
    return { coupon, alreadyClaimed: false };
  });
}

/**
 * Honest impression tracker:
 * Records strictly ONCE per member per campaign per Dhaka calendar day,
 * ONLY while the campaign is live (status === 'active' & within start/end date).
 */
export async function recordHonestDailyImpression(params: {
  db: Firestore;
  campaign: LiveSponsoredCampaign;
  userId: string;
}): Promise<boolean> {
  const { db, campaign, userId } = params;
  if (!userId || !isCampaignLiveNow(campaign)) return false;

  const dateKey = getDhakaDateKey();
  const localKey = `tut_imp_${campaign.id}_${userId}_${dateKey}`;
  try {
    if (typeof window !== 'undefined' && window.localStorage.getItem(localKey) === '1') {
      return false;
    }
  } catch {
    // ignore storage errors
  }

  const impDocId = buildDailyImpressionDocId(campaign.id, userId, dateKey);
  const impRef = doc(db, 'sponsorship_impressions', impDocId);
  const campRef = doc(db, 'sponsorships', campaign.id);

  try {
    const recorded = await runTransaction(db, async (tx) => {
      const existing = await tx.get(impRef);
      if (existing.exists()) return false;
      tx.set(impRef, {
        campaignId: campaign.id,
        userId,
        dateKey,
        createdAt: new Date().toISOString()
      });
      tx.update(campRef, { impressions: increment(1) });
      return true;
    });
    try {
      if (typeof window !== 'undefined') window.localStorage.setItem(localKey, '1');
    } catch {
      // ignore
    }
    return recorded;
  } catch (err) {
    console.warn('Skipped daily impression record:', err);
    return false;
  }
}

export async function recordHonestCampaignClick(
  db: Firestore,
  campaign: LiveSponsoredCampaign
): Promise<void> {
  if (!isCampaignLiveNow(campaign)) return;
  try {
    await updateDoc(doc(db, 'sponsorships', campaign.id), { clicks: increment(1) });
  } catch (err) {
    console.warn('Failed to record campaign click:', err);
  }
}

export async function resetCampaignStatsToZero(
  db: Firestore,
  campaignIds: string[],
  adminEmail: string
): Promise<void> {
  const batch = writeBatch(db);
  const nowIso = new Date().toISOString();
  for (const id of campaignIds) {
    batch.update(doc(db, 'sponsorships', id), {
      impressions: 0,
      clicks: 0,
      claimsCount: 0,
      redeemedCount: 0,
      updatedAt: nowIso,
      createdBy: adminEmail
    });
  }
  await batch.commit();
}

export async function adminLookupCouponByCode(
  db: Firestore,
  rawCode: string
): Promise<SponsorCouponDoc | null> {
  const code = rawCode.trim().toUpperCase();
  if (!code) return null;
  const q = query(collection(db, 'sponsorship_coupons'), where('code', '==', code));
  const snap = await getDocs(q);
  if (snap.empty) return null;
  const docData = snap.docs[0].data() as SponsorCouponDoc;
  return {
    ...docData,
    id: snap.docs[0].id,
    status: computeCouponEffectiveStatus(docData)
  };
}

export async function adminRedeemCoupon(
  db: Firestore,
  coupon: SponsorCouponDoc,
  adminEmail: string
): Promise<SponsorCouponDoc> {
  const effStatus = computeCouponEffectiveStatus(coupon);
  if (effStatus === 'used') throw new Error('This coupon has already been redeemed.');
  if (effStatus === 'expired') throw new Error('This coupon has expired.');

  const nowIso = new Date().toISOString();
  const redemptionLogRef = doc(collection(db, 'sponsorship_redemptions'));
  const redemptionLog: SponsorRedemptionLogDoc = {
    id: redemptionLogRef.id,
    couponId: coupon.id,
    couponCode: coupon.code,
    campaignId: coupon.campaignId,
    businessName: coupon.businessName,
    offerHeadline: coupon.offerHeadline,
    discountBadge: coupon.discountBadge,
    redeemedAt: nowIso,
    redeemedVia: 'admin',
    status: 'redeemed'
  };

  const batch = writeBatch(db);
  batch.update(doc(db, 'sponsorship_coupons', coupon.id), {
    status: 'used',
    redeemedAt: nowIso,
    redeemedBy: adminEmail
  });
  batch.update(doc(db, 'sponsorships', coupon.campaignId), {
    redeemedCount: increment(1)
  });
  batch.set(redemptionLogRef, redemptionLog);
  await batch.commit();

  return {
    ...coupon,
    status: 'used',
    redeemedAt: nowIso,
    redeemedBy: adminEmail
  };
}

export async function ensureSponsorPinDoc(
  db: Firestore,
  campaignId: string,
  businessName: string,
  adminEmail: string = ''
): Promise<SponsorPinDoc> {
  const ref = doc(db, 'sponsor_pins', campaignId);
  const snap = await getDoc(ref);
  const nowIso = new Date().toISOString();

  if (snap.exists()) {
    const existing = snap.data() as SponsorPinDoc;
    if (existing.recordToken && existing.recordToken.length >= 16) {
      return existing;
    }
    // Backfill unguessable recordToken for pre-existing approved campaigns
    const recordToken = generateSponsorRecordToken();
    const tokenDoc: SponsorRecordTokenDoc = {
      token: recordToken,
      campaignId,
      active: true,
      createdAt: nowIso,
      createdBy: adminEmail
    };
    const batch = writeBatch(db);
    batch.update(ref, { recordToken, updatedAt: nowIso });
    batch.set(doc(db, 'sponsor_record_tokens', recordToken), tokenDoc);
    await batch.commit();
    return { ...existing, recordToken, updatedAt: nowIso };
  }

  const pin = generateSponsorPin();
  const recordToken = generateSponsorRecordToken();
  const pinHash = await sha256HexClient(`${campaignId}:${pin}`);
  const payload: SponsorPinDoc = {
    campaignId,
    businessName,
    pin,
    pinHash,
    recordToken,
    createdAt: nowIso
  };
  const tokenDoc: SponsorRecordTokenDoc = {
    token: recordToken,
    campaignId,
    active: true,
    createdAt: nowIso,
    createdBy: adminEmail
  };
  const batch = writeBatch(db);
  batch.set(ref, payload);
  batch.set(doc(db, 'sponsor_record_tokens', recordToken), tokenDoc);
  await batch.commit();
  return payload;
}

export async function regenerateSponsorPin(
  db: Firestore,
  campaignId: string,
  businessName: string
): Promise<SponsorPinDoc> {
  const ref = doc(db, 'sponsor_pins', campaignId);
  const snap = await getDoc(ref);
  const existing = snap.exists() ? (snap.data() as SponsorPinDoc) : null;
  const pin = generateSponsorPin();
  const pinHash = await sha256HexClient(`${campaignId}:${pin}`);
  const nowIso = new Date().toISOString();
  const recordToken = existing?.recordToken || generateSponsorRecordToken();
  const payload: SponsorPinDoc = {
    campaignId,
    businessName,
    pin,
    pinHash,
    recordToken,
    createdAt: existing?.createdAt || nowIso,
    updatedAt: nowIso
  };

  if (!existing?.recordToken) {
    const batch = writeBatch(db);
    batch.set(ref, payload);
    batch.set(doc(db, 'sponsor_record_tokens', recordToken), {
      token: recordToken,
      campaignId,
      active: true,
      createdAt: nowIso
    } as SponsorRecordTokenDoc);
    await batch.commit();
  } else {
    await setDoc(ref, payload);
  }
  return payload;
}

export async function regenerateSponsorRecordToken(
  db: Firestore,
  campaignId: string,
  businessName: string,
  adminEmail: string
): Promise<SponsorPinDoc> {
  const ensured = await ensureSponsorPinDoc(db, campaignId, businessName, adminEmail);
  const oldToken = ensured.recordToken || '';
  const newToken = generateSponsorRecordToken();
  const nowIso = new Date().toISOString();

  const batch = writeBatch(db);
  if (oldToken) {
    batch.set(
      doc(db, 'sponsor_record_tokens', oldToken),
      {
        token: oldToken,
        campaignId,
        active: false,
        revokedAt: nowIso
      },
      { merge: true }
    );
  }
  batch.set(doc(db, 'sponsor_record_tokens', newToken), {
    token: newToken,
    campaignId,
    active: true,
    createdAt: nowIso,
    createdBy: adminEmail
  } as SponsorRecordTokenDoc);
  batch.update(doc(db, 'sponsor_pins', campaignId), {
    recordToken: newToken,
    updatedAt: nowIso
  });
  await batch.commit();

  return {
    ...ensured,
    recordToken: newToken,
    updatedAt: nowIso
  };
}

export async function logDeletedSponsorRecord(
  db: Firestore,
  entry: Omit<SponsorDeletedLogDoc, 'id' | 'deletedAt'>
): Promise<void> {
  const logRef = doc(collection(db, 'sponsorship_deleted_logs'));
  const payload: SponsorDeletedLogDoc = {
    ...entry,
    id: logRef.id,
    deletedAt: new Date().toISOString()
  };
  await setDoc(logRef, payload);
}
