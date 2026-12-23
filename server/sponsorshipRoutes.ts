import type express from 'express';
import crypto from 'crypto';
import { getPromoAdminFirestore } from './firebaseAdmin';
import { mountMerchantRoutes, verifyPinScrypt } from './merchantRoutes';
import {
  createFirestoreTokenStore,
  ensureTokensForCampaignWithStore,
  validateAndResolveTokenEncryptionKey,
  validateTokenAgainstStore
} from './sponsorTokenService';
import {
  DEFAULT_SPONSORSHIP_CONFIG,
  computeCouponEffectiveStatus,
  formatReadableDateTime,
  getDhakaDateKey,
  isCampaignExpiredByDate,
  isValidFourDigitPin,
  mergeSponsorshipConfig,
  packageIdToLabel
} from '../src/utils/sponsorshipEngine';
import type {
  LiveSponsoredCampaign,
  SponsorCouponDoc,
  SponsorLedgerEntryDoc,
  SponsorPackageId,
  SponsorPinDoc,
  SponsorPublicCouponRow,
  SponsorPublicRecordResponse
} from '../src/types/sponsorship';

export interface SponsorshipRoutesDeps {
  app: express.Express;
  safeAsync: (fn: express.RequestHandler) => express.RequestHandler;
  firebaseConfig?: {
    projectId?: string;
    firestoreDatabaseId?: string;
  };
  checkRateLimit?: (key: string, maxRequests: number, windowMs: number) => boolean;
  verifyFirebaseIdToken?: (
    idToken: string
  ) => Promise<{ localId: string; email?: string; displayName?: string; emailVerified?: boolean } | null>;
  verifyCallerIsAdmin?: (
    req: express.Request
  ) => Promise<{ uid: string; email?: string; name?: string } | null>;
  signingSecret?: string;
}

function sha256Hex(input: string): string {
  return crypto.createHash('sha256').update(input).digest('hex');
}

function safeEqualHex(a: string, b: string): boolean {
  const ba = Buffer.from(String(a || ''), 'utf8');
  const bb = Buffer.from(String(b || ''), 'utf8');
  if (ba.length !== bb.length) return false;
  return crypto.timingSafeEqual(ba, bb);
}

class VerifyError extends Error {
  status: number;
  errorCode: string;
  extra?: Record<string, any>;

  constructor(status: number, errorCode: string, message: string, extra?: Record<string, any>) {
    super(message);
    this.status = status;
    this.errorCode = errorCode;
    this.extra = extra;
  }
}

export function mountSponsorshipRoutes({
  app,
  safeAsync,
  firebaseConfig,
  checkRateLimit,
  verifyFirebaseIdToken,
  verifyCallerIsAdmin,
  signingSecret
}: SponsorshipRoutesDeps): void {
  const getAdminDb = () =>
    getPromoAdminFirestore(firebaseConfig?.projectId, firebaseConfig?.firestoreDatabaseId);

  let encryptionSecret = '';
  const rawTokenEncKey = process.env.TUT_TOKEN_ENCRYPTION_KEY;
  try {
    encryptionSecret = validateAndResolveTokenEncryptionKey(rawTokenEncKey);
  } catch (err: any) {
    const msg = err?.message || 'TUT_TOKEN_ENCRYPTION_KEY is missing or shorter than 32 characters.';
    const isBuildEsmCheck = process.env.TUT_BUILD_ESM_CHECK === '1';
    const isStrictRuntime =
      process.env.NODE_ENV === 'production' ||
      process.env.VERCEL === '1' ||
      process.env.VERCEL === 'true';
    if (isBuildEsmCheck) {
      console.log('[ESM Check] Notice: TUT_TOKEN_ENCRYPTION_KEY is not set during build-time import check (enforced loudly at runtime startup).');
    } else if (isStrictRuntime) {
      throw new Error(`[FATAL STARTUP ERROR] ${msg}`);
    } else {
      console.error(`[STARTUP ERROR] ${msg} Sponsor/merchant token encryption is DISABLED (no temporary key generated).`);
    }
  }

  mountMerchantRoutes({
    app,
    safeAsync,
    getAdminDb,
    verifyFirebaseIdToken,
    verifyCallerIsAdmin,
    signingSecret,
    encryptionSecret
  });

  // Public package configuration (non-sensitive pricing/durations/receiving numbers only)
  app.get(
    '/api/sponsorship/public-config',
    safeAsync(async (_req, res) => {
      try {
        const adminDb = getAdminDb();
        if (!adminDb) {
          return res.json({
            success: true,
            source: 'default',
            config: mergeSponsorshipConfig(DEFAULT_SPONSORSHIP_CONFIG)
          });
        }
        const snap = await adminDb.collection('sponsorship_config').doc('default').get();
        const config = snap.exists
          ? mergeSponsorshipConfig(snap.data() as any)
          : mergeSponsorshipConfig(DEFAULT_SPONSORSHIP_CONFIG);
        return res.json({ success: true, source: 'firestore', config });
      } catch (err) {
        console.error('[public-config] error:', err);
        return res.json({
          success: true,
          source: 'default',
          config: mergeSponsorshipConfig(DEFAULT_SPONSORSHIP_CONFIG)
        });
      }
    })
  );

  // Public non-sensitive campaign header for /verify-coupon?campaign=[id] (NEVER returns PIN or token)
  app.get(
    '/api/sponsorship/verify-campaign-info',
    safeAsync(async (req, res) => {
      try {
        const campaignId = String(req.query?.campaign || '').trim();
        if (!campaignId || campaignId.length > 100 || !/^[a-zA-Z0-9_-]+$/.test(campaignId)) {
          return res.status(400).json({
            success: false,
            message: 'ক্যাম্পেইন তথ্য সঠিক নয়।'
          });
        }

        const adminDb = getAdminDb();
        if (!adminDb) {
          return res.status(503).json({
            success: false,
            errorCode: 'SERVER_ERROR',
            message: 'সার্ভারে সাময়িক সমস্যা হয়েছে, অনুগ্রহ করে আবার চেষ্টা করুন।'
          });
        }

        const campSnap = await adminDb.collection('sponsorships').doc(campaignId).get();
        if (!campSnap.exists) {
          return res.status(404).json({
            success: false,
            errorCode: 'NOT_FOUND',
            message: 'এই ক্যাম্পেইনটি পাওয়া যায়নি।'
          });
        }

        const camp = campSnap.data() as LiveSponsoredCampaign;
        const expired = isCampaignExpiredByDate(camp);
        return res.json({
          success: true,
          campaign: {
            id: campSnap.id,
            businessName: camp.companyName || '',
            category: camp.category || '',
            logoUrl: camp.logoUrl || '',
            offerHeadline: camp.specialOffer || camp.promotionText || '',
            discountBadge: camp.discountBadge || '',
            startDate: camp.startDate || '',
            endDate: camp.endDate || '',
            status: expired ? 'expired' : camp.status || 'active',
            isExpired: expired
          }
        });
      } catch (err) {
        console.error('[verify-campaign-info] error:', err);
        return res.status(503).json({
          success: false,
          errorCode: 'SERVER_ERROR',
          message: 'সার্ভারে সাময়িক সমস্যা হয়েছে, অনুগ্রহ করে আবার চেষ্টা করুন।'
        });
      }
    })
  );

  // Public permanent sponsor record page API (unguessable token, read-only, NO PIN, NO member PII)
  app.get(
    '/api/sponsorship/record/:token',
    safeAsync(async (req, res) => {
      const clientIp =
        String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() ||
        req.socket?.remoteAddress ||
        'unknown';

      if (checkRateLimit && !checkRateLimit(`sponsor-record:${clientIp}`, 60, 10 * 60 * 1000)) {
        return res.status(429).json({
          success: false,
          message: 'অনেকবার চেষ্টা করা হয়েছে। একটু পরে আবার চেষ্টা করুন।'
        });
      }

      try {
        const token = String(req.params?.token || '').trim();
        const adminDb = getAdminDb();
        if (!adminDb) {
          return res.status(503).json({
            success: false,
            errorCode: 'SERVER_ERROR',
            message: 'সার্ভারে সাময়িক সমস্যা হয়েছে, অনুগ্রহ করে আবার চেষ্টা করুন।'
          });
        }

        const tokenStore = createFirestoreTokenStore(adminDb);
        const validation = await validateTokenAgainstStore({
          store: tokenStore,
          rawToken: token,
          expectedType: 'record',
          endpoint: 'sponsor-record',
          encryptionSecret
        });

        if (validation.ok === false) {
          return res.status(validation.status).json({
            success: false,
            errorCode: validation.errorCode,
            message: validation.message
          });
        }

        const campaignId = validation.campaignId;
        const camp = validation.campaign;
        const [ledgerSnap, couponsSnap] = await Promise.all([
          adminDb.collection('sponsorship_ledger').where('campaignId', '==', campaignId).limit(5).get(),
          adminDb.collection('sponsorship_coupons').where('campaignId', '==', campaignId).limit(500).get()
        ]);

        const ledgerDoc = ledgerSnap.empty
          ? null
          : (ledgerSnap.docs[0].data() as SponsorLedgerEntryDoc);

        const todayKey = getDhakaDateKey();
        const expired = isCampaignExpiredByDate(camp, todayKey);
        const packageId: SponsorPackageId =
          camp.packageId || ledgerDoc?.packageId || 'listing';

        // STRICT PRIVACY: expose ONLY coupon code, status, claimedAt, redeemedAt, expiryDate (no member PII)
        const coupons: SponsorPublicCouponRow[] = couponsSnap.docs
          .map((d) => {
            const raw = d.data() as SponsorCouponDoc;
            return {
              code: raw.code,
              status: computeCouponEffectiveStatus(raw, todayKey),
              claimedAt: raw.claimedAt || '',
              redeemedAt: raw.redeemedAt || null,
              expiryDate: raw.expiryDate || String(camp.endDate || '').slice(0, 10)
            };
          })
          .sort((a, b) => String(b.claimedAt).localeCompare(String(a.claimedAt)));

        const responsePayload: SponsorPublicRecordResponse = {
          campaignId,
          businessName: camp.companyName || ledgerDoc?.businessName || '',
          category: camp.category || 'Others',
          offerHeadline: camp.specialOffer || camp.promotionText || '',
          offerTerms: camp.offerTerms || '',
          discountBadge: camp.discountBadge || 'OFFER',
          logoUrl: camp.logoUrl || '',
          imageUrl: camp.imageUrl || '',
          packageId,
          packageName: ledgerDoc?.packageName || packageIdToLabel(packageId, 'en'),
          startDate: camp.startDate || ledgerDoc?.startDate || '',
          endDate: camp.endDate || ledgerDoc?.endDate || '',
          status: expired ? 'expired' : camp.status === 'draft' ? 'paused' : (camp.status || 'active'),
          impressions: Number(camp.impressions) || 0,
          clicks: Number(camp.clicks) || 0,
          claimsCount: Number(camp.claimsCount ?? coupons.length) || 0,
          redeemedCount:
            Number(camp.redeemedCount ?? coupons.filter((c) => c.status === 'used').length) || 0,
          payment: {
            receiptNo: ledgerDoc?.receiptNo || camp.receiptNo || `SP-${campaignId.slice(-6).toUpperCase()}`,
            expectedAmount: Number(ledgerDoc?.expectedAmount ?? camp.dealValue ?? 0),
            paidAmount: Number(ledgerDoc?.paidAmount ?? camp.paidAmount ?? camp.dealValue ?? 0),
            dueAmount: Number(ledgerDoc?.dueAmount ?? camp.dueAmount ?? 0),
            paymentStatus: ledgerDoc?.paymentStatus || camp.paymentStatus || 'paid',
            paymentMethod: String(ledgerDoc?.paymentMethod || camp.paymentMethod || 'Manual'),
            trxId: String(ledgerDoc?.trxId || camp.trxId || ''),
            recordedAt: ledgerDoc?.recordedAt || camp.updatedAt || '',
            notes: ''
          },
          coupons,
          verifyPath: `/verify-coupon?campaign=${encodeURIComponent(campaignId)}`
        };

        return res.json({
          success: true,
          record: responsePayload
        });
      } catch (err) {
        console.error('[sponsor-record] error:', err);
        return res.status(503).json({
          success: false,
          errorCode: 'SERVER_ERROR',
          message: 'সার্ভারে সাময়িক সমস্যা হয়েছে, অনুগ্রহ করে আবার চেষ্টা করুন।'
        });
      }
    })
  );

  // Public sponsor coupon verification & redemption (requires coupon code + 4-digit sponsor PIN)
  // STRICT Firestore transaction rule: ALL reads execute BEFORE ANY write!
  app.post(
    '/api/sponsorship/verify-coupon',
    safeAsync(async (req, res) => {
      const clientIp =
        String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() ||
        req.socket?.remoteAddress ||
        'unknown';

      if (checkRateLimit && !checkRateLimit(`sponsor-verify:${clientIp}`, 25, 10 * 60 * 1000)) {
        return res.status(429).json({
          success: false,
          errorCode: 'RATE_LIMITED',
          message: 'অনেকবার চেষ্টা করা হয়েছে। একটু পরে আবার চেষ্টা করুন।'
        });
      }

      const couponCode = String(req.body?.couponCode || '')
        .trim()
        .toUpperCase();
      const pin = String(req.body?.pin || '').trim();
      const requestedCampaignId = String(req.body?.campaignId || '').trim();

      if (!couponCode || couponCode.length < 5 || couponCode.length > 32) {
        return res.status(400).json({
          success: false,
          errorCode: 'INVALID_CODE',
          message: 'সঠিক কুপন কোড লিখুন'
        });
      }

      if (!isValidFourDigitPin(pin)) {
        return res.status(400).json({
          success: false,
          errorCode: 'INVALID_PIN_FORMAT',
          message: 'PIN সঠিক নয়'
        });
      }

      try {
        const adminDb = getAdminDb();
        if (!adminDb) {
          console.error('[verify-coupon] Admin Firestore instance unavailable');
          return res.status(503).json({
            success: false,
            errorCode: 'SERVER_UNCONFIGURED',
            message: 'এই মুহূর্তে যাচাই করা যাচ্ছে না, একটু পরে আবার চেষ্টা করুন'
          });
        }

        // Lookup coupon reference outside the write phase so transaction reads all docs up-front
        const couponQuery = await adminDb
          .collection('sponsorship_coupons')
          .where('code', '==', couponCode)
          .limit(1)
          .get();

        if (couponQuery.empty) {
          return res.status(404).json({
            success: false,
            errorCode: 'COUPON_NOT_FOUND',
            message: 'কুপনটি পাওয়া যায়নি'
          });
        }

        const couponDocRef = couponQuery.docs[0].ref;
        const initialCoupon = couponQuery.docs[0].data() as SponsorCouponDoc;
        const campaignId = String(initialCoupon.campaignId || '');

        if (!campaignId) {
          return res.status(404).json({
            success: false,
            errorCode: 'COUPON_NOT_FOUND',
            message: 'কুপনটি পাওয়া যায়নি'
          });
        }

        if (requestedCampaignId && requestedCampaignId !== campaignId) {
          return res.status(404).json({
            success: false,
            errorCode: 'WRONG_CAMPAIGN',
            message: 'কুপনটি পাওয়া যায়নি'
          });
        }

        const campRef = adminDb.collection('sponsorships').doc(campaignId);
        const pinRef = adminDb.collection('sponsor_pins').doc(campaignId);
        const redemptionLogRef = adminDb.collection('sponsorship_redemptions').doc();

        const nowIso = new Date().toISOString();
        const todayKey = getDhakaDateKey();

        const result = await adminDb.runTransaction(async (tx) => {
          // ── PHASE 1: ALL READS FIRST (ZERO WRITES BEFORE THIS FINISHES) ──
          const [freshCouponSnap, campSnap, pinSnap] = await Promise.all([
            tx.get(couponDocRef),
            tx.get(campRef),
            tx.get(pinRef)
          ]);

          // ── PHASE 2: VALIDATE EVERYTHING IN MEMORY ──
          if (!freshCouponSnap.exists) {
            throw new VerifyError(404, 'COUPON_NOT_FOUND', 'কুপনটি পাওয়া যায়নি');
          }

          const fresh = freshCouponSnap.data() as SponsorCouponDoc;

          if (requestedCampaignId && fresh.campaignId !== requestedCampaignId) {
            throw new VerifyError(404, 'WRONG_CAMPAIGN', 'কুপনটি পাওয়া যায়নি');
          }

          if (!pinSnap.exists) {
            throw new VerifyError(403, 'INVALID_PIN', 'PIN সঠিক নয়');
          }

          const pinData = pinSnap.data() as SponsorPinDoc;
          const pinOk =
            pinData.pinHash && pinData.pinHash.startsWith('scrypt$')
              ? verifyPinScrypt(pin, pinData.pinHash)
              : safeEqualHex(
                  pinData.pinHash || sha256Hex(`${campaignId}:${pinData.pin || ''}`),
                  sha256Hex(`${campaignId}:${pin}`)
                );
          if (!pinOk) {
            // Failed PIN attempt leaves coupon untouched & Active
            throw new VerifyError(403, 'INVALID_PIN', 'PIN সঠিক নয়');
          }

          const effectiveStatus = computeCouponEffectiveStatus(fresh, todayKey);
          if (effectiveStatus === 'used') {
            const usedDateLabel = formatReadableDateTime(fresh.redeemedAt);
            throw new VerifyError(
              409,
              'ALREADY_REDEEMED',
              usedDateLabel
                ? `এই কুপনটি আগেই ব্যবহার করা হয়েছে (${usedDateLabel})`
                : 'এই কুপনটি আগেই ব্যবহার করা হয়েছে',
              { redeemedAt: fresh.redeemedAt || null }
            );
          }

          if (effectiveStatus === 'expired') {
            throw new VerifyError(410, 'EXPIRED', 'কুপনটির মেয়াদ শেষ', {
              expiryDate: fresh.expiryDate || null
            });
          }

          if (!campSnap.exists) {
            throw new VerifyError(404, 'COUPON_NOT_FOUND', 'কুপনটি পাওয়া যায়নি');
          }

          const campData = campSnap.data() as LiveSponsoredCampaign;
          if (campData.status !== 'active' || isCampaignExpiredByDate(campData, todayKey)) {
            throw new VerifyError(410, 'EXPIRED', 'কুপনটির মেয়াদ শেষ', {
              expiryDate: campData.endDate || fresh.expiryDate || null
            });
          }

          // ── PHASE 3: ALL WRITES LAST ──
          const prevRedeemed = Number(campData.redeemedCount || 0);

          tx.update(couponDocRef, {
            status: 'used',
            redeemedAt: nowIso,
            redeemedBy: `sponsor_pin:${campaignId}`
          });

          tx.update(campRef, {
            redeemedCount: prevRedeemed + 1
          });

          tx.set(redemptionLogRef, {
            id: redemptionLogRef.id,
            couponId: freshCouponSnap.id,
            couponCode: fresh.code,
            campaignId,
            businessName: fresh.businessName || campData.companyName || '',
            offerHeadline: fresh.offerHeadline || campData.specialOffer || '',
            discountBadge: fresh.discountBadge || campData.discountBadge || '',
            redeemedAt: nowIso,
            redeemedVia: 'sponsor_pin',
            status: 'redeemed'
          });

          return {
            code: fresh.code,
            campaignId,
            merchantToken: pinData.recordToken || campaignId,
            businessName: fresh.businessName || campData.companyName || '',
            offerHeadline: fresh.offerHeadline || campData.specialOffer || '',
            discountBadge: fresh.discountBadge || campData.discountBadge || '',
            expiryDate: fresh.expiryDate,
            redeemedAt: nowIso
          };
        });

        // Resolve/ensure merchant token through unified token service (safe: PIN already verified!)
        let merchantToken = result.merchantToken;
        try {
          const ensured = await ensureTokensForCampaignWithStore({
            store: createFirestoreTokenStore(adminDb),
            campaignId: result.campaignId,
            encryptionSecret,
            createdBy: 'verify_coupon_upgrade'
          });
          merchantToken = ensured.merchantToken;
        } catch {
          // Non-blocking: fall back to existing campaignId/token if token store transiently unavailable
        }

        return res.json({
          success: true,
          message: 'কুপন সফলভাবে যাচাই ও রিডিম হয়েছে!',
          coupon: { ...result, merchantToken },
          merchantToken
        });
      } catch (err: any) {
        if (err instanceof VerifyError) {
          return res.status(err.status).json({
            success: false,
            errorCode: err.errorCode,
            message: err.message,
            ...(err.extra || {})
          });
        }
        console.error('[verify-coupon] unexpected error:', err);
        return res.status(500).json({
          success: false,
          errorCode: 'SYSTEM_ERROR',
          message: 'এই মুহূর্তে যাচাই করা যাচ্ছে না, একটু পরে আবার চেষ্টা করুন'
        });
      }
    })
  );
}
