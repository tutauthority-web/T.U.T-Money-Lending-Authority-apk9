import type express from 'express';
import crypto from 'crypto';
import type { Firestore } from 'firebase-admin/firestore';
import {
  computeCouponEffectiveStatus,
  formatReadableDateTime,
  generateSponsorPin,
  getDhakaDateKey,
  isCampaignExpiredByDate,
  isValidFourDigitPin,
  packageIdToLabel
} from '../src/utils/sponsorshipEngine';
import {
  addDaysOffset,
  buildLast7DaysKeys,
  computeCampaignDaysProgress,
  computeConversionFunnel,
  computePercentDelta,
  extractManualFallbackCode,
  extractMemberFirstName,
  isoToDhakaDateKey,
  summarizeDeviceUserAgent
} from '../src/utils/merchantAnalytics';
import type {
  AdminMerchantCampaignSummary,
  LiveSponsoredCampaign,
  MerchantDashboardData,
  MerchantHomeData,
  MerchantPublicInfo,
  MerchantRecentRedemption,
  MerchantRole,
  MerchantSessionDoc,
  SponsorCouponDoc,
  SponsorLedgerEntryDoc,
  SponsorPackageId,
  SponsorPinDoc,
  SponsorStaffDoc,
  MerchantMemberDoc
} from '../src/types/sponsorship';
import {
  buildMerchantMemberDocId,
  mountMerchantExtensionsRoutes
} from './merchantExtensionsRoutes';
import {
  createFirestoreTokenStore,
  ensureTokensForCampaignWithStore,
  validateTokenAgainstStore
} from './sponsorTokenService';
import { mountSponsorTokenAdminRoutes } from './sponsorTokenRoutes';

export interface MerchantRoutesDeps {
  app: express.Express;
  safeAsync: (fn: express.RequestHandler) => express.RequestHandler;
  getAdminDb: () => Firestore | null;
  verifyFirebaseIdToken?: (
    idToken: string
  ) => Promise<{ localId: string; email?: string; displayName?: string; emailVerified?: boolean } | null>;
  verifyCallerIsAdmin?: (
    req: express.Request
  ) => Promise<{ uid: string; email?: string; name?: string } | null>;
  signingSecret?: string;
  encryptionSecret?: string;
}

const SESSION_COOKIE_NAME = 'tut_merchant_session';
const SESSION_TTL_MS = 12 * 60 * 60 * 1000; // 12 hours
const QR_TOKEN_TTL_SEC = 60; // rotates every 60 seconds
const PREVIEW_TOKEN_TTL_SEC = 120; // 2 min to tap Confirm
const PIN_LOCK_MAX_FAILS = 5;
const PIN_LOCK_DURATION_MS = 15 * 60 * 1000; // 15 min lockout

function sha256Hex(input: string): string {
  return crypto.createHash('sha256').update(input).digest('hex');
}

function safeEqual(a: string, b: string): boolean {
  const ba = Buffer.from(String(a || ''), 'utf8');
  const bb = Buffer.from(String(b || ''), 'utf8');
  if (ba.length !== bb.length) return false;
  return crypto.timingSafeEqual(ba, bb);
}

export function hashPinScrypt(pin: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(String(pin), salt, 32).toString('hex');
  return `scrypt$${salt}$${derived}`;
}

export function verifyPinScrypt(pin: string, storedHash: string): boolean {
  if (!storedHash || !storedHash.startsWith('scrypt$')) return false;
  const parts = storedHash.split('$');
  if (parts.length !== 3) return false;
  const [, salt, hex] = parts;
  if (!salt || !hex) return false;
  const derived = crypto.scryptSync(String(pin), salt, 32).toString('hex');
  return safeEqual(derived, hex);
}

function verifyOwnerPinHash(pin: string, campaignId: string, pinData: SponsorPinDoc): {
  ok: boolean;
  needsUpgrade: boolean;
} {
  if (pinData.pinHash && pinData.pinHash.startsWith('scrypt$')) {
    return { ok: verifyPinScrypt(pin, pinData.pinHash), needsUpgrade: false };
  }
  const legacyExpected = pinData.pinHash || (pinData.pin ? sha256Hex(`${campaignId}:${pinData.pin}`) : '');
  const providedLegacy = sha256Hex(`${campaignId}:${pin}`);
  if (legacyExpected && safeEqual(legacyExpected, providedLegacy)) {
    return { ok: true, needsUpgrade: true };
  }
  if (pinData.pin && safeEqual(String(pinData.pin), String(pin))) {
    return { ok: true, needsUpgrade: true };
  }
  return { ok: false, needsUpgrade: false };
}

function toBase64Url(buf: Buffer | string): string {
  return Buffer.from(buf)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

function fromBase64Url(b64u: string): string {
  const padLen = (4 - (b64u.length % 4)) % 4;
  const b64 = b64u.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat(padLen);
  return Buffer.from(b64, 'base64').toString('utf8');
}

function signToken(prefix: string, payloadObj: Record<string, any>, secret: string): string {
  const encoded = toBase64Url(JSON.stringify(payloadObj));
  const sig = toBase64Url(
    crypto.createHmac('sha256', secret).update(`${prefix}.${encoded}`).digest().subarray(0, 18)
  );
  return `${prefix}.${encoded}.${sig}`;
}

function verifySignedToken<T = Record<string, any>>(
  raw: string,
  expectedPrefix: string,
  secret: string
): { valid: boolean; payload?: T } {
  const parts = String(raw || '').trim().split('.');
  if (parts.length !== 3) return { valid: false };
  const [prefix, encoded, sig] = parts;
  if (prefix !== expectedPrefix || !encoded || !sig) return { valid: false };
  const expectedSig = toBase64Url(
    crypto.createHmac('sha256', secret).update(`${prefix}.${encoded}`).digest().subarray(0, 18)
  );
  if (!safeEqual(sig, expectedSig)) return { valid: false };
  try {
    const parsed = JSON.parse(fromBase64Url(encoded)) as T;
    return { valid: true, payload: parsed };
  } catch {
    return { valid: false };
  }
}

function parseCookies(cookieHeader?: string): Record<string, string> {
  const out: Record<string, string> = {};
  if (!cookieHeader) return out;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    if (k) out[k] = decodeURIComponent(v);
  }
  return out;
}

function isRequestHttps(req: express.Request): boolean {
  const xf = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim().toLowerCase();
  if (xf === 'https') return true;
  if (xf === 'http') return false;
  return Boolean(req.secure);
}

function setMerchantCookie(req: express.Request, res: express.Response, rawToken: string): void {
  const secure = isRequestHttps(req);
  const parts = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(rawToken)}`,
    'HttpOnly',
    'Path=/',
    `Max-Age=${Math.floor(SESSION_TTL_MS / 1000)}`
  ];
  if (secure) {
    parts.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }
  res.setHeader('Set-Cookie', parts.join('; '));
}

function clearMerchantCookie(req: express.Request, res: express.Response): void {
  const secure = isRequestHttps(req);
  const parts = [
    `${SESSION_COOKIE_NAME}=`,
    'HttpOnly',
    'Path=/',
    'Max-Age=0'
  ];
  if (secure) {
    parts.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }
  res.setHeader('Set-Cookie', parts.join('; '));
}

function extractMerchantRawToken(req: express.Request): string {
  const auth = String(req.headers.authorization || '').trim();
  if (auth.startsWith('Bearer ')) {
    const bearer = auth.slice(7).trim();
    if (bearer && bearer.length >= 20 && !bearer.includes('.')) {
      return bearer;
    }
  }
  const cookies = parseCookies(req.headers.cookie);
  return String(cookies[SESSION_COOKIE_NAME] || '').trim();
}

function isSameOriginOrCustomHeader(req: express.Request): boolean {
  const xrw = String(req.headers['x-requested-with'] || '').trim().toLowerCase();
  if (xrw === 'tut-merchant') return true;
  const origin = String(req.headers.origin || '').trim();
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim();
  if (!origin) return true; // non-browser curl/API call
  if (!host) return false;
  try {
    const parsed = new URL(origin);
    return parsed.host === host;
  } catch {
    return false;
  }
}

class MerchantApiError extends Error {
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

function getClientIp(req: express.Request): string {
  return (
    String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() ||
    req.socket?.remoteAddress ||
    'unknown'
  );
}

function buildPublicInfo(
  campaignId: string,
  campaignToken: string,
  camp: LiveSponsoredCampaign,
  todayKey: string
): MerchantPublicInfo {
  const isExpired = isCampaignExpiredByDate(camp, todayKey);
  return {
    campaignId,
    campaignToken,
    businessName: camp.companyName || '',
    category: camp.category || 'Others',
    logoUrl: camp.logoUrl || '',
    offerHeadline: camp.specialOffer || camp.promotionText || '',
    discountBadge: camp.discountBadge || 'OFFER',
    startDate: String(camp.startDate || '').slice(0, 10),
    endDate: String(camp.endDate || '').slice(0, 10),
    status: isExpired ? 'expired' : camp.status === 'draft' ? 'paused' : camp.status || 'active',
    isExpired,
    isVerified: true
  };
}

export function mountMerchantRoutes({
  app,
  safeAsync,
  getAdminDb,
  verifyFirebaseIdToken,
  verifyCallerIsAdmin,
  signingSecret,
  encryptionSecret: providedEncryptionSecret
}: MerchantRoutesDeps): void {
  const secret =
    signingSecret?.trim() ||
    process.env.TUT_MERCHANT_SIGNING_SECRET?.trim() ||
    process.env.TUT_GATEWAY_SIGNING_SECRET?.trim() ||
    crypto.randomBytes(32).toString('hex');
  const encryptionSecret =
    providedEncryptionSecret?.trim() ||
    process.env.TUT_TOKEN_ENCRYPTION_KEY?.trim() ||
    '';

  async function resolveCampaignByTokenOrId(
    adminDb: Firestore,
    tokenOrId: string,
    endpoint: string = 'merchant-resolve'
  ): Promise<{
    campaignId: string;
    campaignToken: string;
    camp: LiveSponsoredCampaign;
    matchedBySecretToken: boolean;
  } | null> {
    const store = createFirestoreTokenStore(adminDb);
    const result = await validateTokenAgainstStore({
      store,
      rawToken: tokenOrId,
      expectedType: 'merchant',
      endpoint,
      encryptionSecret,
      allowCampaignIdFallback: true
    });
    if (result.ok === false) {
      return null;
    }
    return {
      campaignId: result.campaignId,
      campaignToken: result.canonicalToken,
      camp: result.campaign,
      matchedBySecretToken: result.matchedBy !== 'campaign_id_fallback'
    };
  }

  async function requireMerchantSession(
    adminDb: Firestore,
    req: express.Request,
    opts?: { ownerOnly?: boolean; requireSameOrigin?: boolean }
  ): Promise<{
    sessionRef: FirebaseFirestore.DocumentReference | null;
    session: MerchantSessionDoc & { authType?: 'pin' | 'firebase'; uid?: string };
  }> {
    if (opts?.requireSameOrigin && !isSameOriginOrCustomHeader(req)) {
      throw new MerchantApiError(403, 'ORIGIN_DENIED', 'অনুরোধটি অনুমোদিত নয়।');
    }

    // Option A: Linked Firebase Auth ID token (owner/staff account opening from Deals card)
    const authHeader = String(req.headers.authorization || '').trim();
    const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    const requestedCampaignRef = String(
      req.headers['x-campaign-id'] || req.query?.campaign || req.params?.campaignToken || req.body?.campaignId || ''
    ).trim();

    if (bearer && bearer.includes('.') && verifyFirebaseIdToken && requestedCampaignRef) {
      const decoded = await verifyFirebaseIdToken(bearer);
      if (decoded?.localId) {
        const resolved = await resolveCampaignByTokenOrId(adminDb, requestedCampaignRef);
        if (!resolved) {
          throw new MerchantApiError(404, 'CAMPAIGN_NOT_FOUND', 'ক্যাম্পেইনটি পাওয়া যায়নি।');
        }
        const memberDocId = buildMerchantMemberDocId(resolved.campaignId, decoded.localId);
        const memberSnap = await adminDb.collection('merchantMembers').doc(memberDocId).get();
        if (memberSnap.exists) {
          const member = memberSnap.data() as MerchantMemberDoc;
          if (member.status === 'active') {
            if (opts?.ownerOnly && member.role !== 'owner') {
              throw new MerchantApiError(
                403,
                'OWNER_ONLY',
                'এই পেজটি দেখার অনুমতি শুধু মালিকের (Owner) আছে।'
              );
            }
            const nowIso = new Date().toISOString();
            const fakeExp = new Date(Date.now() + SESSION_TTL_MS).toISOString();
            return {
              sessionRef: null,
              session: {
                id: `fb-${decoded.localId.slice(0, 10)}`,
                tokenHash: '',
                campaignId: resolved.campaignId,
                role: member.role,
                actorName: member.memberName || decoded.displayName || decoded.email || (member.role === 'owner' ? 'Owner' : 'Staff'),
                deviceInfo: summarizeDeviceUserAgent(req.headers['user-agent']),
                createdAt: member.linkedAt || nowIso,
                expiresAt: fakeExp,
                active: true,
                authType: 'firebase',
                uid: decoded.localId
              }
            };
          }
        }
        // If the browser happens to be signed into a different/unlinked Google account
        // while holding a valid 12-hour PIN session cookie, fall through to Option B below.
        const fallbackCookieToken = extractMerchantRawToken(req);
        if (!fallbackCookieToken) {
          throw new MerchantApiError(
            403,
            'ACCESS_REVOKED',
            'এই ব্যবসায় আপনার অ্যাক্সেস নেই অথবা বাতিল করা হয়েছে।'
          );
        }
      }
    }

    // Option B: Existing 12-hour PIN session cookie
    const rawToken = extractMerchantRawToken(req);
    if (!rawToken) {
      throw new MerchantApiError(401, 'SESSION_REQUIRED', 'দয়া করে আপনার PIN দিয়ে Merchant Mode চালু করুন।');
    }
    const tokenHash = sha256Hex(rawToken);
    const sessionRef = adminDb.collection('merchant_sessions').doc(tokenHash);
    const snap = await sessionRef.get();
    if (!snap.exists) {
      throw new MerchantApiError(401, 'SESSION_INVALID', 'সেশনটি শেষ হয়ে গেছে। আবার PIN দিন।');
    }

    const session = snap.data() as MerchantSessionDoc;
    if (!session.active) {
      throw new MerchantApiError(401, 'SESSION_REVOKED', 'সেশনটি লক বা বাতিল করা হয়েছে। আবার PIN দিন।');
    }
    if (new Date(session.expiresAt).getTime() <= Date.now()) {
      await sessionRef.update({ active: false, revokedAt: new Date().toISOString(), revokedBy: 'expired' }).catch(() => {});
      throw new MerchantApiError(401, 'SESSION_EXPIRED', '১২ ঘণ্টার সেশন শেষ হয়েছে। আবার PIN দিন।');
    }

    if (opts?.ownerOnly && session.role !== 'owner') {
      throw new MerchantApiError(
        403,
        'OWNER_ONLY',
        'এই পেজটি দেখার অনুমতি শুধু মালিকের (Owner) আছে।'
      );
    }

    return { sessionRef, session: { ...session, authType: 'pin' } };
  }

  async function revokeCampaignSessions(
    adminDb: Firestore,
    campaignId: string,
    revokedBy: string,
    exceptSessionDocId?: string
  ): Promise<number> {
    const snap = await adminDb
      .collection('merchant_sessions')
      .where('campaignId', '==', campaignId)
      .where('active', '==', true)
      .limit(100)
      .get();
    const nowIso = new Date().toISOString();
    const batch = adminDb.batch();
    let count = 0;
    for (const d of snap.docs) {
      if (exceptSessionDocId && d.id === exceptSessionDocId) continue;
      batch.update(d.ref, {
        active: false,
        revokedAt: nowIso,
        revokedBy
      });
      count++;
    }
    if (count > 0) await batch.commit();
    return count;
  }

  async function verifyAdminRequest(req: express.Request): Promise<{ uid: string; email: string; name: string }> {
    if (!verifyCallerIsAdmin) {
      throw new MerchantApiError(503, 'ADMIN_AUTH_UNAVAILABLE', 'Admin authentication unavailable.');
    }
    const admin = await verifyCallerIsAdmin(req);
    if (!admin) {
      throw new MerchantApiError(403, 'ADMIN_ONLY', 'Admin permission required.');
    }
    return {
      uid: admin.uid,
      email: admin.email || 'admin',
      name: admin.name || admin.email || 'Admin'
    };
  }

  // ── 1. MEMBER: Mint short-lived (60s) signed rotating QR token ──
  app.post(
    '/api/sponsorship/coupon-qr-token',
    safeAsync(async (req, res) => {
      try {
        const authHeader = String(req.headers.authorization || '').trim();
        const idToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
        if (!idToken || !verifyFirebaseIdToken) {
          return res.status(401).json({
            success: false,
            message: 'QR দেখার জন্য লগইন করুন।'
          });
        }
        const decoded = await verifyFirebaseIdToken(idToken);
        if (!decoded?.localId) {
          return res.status(401).json({
            success: false,
            message: 'লগইন সেশন যাচাই করা যায়নি।'
          });
        }

        const couponId = String(req.body?.couponId || '').trim();
        if (!couponId || couponId.length > 160 || !/^[A-Za-z0-9_-]+$/.test(couponId)) {
          return res.status(400).json({
            success: false,
            message: 'কুপন তথ্য সঠিক নয়।'
          });
        }

        const adminDb = getAdminDb();
        if (!adminDb) {
          return res.status(503).json({
            success: false,
            message: 'এই মুহূর্তে QR তৈরি করা যাচ্ছে না।'
          });
        }

        const couponSnap = await adminDb.collection('sponsorship_coupons').doc(couponId).get();
        if (!couponSnap.exists) {
          return res.status(404).json({
            success: false,
            message: 'কুপনটি পাওয়া যায়নি।'
          });
        }

        const coupon = couponSnap.data() as SponsorCouponDoc;
        if (coupon.userId !== decoded.localId) {
          return res.status(403).json({
            success: false,
            message: 'এই কুপনটি আপনার নয়।'
          });
        }

        const effective = computeCouponEffectiveStatus(coupon);
        if (effective !== 'active') {
          return res.status(409).json({
            success: false,
            errorCode: effective === 'used' ? 'ALREADY_REDEEMED' : 'EXPIRED',
            message:
              effective === 'used'
                ? 'এই কুপনটি আগেই ব্যবহার করা হয়েছে।'
                : 'কুপনটির মেয়াদ শেষ।'
          });
        }

        const nowSec = Math.floor(Date.now() / 1000);
        const expSec = nowSec + QR_TOKEN_TTL_SEC;
        const qrToken = signToken(
          'TQ1',
          { cid: couponSnap.id, camp: coupon.campaignId, exp: expSec },
          secret
        );

        return res.json({
          success: true,
          qrToken,
          expiresAtMs: expSec * 1000,
          serverNowMs: Date.now(),
          ttlSeconds: QR_TOKEN_TTL_SEC,
          fallbackCode: extractManualFallbackCode(coupon.code)
        });
      } catch (err) {
        console.error('[coupon-qr-token] error:', err);
        return res.status(500).json({
          success: false,
          message: 'এই মুহূর্তে QR তৈরি করা যাচ্ছে না।'
        });
      }
    })
  );

  // ── 2. PUBLIC: Non-sensitive renewal prefill for /advertise?renew=... ──
  app.get(
    '/api/sponsorship/renew-info',
    safeAsync(async (req, res) => {
      try {
        const ref = String(req.query?.ref || '').trim();
        const adminDb = getAdminDb();
        if (!adminDb || !ref) {
          return res.status(404).json({ success: false, message: 'পূর্ববর্তী ক্যাম্পেইন পাওয়া যায়নি।' });
        }

        const resolved = await resolveCampaignByTokenOrId(adminDb, ref);
        if (!resolved) {
          return res.status(404).json({ success: false, message: 'পূর্ববর্তী ক্যাম্পেইন পাওয়া যায়নি।' });
        }
        const { campaignId, camp } = resolved;
        return res.json({
          success: true,
          prefill: {
            previousCampaignId: campaignId,
            businessName: camp.companyName || '',
            category: camp.category || 'Others',
            offerHeadline: camp.specialOffer || camp.promotionText || '',
            offerTerms: camp.offerTerms || '',
            discountBadge: camp.discountBadge || '',
            logoUrl: camp.logoUrl || '',
            imageUrl: camp.imageUrl || '',
            targetUrl: camp.targetUrl || '',
            packageId: camp.packageId || 'listing'
          }
        });
      } catch (err) {
        console.error('[renew-info] error:', err);
        return res.status(500).json({ success: false, message: 'তথ্য লোড করা যায়নি।' });
      }
    })
  );

  // ── 3. MERCHANT: Context check (public token-authenticated; distinct error codes) ──
  app.get(
    '/api/merchant/context/:campaignToken',
    safeAsync(async (req, res) => {
      try {
        const adminDb = getAdminDb();
        if (!adminDb) {
          return res.status(503).json({
            success: false,
            errorCode: 'SERVER_ERROR',
            message: 'সার্ভারে সাময়িক সমস্যা হয়েছে, অনুগ্রহ করে আবার চেষ্টা করুন।'
          });
        }

        const validation = await validateTokenAgainstStore({
          store: createFirestoreTokenStore(adminDb),
          rawToken: String(req.params?.campaignToken || ''),
          expectedType: 'merchant',
          endpoint: 'merchant-context',
          encryptionSecret,
          allowCampaignIdFallback: true
        });
        if (validation.ok === false) {
          return res.status(validation.status).json({
            success: false,
            errorCode: validation.errorCode,
            message: validation.message
          });
        }

        const todayKey = getDhakaDateKey();
        const campaignInfo = buildPublicInfo(
          validation.campaignId,
          validation.canonicalToken,
          validation.campaign,
          todayKey
        );

        let sessionView = null;
        try {
          const { session } = await requireMerchantSession(adminDb, req);
          if (session.campaignId === validation.campaignId) {
            sessionView = {
              sessionId: session.id,
              campaignId: session.campaignId,
              role: session.role,
              actorName: session.actorName,
              deviceInfo: session.deviceInfo,
              expiresAt: session.expiresAt,
              lastScanAt: session.lastScanAt || null
            };
          }
        } catch {
          // Not unlocked yet — normal first visit
        }

        return res.json({
          success: true,
          unlocked: Boolean(sessionView),
          campaign: campaignInfo,
          session: sessionView
        });
      } catch (err) {
        console.error('[merchant/context] error:', err);
        return res.status(503).json({
          success: false,
          errorCode: 'SERVER_ERROR',
          message: 'সার্ভারে সাময়িক সমস্যা হয়েছে, অনুগ্রহ করে আবার চেষ্টা করুন।'
        });
      }
    })
  );

  // ── 4. MERCHANT: Shift Login (PIN once per 12h, rate-limited: 5 wrong = 15m lockout) ──
  app.post(
    '/api/merchant/login',
    safeAsync(async (req, res) => {
      try {
        if (!isSameOriginOrCustomHeader(req)) {
          return res.status(403).json({ success: false, message: 'অনুরোধটি অনুমোদিত নয়।' });
        }

        const campaignToken = String(req.body?.campaignToken || req.body?.campaignId || '').trim();
        const pin = String(req.body?.pin || '').trim();
        const rawDeviceLabel = String(req.body?.deviceLabel || '').trim();

        if (!isValidFourDigitPin(pin)) {
          return res.status(400).json({
            success: false,
            errorCode: 'INVALID_PIN',
            message: 'সঠিক ৪-ডিজিট PIN দিন।'
          });
        }

        const adminDb = getAdminDb();
        if (!adminDb) {
          return res.status(503).json({
            success: false,
            message: 'এই মুহূর্তে লগইন করা যাচ্ছে না, একটু পরে আবার চেষ্টা করুন।'
          });
        }

        const resolved = await resolveCampaignByTokenOrId(adminDb, campaignToken);
        if (!resolved) {
          return res.status(404).json({
            success: false,
            message: 'এই Merchant লিংকটি সঠিক নয় অথবা বাতিল করা হয়েছে।'
          });
        }

        const { campaignId, camp } = resolved;
        const clientIp = getClientIp(req);
        const attemptKey = sha256Hex(`${campaignId}:${clientIp}`).slice(0, 32);
        const attemptRef = adminDb.collection('merchant_pin_attempts').doc(attemptKey);
        const nowMs = Date.now();
        const nowIso = new Date(nowMs).toISOString();

        const [attemptSnap, pinSnap, staffSnap] = await Promise.all([
          attemptRef.get(),
          adminDb.collection('sponsor_pins').doc(campaignId).get(),
          adminDb
            .collection('sponsor_staff')
            .where('campaignId', '==', campaignId)
            .where('active', '==', true)
            .limit(30)
            .get()
        ]);

        const attemptData = attemptSnap.exists ? (attemptSnap.data() as any) : null;
        if (attemptData?.lockedUntil) {
          const lockedUntilMs = new Date(attemptData.lockedUntil).getTime();
          if (lockedUntilMs > nowMs) {
            const minsLeft = Math.max(1, Math.ceil((lockedUntilMs - nowMs) / 60000));
            return res.status(429).json({
              success: false,
              errorCode: 'PIN_LOCKED',
              lockedUntilMs,
              message: `অনেকবার ভুল PIN দেওয়া হয়েছে। ${minsLeft} মিনিট পরে আবার চেষ্টা করুন।`
            });
          }
        }

        // Check Owner PIN first, then active Staff PINs
        let matchedRole: MerchantRole | null = null;
        let matchedActorName = '';
        let matchedStaffId: string | undefined;
        let upgradeOwnerPinHash = false;

        if (pinSnap.exists) {
          const pinData = pinSnap.data() as SponsorPinDoc;
          const check = verifyOwnerPinHash(pin, campaignId, pinData);
          if (check.ok) {
            matchedRole = 'owner';
            matchedActorName = 'Owner';
            upgradeOwnerPinHash = check.needsUpgrade;
          }
        }

        if (!matchedRole) {
          for (const d of staffSnap.docs) {
            const st = d.data() as SponsorStaffDoc;
            if (st.active && verifyPinScrypt(pin, st.pinHash)) {
              matchedRole = 'staff';
              matchedActorName = st.name || 'Staff';
              matchedStaffId = d.id;
              break;
            }
          }
        }

        if (!matchedRole) {
          const prevFails =
            attemptData?.lockedUntil && new Date(attemptData.lockedUntil).getTime() <= nowMs
              ? 0
              : Number(attemptData?.failedCount || 0);
          const nextFails = prevFails + 1;
          const shouldLock = nextFails >= PIN_LOCK_MAX_FAILS;
          const lockedUntil = shouldLock ? new Date(nowMs + PIN_LOCK_DURATION_MS).toISOString() : null;

          await attemptRef.set({
            key: attemptKey,
            campaignId,
            failedCount: nextFails,
            lockedUntil,
            updatedAt: nowIso
          });

          if (shouldLock) {
            return res.status(429).json({
              success: false,
              errorCode: 'PIN_LOCKED',
              lockedUntilMs: nowMs + PIN_LOCK_DURATION_MS,
              message: '৫ বার ভুল PIN দেওয়া হয়েছে। নিরাপত্তার জন্য ১৫ মিনিট লক করা হলো।'
            });
          }

          const remaining = PIN_LOCK_MAX_FAILS - nextFails;
          return res.status(403).json({
            success: false,
            errorCode: 'INVALID_PIN',
            attemptsRemaining: remaining,
            message: `PIN সঠিক নয় (আর ${remaining} বার চেষ্টা বাকি)`
          });
        }

        // Successful login: clear lockout counter, upgrade legacy owner PIN hash if needed, create 12h session
        const rawSessionToken = crypto.randomBytes(32).toString('base64url');
        const tokenHash = sha256Hex(rawSessionToken);
        const sessionId = `ms-${Date.now().toString(36)}-${crypto.randomBytes(4).toString('hex')}`;
        const expiresAt = new Date(nowMs + SESSION_TTL_MS).toISOString();
        const deviceInfo =
          rawDeviceLabel.slice(0, 60) || summarizeDeviceUserAgent(req.headers['user-agent']);

        const sessionDoc: MerchantSessionDoc = {
          id: sessionId,
          tokenHash,
          campaignId,
          role: matchedRole,
          ...(matchedStaffId ? { staffId: matchedStaffId } : {}),
          actorName: matchedActorName,
          deviceInfo,
          createdAt: nowIso,
          expiresAt,
          active: true
        };

        const batch = adminDb.batch();
        batch.set(adminDb.collection('merchant_sessions').doc(tokenHash), sessionDoc);
        if (attemptSnap.exists) {
          batch.delete(attemptRef);
        }
        if (upgradeOwnerPinHash && pinSnap.exists) {
          batch.update(pinSnap.ref, {
            pinHash: hashPinScrypt(pin),
            pinHashAlgo: 'scrypt',
            updatedAt: nowIso
          });
        }
        await batch.commit();

        // PIN is now verified: ensure canonical merchant token via unified token service
        let canonicalToken = resolved.matchedBySecretToken ? resolved.campaignToken : campaignId;
        try {
          const ensured = await ensureTokensForCampaignWithStore({
            store: createFirestoreTokenStore(adminDb),
            campaignId,
            encryptionSecret,
            createdBy: 'merchant_login'
          });
          canonicalToken = ensured.merchantToken;
        } catch {
          // Fallback to already-matched token if store write transiently fails
        }

        setMerchantCookie(req, res, rawSessionToken);

        return res.json({
          success: true,
          redirectPath: `/merchant/${encodeURIComponent(canonicalToken)}`,
          campaign: buildPublicInfo(campaignId, canonicalToken, camp, getDhakaDateKey()),
          session: {
            sessionId: sessionDoc.id,
            campaignId: sessionDoc.campaignId,
            role: sessionDoc.role,
            actorName: sessionDoc.actorName,
            deviceInfo: sessionDoc.deviceInfo,
            expiresAt: sessionDoc.expiresAt,
            lastScanAt: null
          }
        });
      } catch (err) {
        console.error('[merchant/login] error:', err);
        return res.status(500).json({
          success: false,
          message: 'এই মুহূর্তে লগইন করা যাচ্ছে না, একটু পরে আবার চেষ্টা করুন।'
        });
      }
    })
  );

  // ── 5. MERCHANT: Lock / Logout (ends session immediately) ──
  app.post(
    '/api/merchant/logout',
    safeAsync(async (req, res) => {
      try {
        const adminDb = getAdminDb();
        const rawToken = extractMerchantRawToken(req);
        if (adminDb && rawToken) {
          const tokenHash = sha256Hex(rawToken);
          const ref = adminDb.collection('merchant_sessions').doc(tokenHash);
          await ref
            .update({ active: false, revokedAt: new Date().toISOString(), revokedBy: 'lock_button' })
            .catch(() => {});
        }
      } finally {
        clearMerchantCookie(req, res);
      }
      return res.json({ success: true, message: 'ডিভাইস লক করা হয়েছে।' });
    })
  );

  // ── 6. MERCHANT: Home (OWNER & STAFF — zero money/payment info) ──
  app.get(
    '/api/merchant/home',
    safeAsync(async (req, res) => {
      try {
        const adminDb = getAdminDb();
        if (!adminDb) throw new MerchantApiError(503, 'SERVER_ERROR', 'সার্ভার সংযোগ পাওয়া যায়নি।');
        const { session } = await requireMerchantSession(adminDb, req);
        const campaignId = session.campaignId;
        const todayKey = getDhakaDateKey();
        const yesterdayKey = addDaysOffset(todayKey, -1);

        const [campSnap, pinSnap, couponsSnap, redemptionsSnap] = await Promise.all([
          adminDb.collection('sponsorships').doc(campaignId).get(),
          adminDb.collection('sponsor_pins').doc(campaignId).get(),
          adminDb.collection('sponsorship_coupons').where('campaignId', '==', campaignId).limit(1000).get(),
          adminDb.collection('sponsorship_redemptions').where('campaignId', '==', campaignId).limit(100).get()
        ]);

        if (!campSnap.exists) {
          throw new MerchantApiError(404, 'CAMPAIGN_NOT_FOUND', 'ক্যাম্পেইনটি পাওয়া যায়নি।');
        }
        const camp = campSnap.data() as LiveSponsoredCampaign;
        const recordToken = pinSnap.exists
          ? String((pinSnap.data() as SponsorPinDoc)?.recordToken || campaignId)
          : campaignId;

        let todayRedeemed = 0;
        let yesterdayRedeemed = 0;
        let todayClaims = 0;
        let yesterdayClaims = 0;
        let activeCouponsCount = 0;

        for (const d of couponsSnap.docs) {
          const c = d.data() as SponsorCouponDoc;
          const claimDay = isoToDhakaDateKey(c.claimedAt);
          if (claimDay === todayKey) todayClaims++;
          else if (claimDay === yesterdayKey) yesterdayClaims++;

          const eff = computeCouponEffectiveStatus(c, todayKey);
          if (eff === 'active') activeCouponsCount++;
          if (eff === 'used' && c.redeemedAt) {
            const rDay = isoToDhakaDateKey(c.redeemedAt);
            if (rDay === todayKey) todayRedeemed++;
            else if (rDay === yesterdayKey) yesterdayRedeemed++;
          }
        }

        const recentVerifications: MerchantRecentRedemption[] = redemptionsSnap.docs
          .map((d) => {
            const r = d.data() as any;
            return {
              id: d.id,
              couponCode: r.couponCode || '',
              memberFirstName: r.memberFirstName || 'সদস্য',
              offerHeadline: r.offerHeadline || camp.specialOffer || '',
              discountBadge: r.discountBadge || camp.discountBadge || '',
              redeemedAt: r.redeemedAt || '',
              verifiedByName: r.verifiedByName || (r.redeemedVia === 'admin' ? 'Admin' : 'Owner'),
              verifiedByRole: r.verifiedByRole || (r.redeemedVia === 'admin' ? 'admin' : 'owner'),
              deviceInfo: r.deviceInfo || '',
              via: r.redeemedVia || 'merchant_qr'
            };
          })
          .filter((r) => (session.role === 'staff' ? isoToDhakaDateKey(r.redeemedAt) === todayKey : true))
          .sort((a, b) => String(b.redeemedAt).localeCompare(String(a.redeemedAt)))
          .slice(0, 12);

        const data: MerchantHomeData = {
          campaign: buildPublicInfo(campaignId, recordToken, camp, todayKey),
          session: {
            sessionId: session.id,
            campaignId: session.campaignId,
            role: session.role,
            actorName: session.actorName,
            deviceInfo: session.deviceInfo,
            expiresAt: session.expiresAt,
            lastScanAt: session.lastScanAt || null
          },
          todayDateKey: todayKey,
          todayRedeemed: {
            current: todayRedeemed,
            previous: yesterdayRedeemed,
            deltaPercent: computePercentDelta(todayRedeemed, yesterdayRedeemed)
          },
          todayClaims: {
            current: todayClaims,
            previous: yesterdayClaims,
            deltaPercent: computePercentDelta(todayClaims, yesterdayClaims)
          },
          recentVerifications,
          activeCouponsCount
        };

        return res.json({ success: true, data });
      } catch (err: any) {
        if (err instanceof MerchantApiError) {
          return res.status(err.status).json({
            success: false,
            errorCode: err.errorCode,
            message: err.message
          });
        }
        console.error('[merchant/home] error:', err);
        return res.status(500).json({
          success: false,
          message: 'এই মুহূর্তে তথ্য লোড করা যাচ্ছে না।'
        });
      }
    })
  );

  // ── 7. MERCHANT: Scan or Manual Code Preview (DOES NOT consume coupon!) ──
  app.post(
    '/api/merchant/scan-preview',
    safeAsync(async (req, res) => {
      try {
        const adminDb = getAdminDb();
        if (!adminDb) throw new MerchantApiError(503, 'SERVER_ERROR', 'সার্ভার সংযোগ পাওয়া যায়নি।');
        const { session } = await requireMerchantSession(adminDb, req, { requireSameOrigin: true });
        const campaignId = session.campaignId;
        const todayKey = getDhakaDateKey();

        const qrToken = String(req.body?.qrToken || '').trim();
        const manualCode = String(req.body?.manualCode || '')
          .trim()
          .toUpperCase()
          .replace(/\s+/g, '');

        const campSnap = await adminDb.collection('sponsorships').doc(campaignId).get();
        if (!campSnap.exists) {
          throw new MerchantApiError(404, 'CAMPAIGN_NOT_FOUND', 'ক্যাম্পেইনটি পাওয়া যায়নি।');
        }
        const camp = campSnap.data() as LiveSponsoredCampaign;
        if (camp.status !== 'active' || isCampaignExpiredByDate(camp, todayKey)) {
          throw new MerchantApiError(
            410,
            'CAMPAIGN_EXPIRED',
            'ক্যাম্পেইনের মেয়াদ শেষ হয়েছে — স্ক্যানিং বন্ধ আছে। নবায়ন করুন।'
          );
        }

        let couponDocSnap: FirebaseFirestore.DocumentSnapshot | null = null;
        let sourceMode: 'merchant_qr' | 'merchant_manual' = 'merchant_qr';

        if (qrToken) {
          sourceMode = 'merchant_qr';
          const verified = verifySignedToken<{ cid: string; camp: string; exp: number }>(
            qrToken,
            'TQ1',
            secret
          );
          if (!verified.valid || !verified.payload?.cid || !verified.payload?.camp) {
            throw new MerchantApiError(
              400,
              'QR_INVALID',
              'অবৈধ QR কোড। ক্রেতাকে T.U.T. অ্যাপ থেকে আসল QR দেখাতে বলুন।'
            );
          }
          if (Math.floor(Date.now() / 1000) > Number(verified.payload.exp || 0)) {
            throw new MerchantApiError(
              410,
              'QR_EXPIRED',
              'এই QR-এর মেয়াদ শেষ, ক্রেতাকে নতুন QR দেখাতে বলুন'
            );
          }
          if (verified.payload.camp !== campaignId) {
            throw new MerchantApiError(
              403,
              'WRONG_SHOP',
              'এই কুপনটি আপনার দোকানের নয় — অন্য স্পনসরের অফার।'
            );
          }
          const snap = await adminDb.collection('sponsorship_coupons').doc(verified.payload.cid).get();
          couponDocSnap = snap.exists ? snap : null;
        } else if (manualCode) {
          sourceMode = 'merchant_manual';
          if (manualCode.length < 4 || manualCode.length > 32) {
            throw new MerchantApiError(400, 'INVALID_CODE', 'সঠিক কুপন কোড বা শেষ ৬ অক্ষর লিখুন।');
          }
          // Try exact code lookup first
          const exact = await adminDb
            .collection('sponsorship_coupons')
            .where('code', '==', manualCode)
            .limit(1)
            .get();
          if (!exact.empty) {
            couponDocSnap = exact.docs[0];
          } else {
            // Fallback: last 6 alphanumeric characters within this campaign
            const cleanTarget = manualCode.replace(/[^A-Z0-9]/g, '');
            const campCoupons = await adminDb
              .collection('sponsorship_coupons')
              .where('campaignId', '==', campaignId)
              .limit(1000)
              .get();
            const found = campCoupons.docs.find((d) => {
              const c = d.data() as SponsorCouponDoc;
              const fb = extractManualFallbackCode(c.code);
              return fb === cleanTarget || String(c.code || '').toUpperCase() === manualCode;
            });
            couponDocSnap = found || null;
          }
        } else {
          throw new MerchantApiError(400, 'EMPTY_INPUT', 'QR স্ক্যান করুন অথবা কুপন কোড লিখুন।');
        }

        if (!couponDocSnap || !couponDocSnap.exists) {
          throw new MerchantApiError(404, 'COUPON_NOT_FOUND', 'কুপনটি পাওয়া যায়নি');
        }

        const coupon = couponDocSnap.data() as SponsorCouponDoc;
        if (coupon.campaignId !== campaignId) {
          throw new MerchantApiError(
            403,
            'WRONG_SHOP',
            'এই কুপনটি আপনার দোকানের নয় — অন্য স্পনসরের অফার।'
          );
        }

        const effStatus = computeCouponEffectiveStatus(coupon, todayKey);
        if (effStatus === 'used') {
          const when = formatReadableDateTime(coupon.redeemedAt);
          throw new MerchantApiError(
            409,
            'ALREADY_REDEEMED',
            when
              ? `এই কুপনটি আগেই ব্যবহার করা হয়েছে (${when})`
              : 'এই কুপনটি আগেই ব্যবহার করা হয়েছে',
            {
              redeemedAt: coupon.redeemedAt || null,
              couponCode: coupon.code,
              verifiedByName: coupon.redeemedByName || ''
            }
          );
        }

        if (effStatus === 'expired') {
          throw new MerchantApiError(410, 'EXPIRED', 'কুপনটির মেয়াদ শেষ', {
            expiryDate: coupon.expiryDate || null,
            couponCode: coupon.code
          });
        }

        const previewExp = Math.floor(Date.now() / 1000) + PREVIEW_TOKEN_TTL_SEC;
        const previewToken = signToken(
          'TP1',
          {
            cid: couponDocSnap.id,
            camp: campaignId,
            sid: session.id,
            via: sourceMode,
            exp: previewExp
          },
          secret
        );

        return res.json({
          success: true,
          preview: {
            previewToken,
            couponId: couponDocSnap.id,
            code: coupon.code,
            fallbackCode: extractManualFallbackCode(coupon.code),
            offerHeadline: coupon.offerHeadline || camp.specialOffer || '',
            discountBadge: coupon.discountBadge || camp.discountBadge || 'OFFER',
            memberFirstName: extractMemberFirstName(coupon.memberName),
            expiryDate: coupon.expiryDate || String(camp.endDate || '').slice(0, 10),
            businessName: coupon.businessName || camp.companyName || ''
          }
        });
      } catch (err: any) {
        if (err instanceof MerchantApiError) {
          return res.status(err.status).json({
            success: false,
            errorCode: err.errorCode,
            message: err.message,
            ...(err.extra || {})
          });
        }
        console.error('[merchant/scan-preview] error:', err);
        return res.status(500).json({
          success: false,
          errorCode: 'NETWORK_ERROR',
          message: 'এই মুহূর্তে যাচাই করা যাচ্ছে না, আবার চেষ্টা করুন।'
        });
      }
    })
  );

  // ── 8. MERCHANT: Confirm Redemption (STRICT Phase 1 ALL reads -> Phase 2 validate -> Phase 3 ALL writes) ──
  app.post(
    '/api/merchant/confirm-redeem',
    safeAsync(async (req, res) => {
      try {
        const adminDb = getAdminDb();
        if (!adminDb) throw new MerchantApiError(503, 'SERVER_ERROR', 'সার্ভার সংযোগ পাওয়া যায়নি।');
        const { sessionRef, session } = await requireMerchantSession(adminDb, req, {
          requireSameOrigin: true
        });

        const previewToken = String(req.body?.previewToken || '').trim();
        const verified = verifySignedToken<{
          cid: string;
          camp: string;
          sid: string;
          via: 'merchant_qr' | 'merchant_manual';
          exp: number;
        }>(previewToken, 'TP1', secret);

        if (!verified.valid || !verified.payload?.cid || !verified.payload?.camp) {
          throw new MerchantApiError(
            400,
            'QR_INVALID',
            'প্রিভিউ মেয়াদ শেষ হয়েছে — আবার স্ক্যান করুন।'
          );
        }
        if (Math.floor(Date.now() / 1000) > Number(verified.payload.exp || 0)) {
          throw new MerchantApiError(
            410,
            'QR_EXPIRED',
            'প্রিভিউ সময় শেষ হয়েছে — ক্রেতাকে নতুন QR দেখাতে বলুন।'
          );
        }
        if (verified.payload.camp !== session.campaignId || verified.payload.sid !== session.id) {
          throw new MerchantApiError(403, 'WRONG_SESSION', 'অননুমোদিত অনুরোধ। আবার স্ক্যান করুন।');
        }

        const couponRef = adminDb.collection('sponsorship_coupons').doc(verified.payload.cid);
        const campRef = adminDb.collection('sponsorships').doc(session.campaignId);
        const redemptionLogRef = adminDb.collection('sponsorship_redemptions').doc();
        const nowIso = new Date().toISOString();
        const todayKey = getDhakaDateKey();
        const via = verified.payload.via === 'merchant_manual' ? 'merchant_manual' : 'merchant_qr';

        const memberRef =
          session.authType === 'firebase' && session.uid
            ? adminDb.collection('merchantMembers').doc(buildMerchantMemberDocId(session.campaignId, session.uid))
            : null;

        const result = await adminDb.runTransaction(async (tx) => {
          // ── PHASE 1: ALL READS FIRST (ZERO WRITES BEFORE THIS COMPLETES) ──
          const [couponSnap, campSnap, freshSessionSnap, freshMemberSnap] = await Promise.all([
            tx.get(couponRef),
            tx.get(campRef),
            sessionRef ? tx.get(sessionRef) : Promise.resolve(null),
            memberRef ? tx.get(memberRef) : Promise.resolve(null)
          ]);

          // ── PHASE 2: VALIDATE EVERYTHING IN MEMORY ──
          let freshSession: MerchantSessionDoc = session;
          if (sessionRef) {
            if (!freshSessionSnap || !freshSessionSnap.exists) {
              throw new MerchantApiError(401, 'SESSION_REVOKED', 'সেশনটি বাতিল করা হয়েছে। আবার PIN দিন।');
            }
            freshSession = freshSessionSnap.data() as MerchantSessionDoc;
            if (!freshSession.active || new Date(freshSession.expiresAt).getTime() <= Date.now()) {
              throw new MerchantApiError(401, 'SESSION_EXPIRED', 'সেশনটি শেষ হয়ে গেছে। আবার PIN দিন।');
            }
          } else if (memberRef) {
            if (!freshMemberSnap || !freshMemberSnap.exists) {
              throw new MerchantApiError(403, 'ACCESS_REVOKED', 'এই ব্যবসায় আপনার অ্যাক্সেস বাতিল করা হয়েছে।');
            }
            const m = freshMemberSnap.data() as MerchantMemberDoc;
            if (m.status !== 'active') {
              throw new MerchantApiError(403, 'ACCESS_REVOKED', 'এই ব্যবসায় আপনার অ্যাক্সেস বাতিল করা হয়েছে।');
            }
          }

          if (!couponSnap.exists) {
            throw new MerchantApiError(404, 'COUPON_NOT_FOUND', 'কুপনটি পাওয়া যায়নি');
          }
          const coupon = couponSnap.data() as SponsorCouponDoc;
          if (coupon.campaignId !== freshSession.campaignId) {
            throw new MerchantApiError(403, 'WRONG_SHOP', 'এই কুপনটি আপনার দোকানের নয়।');
          }

          // Safe retry idempotency: if network retry hits immediately after same session redeemed it
          if (coupon.status === 'used' && coupon.redeemedAt) {
            const elapsedMs = Date.now() - new Date(coupon.redeemedAt).getTime();
            if (
              coupon.redeemedByName === freshSession.actorName &&
              coupon.redeemedByRole === freshSession.role &&
              elapsedMs >= 0 &&
              elapsedMs < 120000
            ) {
              return {
                alreadyConfirmedByYou: true,
                code: coupon.code,
                fallbackCode: extractManualFallbackCode(coupon.code),
                businessName: coupon.businessName || '',
                offerHeadline: coupon.offerHeadline || '',
                discountBadge: coupon.discountBadge || '',
                memberFirstName: extractMemberFirstName(coupon.memberName),
                redeemedAt: coupon.redeemedAt,
                verifiedByName: freshSession.actorName,
                verifiedByRole: freshSession.role,
                deviceInfo: freshSession.deviceInfo
              };
            }
          }

          const eff = computeCouponEffectiveStatus(coupon, todayKey);
          if (eff === 'used') {
            const when = formatReadableDateTime(coupon.redeemedAt);
            throw new MerchantApiError(
              409,
              'ALREADY_REDEEMED',
              when
                ? `এই কুপনটি আগেই ব্যবহার করা হয়েছে (${when})`
                : 'এই কুপনটি আগেই ব্যবহার করা হয়েছে',
              { redeemedAt: coupon.redeemedAt || null }
            );
          }
          if (eff === 'expired') {
            throw new MerchantApiError(410, 'EXPIRED', 'কুপনটির মেয়াদ শেষ', {
              expiryDate: coupon.expiryDate || null
            });
          }

          if (!campSnap.exists) {
            throw new MerchantApiError(404, 'CAMPAIGN_NOT_FOUND', 'ক্যাম্পেইনটি পাওয়া যায়নি।');
          }
          const campData = campSnap.data() as LiveSponsoredCampaign;
          if (campData.status !== 'active' || isCampaignExpiredByDate(campData, todayKey)) {
            throw new MerchantApiError(
              410,
              'CAMPAIGN_EXPIRED',
              'ক্যাম্পেইনের মেয়াদ শেষ হয়েছে — স্ক্যানিং বন্ধ আছে।'
            );
          }

          // ── PHASE 3: ALL WRITES LAST ──
          const prevRedeemed = Number(campData.redeemedCount || 0);
          const memberFirstName = extractMemberFirstName(coupon.memberName);

          tx.update(couponRef, {
            status: 'used',
            redeemedAt: nowIso,
            redeemedBy: `${freshSession.role}:${freshSession.actorName}`,
            redeemedByRole: freshSession.role,
            redeemedByName: freshSession.actorName,
            redeemedDevice: freshSession.deviceInfo
          });

          tx.update(campRef, {
            redeemedCount: prevRedeemed + 1
          });

          if (sessionRef) {
            tx.update(sessionRef, {
              lastScanAt: nowIso
            });
          }

          tx.set(redemptionLogRef, {
            id: redemptionLogRef.id,
            couponId: couponSnap.id,
            couponCode: coupon.code,
            campaignId: freshSession.campaignId,
            businessName: coupon.businessName || campData.companyName || '',
            offerHeadline: coupon.offerHeadline || campData.specialOffer || '',
            discountBadge: coupon.discountBadge || campData.discountBadge || '',
            memberFirstName,
            redeemedAt: nowIso,
            redeemedVia: via,
            verifiedByRole: freshSession.role,
            verifiedByName: freshSession.actorName,
            ...(freshSession.staffId ? { verifiedByStaffId: freshSession.staffId } : {}),
            deviceInfo: freshSession.deviceInfo,
            status: 'redeemed'
          });

          return {
            alreadyConfirmedByYou: false,
            code: coupon.code,
            fallbackCode: extractManualFallbackCode(coupon.code),
            businessName: coupon.businessName || campData.companyName || '',
            offerHeadline: coupon.offerHeadline || campData.specialOffer || '',
            discountBadge: coupon.discountBadge || campData.discountBadge || '',
            memberFirstName,
            redeemedAt: nowIso,
            verifiedByName: freshSession.actorName,
            verifiedByRole: freshSession.role,
            deviceInfo: freshSession.deviceInfo
          };
        });

        return res.json({
          success: true,
          message: 'কুপন সফলভাবে রিডিম হয়েছে!',
          receipt: result
        });
      } catch (err: any) {
        if (err instanceof MerchantApiError) {
          return res.status(err.status).json({
            success: false,
            errorCode: err.errorCode,
            message: err.message,
            ...(err.extra || {})
          });
        }
        console.error('[merchant/confirm-redeem] error:', err);
        return res.status(500).json({
          success: false,
          errorCode: 'NETWORK_ERROR',
          message: 'নেটওয়ার্ক সমস্যা হয়েছে। আবার চেষ্টা করলে নিরাপদে স্ট্যাটাস যাচাই হবে।'
        });
      }
    })
  );

  // ── 9. OWNER ONLY: Full Business Dashboard & Report Data ──
  app.get(
    '/api/merchant/dashboard',
    safeAsync(async (req, res) => {
      try {
        const adminDb = getAdminDb();
        if (!adminDb) throw new MerchantApiError(503, 'SERVER_ERROR', 'সার্ভার সংযোগ পাওয়া যায়নি।');
        const { session } = await requireMerchantSession(adminDb, req, { ownerOnly: true });
        const campaignId = session.campaignId;
        const todayKey = getDhakaDateKey();
        const rangeFrom = String(req.query?.from || '').trim().slice(0, 10);
        const rangeTo = String(req.query?.to || '').trim().slice(0, 10);

        const [campSnap, pinSnap, ledgerSnap, couponsSnap, impSnap, redemptionsSnap, staffSnap, sessionsSnap] =
          await Promise.all([
            adminDb.collection('sponsorships').doc(campaignId).get(),
            adminDb.collection('sponsor_pins').doc(campaignId).get(),
            adminDb.collection('sponsorship_ledger').where('campaignId', '==', campaignId).limit(5).get(),
            adminDb.collection('sponsorship_coupons').where('campaignId', '==', campaignId).limit(1000).get(),
            adminDb.collection('sponsorship_impressions').where('campaignId', '==', campaignId).limit(2000).get(),
            adminDb.collection('sponsorship_redemptions').where('campaignId', '==', campaignId).limit(500).get(),
            adminDb.collection('sponsor_staff').where('campaignId', '==', campaignId).limit(50).get(),
            adminDb
              .collection('merchant_sessions')
              .where('campaignId', '==', campaignId)
              .where('active', '==', true)
              .limit(50)
              .get()
          ]);

        if (!campSnap.exists) {
          throw new MerchantApiError(404, 'CAMPAIGN_NOT_FOUND', 'ক্যাম্পেইনটি পাওয়া যায়নি।');
        }
        const camp = campSnap.data() as LiveSponsoredCampaign;
        const ledger = ledgerSnap.empty ? null : (ledgerSnap.docs[0].data() as SponsorLedgerEntryDoc);
        const recordToken = pinSnap.exists
          ? String((pinSnap.data() as SponsorPinDoc)?.recordToken || '')
          : '';
        const canonicalToken = recordToken || campaignId;
        const packageId: SponsorPackageId = camp.packageId || ledger?.packageId || 'listing';

        // Build per-day buckets from REAL records
        const viewsByDay = new Map<string, number>();
        for (const d of impSnap.docs) {
          const imp = d.data() as { dateKey?: string };
          const dk = String(imp.dateKey || '').slice(0, 10);
          if (dk) viewsByDay.set(dk, (viewsByDay.get(dk) || 0) + 1);
        }

        const claimsByDay = new Map<string, number>();
        const redeemedByDay = new Map<string, number>();
        const inDateRange = (dk: string) => {
          if (rangeFrom && /^\d{4}-\d{2}-\d{2}$/.test(rangeFrom) && dk < rangeFrom) return false;
          if (rangeTo && /^\d{4}-\d{2}-\d{2}$/.test(rangeTo) && dk > rangeTo) return false;
          return true;
        };

        let rangedClaims = 0;
        let rangedRedeemed = 0;
        const couponRows = couponsSnap.docs
          .map((d) => {
            const c = d.data() as SponsorCouponDoc;
            const cDay = isoToDhakaDateKey(c.claimedAt);
            if (cDay) claimsByDay.set(cDay, (claimsByDay.get(cDay) || 0) + 1);
            const eff = computeCouponEffectiveStatus(c, todayKey);
            if (eff === 'used' && c.redeemedAt) {
              const rDay = isoToDhakaDateKey(c.redeemedAt);
              if (rDay) redeemedByDay.set(rDay, (redeemedByDay.get(rDay) || 0) + 1);
              if (inDateRange(rDay)) rangedRedeemed++;
            }
            if (inDateRange(cDay)) rangedClaims++;
            return {
              id: d.id,
              code: c.code,
              fallbackCode: extractManualFallbackCode(c.code),
              memberFirstName: extractMemberFirstName(c.memberName),
              status: eff,
              claimedAt: c.claimedAt || '',
              redeemedAt: c.redeemedAt || null,
              expiryDate: c.expiryDate || String(camp.endDate || '').slice(0, 10),
              verifiedByName: c.redeemedByName || '',
              verifiedByRole: c.redeemedByRole || ''
            };
          })
          .sort((a, b) => String(b.claimedAt).localeCompare(String(a.claimedAt)));

        // Per-staff redemption count from real redemptions
        const staffCounts = new Map<string, number>();
        const recentRedemptions: MerchantRecentRedemption[] = redemptionsSnap.docs
          .map((d) => {
            const r = d.data() as any;
            if (r.verifiedByStaffId) {
              staffCounts.set(r.verifiedByStaffId, (staffCounts.get(r.verifiedByStaffId) || 0) + 1);
            }
            return {
              id: d.id,
              couponCode: r.couponCode || '',
              memberFirstName: r.memberFirstName || 'সদস্য',
              offerHeadline: r.offerHeadline || camp.specialOffer || '',
              discountBadge: r.discountBadge || camp.discountBadge || '',
              redeemedAt: r.redeemedAt || '',
              verifiedByName: r.verifiedByName || (r.redeemedVia === 'admin' ? 'Admin' : 'Owner'),
              verifiedByRole: r.verifiedByRole || (r.redeemedVia === 'admin' ? 'admin' : 'owner'),
              deviceInfo: r.deviceInfo || '',
              via: r.redeemedVia || 'merchant_qr'
            };
          })
          .sort((a, b) => String(b.redeemedAt).localeCompare(String(a.redeemedAt)))
          .slice(0, 40);

        // 7-day real series & previous 7-day comparison
        const last7 = buildLast7DaysKeys(todayKey);
        let views7 = 0;
        let viewsPrev7 = 0;
        let claims7 = 0;
        let claimsPrev7 = 0;
        let redeemed7 = 0;
        let redeemedPrev7 = 0;

        for (let i = 7; i <= 13; i++) {
          const dk = addDaysOffset(todayKey, -i);
          viewsPrev7 += viewsByDay.get(dk) || 0;
          claimsPrev7 += claimsByDay.get(dk) || 0;
          redeemedPrev7 += redeemedByDay.get(dk) || 0;
        }

        const chart7Days = last7.map((day) => {
          const v = viewsByDay.get(day.dateKey) || 0;
          const cl = claimsByDay.get(day.dateKey) || 0;
          const rd = redeemedByDay.get(day.dateKey) || 0;
          views7 += v;
          claims7 += cl;
          redeemed7 += rd;
          return {
            dateKey: day.dateKey,
            labelBn: day.labelBn,
            views: v,
            claims: cl,
            redeemed: rd
          };
        });

        // Total lifetime honest counts (use date-ranged totals when report dates supplied)
        let rangedViews = 0;
        if (rangeFrom || rangeTo) {
          for (const [dk, cnt] of viewsByDay.entries()) {
            if (inDateRange(dk)) rangedViews += cnt;
          }
        }
        const totalViews =
          rangeFrom || rangeTo
            ? rangedViews
            : Math.max(Number(camp.impressions) || 0, Array.from(viewsByDay.values()).reduce((a, b) => a + b, 0));
        const totalClaims =
          rangeFrom || rangeTo
            ? rangedClaims
            : Math.max(Number(camp.claimsCount) || 0, couponRows.length);
        const totalRedeemed =
          rangeFrom || rangeTo
            ? rangedRedeemed
            : Math.max(
                Number(camp.redeemedCount) || 0,
                couponRows.filter((c) => c.status === 'used').length
              );

        const activeSessions = sessionsSnap.docs
          .map((d) => d.data() as MerchantSessionDoc)
          .filter((s) => s.active && new Date(s.expiresAt).getTime() > Date.now())
          .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))
          .map((s) => ({
            id: s.id,
            role: s.role,
            actorName: s.actorName,
            deviceInfo: s.deviceInfo,
            createdAt: s.createdAt,
            expiresAt: s.expiresAt,
            lastScanAt: s.lastScanAt || null,
            isCurrent: s.id === session.id
          }));

        const staffList = staffSnap.docs
          .map((d) => {
            const st = d.data() as SponsorStaffDoc;
            return {
              id: d.id,
              name: st.name,
              active: Boolean(st.active),
              createdAt: st.createdAt,
              redeemedCount: staffCounts.get(d.id) || 0
            };
          })
          .filter((s) => s.active)
          .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));

        const publicInfo = buildPublicInfo(campaignId, canonicalToken, camp, todayKey);
        const data: MerchantDashboardData = {
          campaign: {
            ...publicInfo,
            packageId,
            packageName: ledger?.packageName || packageIdToLabel(packageId, 'en'),
            offerTerms: camp.offerTerms || '',
            imageUrl: camp.imageUrl || '',
            paidAmount: Number(ledger?.paidAmount ?? camp.paidAmount ?? camp.dealValue ?? 0),
            dueAmount: Number(ledger?.dueAmount ?? camp.dueAmount ?? 0),
            expectedAmount: Number(ledger?.expectedAmount ?? camp.dealValue ?? 0),
            receiptNo: ledger?.receiptNo || camp.receiptNo || '',
            recordToken: recordToken || undefined,
            verifyPath: `/verify-coupon?campaign=${encodeURIComponent(campaignId)}`,
            merchantPath: `/merchant/${encodeURIComponent(canonicalToken)}`
          },
          daysProgress: computeCampaignDaysProgress(publicInfo.startDate, publicInfo.endDate, todayKey),
          kpis: {
            views: {
              current: totalViews,
              previous: viewsPrev7,
              deltaPercent: computePercentDelta(views7, viewsPrev7)
            },
            claims: {
              current: totalClaims,
              previous: claimsPrev7,
              deltaPercent: computePercentDelta(claims7, claimsPrev7)
            },
            redeemed: {
              current: totalRedeemed,
              previous: redeemedPrev7,
              deltaPercent: computePercentDelta(redeemed7, redeemedPrev7)
            }
          },
          funnel: computeConversionFunnel(totalViews, totalClaims, totalRedeemed),
          chart7Days,
          dailyAverageViews: Math.round((views7 / 7) * 10) / 10,
          recentRedemptions,
          staffList,
          activeSessions,
          coupons: couponRows
        };

        return res.json({ success: true, data });
      } catch (err: any) {
        if (err instanceof MerchantApiError) {
          return res.status(err.status).json({
            success: false,
            errorCode: err.errorCode,
            message: err.message
          });
        }
        console.error('[merchant/dashboard] error:', err);
        return res.status(500).json({
          success: false,
          message: 'ড্যাশবোর্ড লোড করা যাচ্ছে না।'
        });
      }
    })
  );

  // ── 10. OWNER ONLY: Add Staff (name + own hashed 4-digit PIN) ──
  app.post(
    '/api/merchant/staff',
    safeAsync(async (req, res) => {
      try {
        const adminDb = getAdminDb();
        if (!adminDb) throw new MerchantApiError(503, 'SERVER_ERROR', 'সার্ভার সংযোগ পাওয়া যায়নি।');
        const { session } = await requireMerchantSession(adminDb, req, {
          ownerOnly: true,
          requireSameOrigin: true
        });

        const name = String(req.body?.name || '').trim().slice(0, 40);
        const pin = String(req.body?.pin || '').trim();
        if (!name || name.length < 2) {
          throw new MerchantApiError(400, 'INVALID_NAME', 'স্টাফের নাম লিখুন (কমপক্ষে ২ অক্ষর)।');
        }
        if (!isValidFourDigitPin(pin)) {
          throw new MerchantApiError(400, 'INVALID_PIN', 'স্টাফের জন্য ৪-ডিজিট PIN দিন।');
        }

        const [pinSnap, staffSnap] = await Promise.all([
          adminDb.collection('sponsor_pins').doc(session.campaignId).get(),
          adminDb
            .collection('sponsor_staff')
            .where('campaignId', '==', session.campaignId)
            .where('active', '==', true)
            .limit(30)
            .get()
        ]);

        if (pinSnap.exists) {
          const check = verifyOwnerPinHash(pin, session.campaignId, pinSnap.data() as SponsorPinDoc);
          if (check.ok) {
            throw new MerchantApiError(
              409,
              'PIN_COLLISION',
              'স্টাফের PIN মালিকের (Owner) PIN-এর মতো হতে পারবে না।'
            );
          }
        }
        for (const d of staffSnap.docs) {
          const st = d.data() as SponsorStaffDoc;
          if (st.active && verifyPinScrypt(pin, st.pinHash)) {
            throw new MerchantApiError(
              409,
              'PIN_COLLISION',
              'এই PIN ইতিমধ্যে অন্য একজন স্টাফ ব্যবহার করছেন।'
            );
          }
        }

        const staffId = `st-${Date.now().toString(36)}-${crypto.randomBytes(3).toString('hex')}`;
        const nowIso = new Date().toISOString();
        const staffDoc: SponsorStaffDoc = {
          id: staffId,
          campaignId: session.campaignId,
          name,
          pinHash: hashPinScrypt(pin),
          active: true,
          createdAt: nowIso,
          createdBy: 'owner'
        };
        await adminDb.collection('sponsor_staff').doc(staffId).set(staffDoc);

        return res.json({
          success: true,
          message: `"${name}" স্টাফ হিসেবে যোগ হয়েছে।`,
          staff: {
            id: staffDoc.id,
            name: staffDoc.name,
            active: true,
            createdAt: staffDoc.createdAt,
            redeemedCount: 0
          }
        });
      } catch (err: any) {
        if (err instanceof MerchantApiError) {
          return res.status(err.status).json({
            success: false,
            errorCode: err.errorCode,
            message: err.message
          });
        }
        console.error('[merchant/staff add] error:', err);
        return res.status(500).json({ success: false, message: 'স্টাফ যোগ করা যায়নি।' });
      }
    })
  );

  // ── 11. OWNER ONLY: Remove Staff (immediately revokes their sessions) ──
  app.delete(
    '/api/merchant/staff/:staffId',
    safeAsync(async (req, res) => {
      try {
        const adminDb = getAdminDb();
        if (!adminDb) throw new MerchantApiError(503, 'SERVER_ERROR', 'সার্ভার সংযোগ পাওয়া যায়নি।');
        const { session } = await requireMerchantSession(adminDb, req, {
          ownerOnly: true,
          requireSameOrigin: true
        });

        const staffId = String(req.params?.staffId || '').trim();
        const staffRef = adminDb.collection('sponsor_staff').doc(staffId);
        const snap = await staffRef.get();
        if (!snap.exists) {
          throw new MerchantApiError(404, 'NOT_FOUND', 'স্টাফ পাওয়া যায়নি।');
        }
        const st = snap.data() as SponsorStaffDoc;
        if (st.campaignId !== session.campaignId) {
          throw new MerchantApiError(403, 'FORBIDDEN', 'অননুমোদিত অনুরোধ।');
        }

        const nowIso = new Date().toISOString();
        await staffRef.update({ active: false, removedAt: nowIso });

        // Revoke active sessions for that removed staff member
        const sessSnap = await adminDb
          .collection('merchant_sessions')
          .where('campaignId', '==', session.campaignId)
          .where('staffId', '==', staffId)
          .where('active', '==', true)
          .limit(30)
          .get();
        if (!sessSnap.empty) {
          const batch = adminDb.batch();
          for (const d of sessSnap.docs) {
            batch.update(d.ref, { active: false, revokedAt: nowIso, revokedBy: 'staff_removed' });
          }
          await batch.commit();
        }

        return res.json({ success: true, message: 'স্টাফ সরানো হয়েছে এবং তার সেশন বাতিল হয়েছে।' });
      } catch (err: any) {
        if (err instanceof MerchantApiError) {
          return res.status(err.status).json({
            success: false,
            errorCode: err.errorCode,
            message: err.message
          });
        }
        console.error('[merchant/staff delete] error:', err);
        return res.status(500).json({ success: false, message: 'স্টাফ সরানো যায়নি।' });
      }
    })
  );

  // ── 12. OWNER ONLY: Revoke All Device Sessions (lost phone protection) ──
  app.post(
    '/api/merchant/revoke-sessions',
    safeAsync(async (req, res) => {
      try {
        const adminDb = getAdminDb();
        if (!adminDb) throw new MerchantApiError(503, 'SERVER_ERROR', 'সার্ভার সংযোগ পাওয়া যায়নি।');
        const { sessionRef, session } = await requireMerchantSession(adminDb, req, {
          ownerOnly: true,
          requireSameOrigin: true
        });
        const keepCurrent = Boolean(req.body?.keepCurrent);
        const count = await revokeCampaignSessions(
          adminDb,
          session.campaignId,
          'owner_revoke',
          keepCurrent && sessionRef ? sessionRef.id : undefined
        );
        if (!keepCurrent) {
          clearMerchantCookie(req, res);
        }
        await adminDb.collection('audit_logs').add({
          action: 'MERCHANT_SESSIONS_REVOKED',
          details: `Owner revoked ${count} active merchant device session(s) for campaign ${session.campaignId}`,
          severity: 'warning',
          actor: 'merchant_owner',
          createdAt: new Date().toISOString()
        }).catch(() => {});

        return res.json({
          success: true,
          revokedCount: count,
          message: keepCurrent
            ? `অন্যান্য ${count}টি ডিভাইসের সেশন বাতিল হয়েছে।`
            : `সব ${count}টি ডিভাইসের সেশন বাতিল হয়েছে।`
        });
      } catch (err: any) {
        if (err instanceof MerchantApiError) {
          return res.status(err.status).json({
            success: false,
            errorCode: err.errorCode,
            message: err.message
          });
        }
        console.error('[merchant/revoke-sessions] error:', err);
        return res.status(500).json({ success: false, message: 'সেশন বাতিল করা যায়নি।' });
      }
    })
  );

  // ── 13. ADMIN: Merchant Session Status Summary per Campaign ──
  app.get(
    '/api/sponsorship/admin/merchant-summary',
    safeAsync(async (req, res) => {
      try {
        const adminDb = getAdminDb();
        if (!adminDb) throw new MerchantApiError(503, 'SERVER_ERROR', 'Admin Firestore unavailable.');
        await verifyAdminRequest(req);

        const [sessionsSnap, staffSnap] = await Promise.all([
          adminDb.collection('merchant_sessions').limit(500).get(),
          adminDb.collection('sponsor_staff').where('active', '==', true).limit(300).get()
        ]);

        const nowMs = Date.now();
        const summaryMap: Record<string, AdminMerchantCampaignSummary> = {};
        const ensure = (cid: string) => {
          if (!summaryMap[cid]) {
            summaryMap[cid] = { campaignId: cid, activeSessionCount: 0, lastScanAt: null, staffCount: 0 };
          }
          return summaryMap[cid];
        };

        for (const d of sessionsSnap.docs) {
          const s = d.data() as MerchantSessionDoc;
          if (!s.campaignId) continue;
          const row = ensure(s.campaignId);
          if (s.active && new Date(s.expiresAt).getTime() > nowMs) {
            row.activeSessionCount++;
          }
          if (s.lastScanAt && (!row.lastScanAt || s.lastScanAt > row.lastScanAt)) {
            row.lastScanAt = s.lastScanAt;
          }
        }

        for (const d of staffSnap.docs) {
          const st = d.data() as SponsorStaffDoc;
          if (!st.campaignId || !st.active) continue;
          ensure(st.campaignId).staffCount++;
        }

        return res.json({ success: true, summaries: summaryMap });
      } catch (err: any) {
        if (err instanceof MerchantApiError) {
          return res.status(err.status).json({ success: false, message: err.message });
        }
        console.error('[admin/merchant-summary] error:', err);
        return res.status(500).json({ success: false, message: 'Could not load merchant summaries.' });
      }
    })
  );

  // ── 14. ADMIN: Reset Owner PIN (hashes with scrypt + revokes all sessions + audit log) ──
  app.post(
    '/api/sponsorship/admin/reset-owner-pin',
    safeAsync(async (req, res) => {
      try {
        const adminDb = getAdminDb();
        if (!adminDb) throw new MerchantApiError(503, 'SERVER_ERROR', 'Admin Firestore unavailable.');
        const admin = await verifyAdminRequest(req);
        const campaignId = String(req.body?.campaignId || '').trim();
        const businessName = String(req.body?.businessName || '').trim();
        if (!campaignId) throw new MerchantApiError(400, 'INVALID', 'campaignId is required.');

        const newPin = generateSponsorPin();
        const pinHash = hashPinScrypt(newPin);
        const nowIso = new Date().toISOString();
        const pinRef = adminDb.collection('sponsor_pins').doc(campaignId);
        const existingSnap = await pinRef.get();
        const existing = existingSnap.exists ? (existingSnap.data() as SponsorPinDoc) : null;

        await pinRef.set(
          {
            campaignId,
            businessName: businessName || existing?.businessName || '',
            pinHash,
            pinHashAlgo: 'scrypt',
            pin: newPin, // retained ONLY in admin-only sponsor_pins so admin can share with owner
            ...(existing?.recordToken ? { recordToken: existing.recordToken } : {}),
            createdAt: existing?.createdAt || nowIso,
            updatedAt: nowIso
          },
          { merge: true }
        );

        const revokedSessions = await revokeCampaignSessions(
          adminDb,
          campaignId,
          `admin_pin_reset:${admin.email}`
        );

        await adminDb.collection('audit_logs').add({
          action: 'SPONSOR_OWNER_PIN_RESET',
          details: `Admin (${admin.email}) reset Owner PIN for ${businessName || campaignId} and revoked ${revokedSessions} active merchant session(s).`,
          severity: 'warning',
          actor: admin.email,
          createdAt: nowIso
        }).catch(() => {});

        return res.json({
          success: true,
          pin: newPin,
          revokedSessions
        });
      } catch (err: any) {
        if (err instanceof MerchantApiError) {
          return res.status(err.status).json({ success: false, message: err.message });
        }
        console.error('[admin/reset-owner-pin] error:', err);
        return res.status(500).json({ success: false, message: 'Could not reset Owner PIN.' });
      }
    })
  );

  // ── 15. ADMIN: Revoke All Merchant Sessions ──
  app.post(
    '/api/sponsorship/admin/revoke-sessions',
    safeAsync(async (req, res) => {
      try {
        const adminDb = getAdminDb();
        if (!adminDb) throw new MerchantApiError(503, 'SERVER_ERROR', 'Admin Firestore unavailable.');
        const admin = await verifyAdminRequest(req);
        const campaignId = String(req.body?.campaignId || '').trim();
        const businessName = String(req.body?.businessName || '').trim();
        if (!campaignId) throw new MerchantApiError(400, 'INVALID', 'campaignId is required.');

        const revokedSessions = await revokeCampaignSessions(
          adminDb,
          campaignId,
          `admin_revoke:${admin.email}`
        );

        await adminDb.collection('audit_logs').add({
          action: 'SPONSOR_MERCHANT_SESSIONS_REVOKED',
          details: `Admin (${admin.email}) revoked ${revokedSessions} active merchant session(s) for ${businessName || campaignId}.`,
          severity: 'warning',
          actor: admin.email,
          createdAt: new Date().toISOString()
        }).catch(() => {});

        return res.json({
          success: true,
          revokedSessions
        });
      } catch (err: any) {
        if (err instanceof MerchantApiError) {
          return res.status(err.status).json({ success: false, message: err.message });
        }
        console.error('[admin/revoke-sessions] error:', err);
        return res.status(500).json({ success: false, message: 'Could not revoke sessions.' });
      }
    })
  );

  // Mount Ad Creatives Approval + Merchant Account Linking + Staff Invite + Popup State routes
  mountMerchantExtensionsRoutes({
    app,
    safeAsync,
    getAdminDb,
    verifyFirebaseIdToken,
    verifyAdminRequest,
    requireMerchantSession,
    resolveCampaignByTokenOrId,
    verifyOwnerPinHash,
    isSameOriginOrCustomHeader,
    encryptionSecret
  });

  // Mount Admin-only Token Audit / Repair / Ensure / Reissue / Link Test routes
  mountSponsorTokenAdminRoutes({
    app,
    safeAsync,
    getAdminDb,
    verifyAdminRequest,
    encryptionSecret
  });
}
