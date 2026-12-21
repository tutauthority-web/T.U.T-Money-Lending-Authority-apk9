import type express from 'express';
import crypto from 'crypto';
import { getPromoAdminFirestore } from './firebaseAdmin';
import {
  DEFAULT_SPONSORSHIP_CONFIG,
  computeCouponEffectiveStatus,
  isValidFourDigitPin,
  mergeSponsorshipConfig
} from '../src/utils/sponsorshipEngine';
import type { SponsorCouponDoc, SponsorPinDoc } from '../src/types/sponsorship';

export interface SponsorshipRoutesDeps {
  app: express.Express;
  safeAsync: (fn: express.RequestHandler) => express.RequestHandler;
  firebaseConfig?: {
    projectId?: string;
    firestoreDatabaseId?: string;
  };
  checkRateLimit?: (key: string, maxRequests: number, windowMs: number) => boolean;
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

export function mountSponsorshipRoutes({
  app,
  safeAsync,
  firebaseConfig,
  checkRateLimit
}: SponsorshipRoutesDeps): void {
  const getAdminDb = () =>
    getPromoAdminFirestore(firebaseConfig?.projectId, firebaseConfig?.firestoreDatabaseId);

  // Public package configuration (non-sensitive pricing/durations/receiving numbers only)
  app.get(
    '/api/sponsorship/public-config',
    safeAsync(async (_req, res) => {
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
    })
  );

  // Public sponsor coupon verification & redemption (requires coupon code + 4-digit sponsor PIN)
  app.post(
    '/api/sponsorship/verify-coupon',
    safeAsync(async (req, res) => {
      const clientIp =
        String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() ||
        req.socket?.remoteAddress ||
        'unknown';

      if (checkRateLimit && !checkRateLimit(`sponsor-verify:${clientIp}`, 20, 10 * 60 * 1000)) {
        return res.status(429).json({
          success: false,
          errorCode: 'RATE_LIMITED',
          message: 'অনেকবার চেষ্টা করা হয়েছে। অনুগ্রহ করে কিছুক্ষণ পর আবার চেষ্টা করুন।'
        });
      }

      const couponCode = String(req.body?.couponCode || '')
        .trim()
        .toUpperCase();
      const pin = String(req.body?.pin || '').trim();

      if (!couponCode || couponCode.length < 5 || couponCode.length > 32) {
        return res.status(400).json({
          success: false,
          errorCode: 'INVALID_CODE',
          message: 'সঠিক কুপন কোড লিখুন।'
        });
      }

      if (!isValidFourDigitPin(pin)) {
        return res.status(400).json({
          success: false,
          errorCode: 'INVALID_PIN_FORMAT',
          message: '৪ ডিজিটের সঠিক PIN লিখুন।'
        });
      }

      const adminDb = getAdminDb();
      if (!adminDb) {
        return res.status(503).json({
          success: false,
          errorCode: 'SERVER_UNCONFIGURED',
          message:
            'স্বয়ংক্রিয় যাচাই সেবা এখন সাময়িকভাবে বন্ধ আছে। অনুগ্রহ করে T.U.T. Admin-এর মাধ্যমে কুপন যাচাই করুন।'
        });
      }

      const couponQuery = await adminDb
        .collection('sponsorship_coupons')
        .where('code', '==', couponCode)
        .limit(1)
        .get();

      if (couponQuery.empty) {
        return res.status(404).json({
          success: false,
          errorCode: 'COUPON_NOT_FOUND',
          message: 'এই কুপন কোডটি পাওয়া যায়নি।'
        });
      }

      const couponDoc = couponQuery.docs[0];
      const coupon = { id: couponDoc.id, ...(couponDoc.data() as SponsorCouponDoc) };

      const pinSnap = await adminDb.collection('sponsor_pins').doc(coupon.campaignId).get();
      if (!pinSnap.exists) {
        return res.status(403).json({
          success: false,
          errorCode: 'PIN_NOT_FOUND',
          message: 'এই ক্যাম্পেইনের PIN সেট করা হয়নি। T.U.T. Admin-এর সাথে যোগাযোগ করুন।'
        });
      }

      const pinData = pinSnap.data() as SponsorPinDoc;
      const expectedHash = pinData.pinHash || sha256Hex(`${coupon.campaignId}:${pinData.pin}`);
      const providedHash = sha256Hex(`${coupon.campaignId}:${pin}`);
      if (!safeEqualHex(expectedHash, providedHash)) {
        return res.status(403).json({
          success: false,
          errorCode: 'INVALID_PIN',
          message: 'ভুল PIN। সঠিক ৪ ডিজিটের স্পনসর PIN দিন।'
        });
      }

      const effectiveStatus = computeCouponEffectiveStatus(coupon);
      if (effectiveStatus === 'used') {
        return res.status(409).json({
          success: false,
          errorCode: 'ALREADY_REDEEMED',
          message: 'এই কুপনটি আগেই ব্যবহার (Redeemed) করা হয়েছে।',
          redeemedAt: coupon.redeemedAt || null
        });
      }

      if (effectiveStatus === 'expired') {
        return res.status(410).json({
          success: false,
          errorCode: 'EXPIRED',
          message: 'এই কুপনটির মেয়াদ শেষ হয়ে গেছে।',
          expiryDate: coupon.expiryDate
        });
      }

      const nowIso = new Date().toISOString();
      const result = await adminDb.runTransaction(async (tx) => {
        const freshCouponSnap = await tx.get(couponDoc.ref);
        if (!freshCouponSnap.exists) {
          throw new Error('COUPON_NOT_FOUND');
        }
        const fresh = freshCouponSnap.data() as SponsorCouponDoc;
        if (fresh.status === 'used') {
          throw new Error('ALREADY_REDEEMED');
        }

        tx.update(couponDoc.ref, {
          status: 'used',
          redeemedAt: nowIso,
          redeemedBy: `sponsor_pin:${coupon.campaignId}`
        });

        const campRef = adminDb.collection('sponsorships').doc(coupon.campaignId);
        const campSnap = await tx.get(campRef);
        if (campSnap.exists) {
          const prevRedeemed = Number(campSnap.data()?.redeemedCount || 0);
          tx.update(campRef, { redeemedCount: prevRedeemed + 1 });
        }

        return {
          code: fresh.code,
          businessName: fresh.businessName,
          offerHeadline: fresh.offerHeadline,
          discountBadge: fresh.discountBadge,
          expiryDate: fresh.expiryDate,
          redeemedAt: nowIso
        };
      });

      return res.json({
        success: true,
        message: 'কুপন সফলভাবে যাচাই ও রিডিম হয়েছে!',
        coupon: result
      });
    })
  );
}
