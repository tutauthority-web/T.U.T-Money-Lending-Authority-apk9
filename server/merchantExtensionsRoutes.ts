import type express from 'express';
import crypto from 'crypto';
import type { Firestore } from 'firebase-admin/firestore';
import {
  getDhakaDateKey,
  isCampaignExpiredByDate,
  isValidFourDigitPin
} from '../src/utils/sponsorshipEngine';
import {
  buildPopupSeenDocId,
  extractCreativesPayloadForSave,
  isValidSafeImageUrl,
  resolveCampaignCreatives
} from '../src/utils/creativeEngine';
import {
  createFirestoreTokenStore,
  ensureTokensForCampaignWithStore
} from './sponsorTokenService';
import { isoToDhakaDateKey } from '../src/utils/merchantAnalytics';
import type {
  CampaignCreativesBundle,
  CreativeChangeRequestDoc,
  LiveSponsoredCampaign,
  MerchantInviteDoc,
  MerchantMemberDoc,
  MerchantRole,
  MerchantSessionDoc,
  MyBusinessSummary,
  PopupSeenStateDoc,
  SponsorCouponDoc,
  SponsorPinDoc
} from '../src/types/sponsorship';

export interface MerchantExtensionsDeps {
  app: express.Express;
  safeAsync: (fn: express.RequestHandler) => express.RequestHandler;
  getAdminDb: () => Firestore | null;
  verifyFirebaseIdToken?: (
    idToken: string
  ) => Promise<{ localId: string; email?: string; displayName?: string; emailVerified?: boolean } | null>;
  verifyAdminRequest: (req: express.Request) => Promise<{ uid: string; email: string; name: string }>;
  requireMerchantSession: (
    adminDb: Firestore,
    req: express.Request,
    opts?: { ownerOnly?: boolean; requireSameOrigin?: boolean }
  ) => Promise<{
    sessionRef: FirebaseFirestore.DocumentReference | null;
    session: MerchantSessionDoc & { authType?: 'pin' | 'firebase'; uid?: string };
  }>;
  resolveCampaignByTokenOrId: (
    adminDb: Firestore,
    tokenOrId: string
  ) => Promise<{
    campaignId: string;
    campaignToken: string;
    camp: LiveSponsoredCampaign;
    matchedBySecretToken?: boolean;
  } | null>;
  verifyOwnerPinHash: (
    pin: string,
    campaignId: string,
    pinData: SponsorPinDoc
  ) => { ok: boolean; needsUpgrade: boolean };
  isSameOriginOrCustomHeader: (req: express.Request) => boolean;
  encryptionSecret?: string;
}

class ExtApiError extends Error {
  status: number;
  errorCode: string;
  constructor(status: number, errorCode: string, message: string) {
    super(message);
    this.status = status;
    this.errorCode = errorCode;
  }
}

export function buildMerchantMemberDocId(campaignId: string, uid: string): string {
  return `${campaignId}__${uid}`;
}

function sanitizeIncomingCreatives(raw: any): CampaignCreativesBundle {
  const cleanUrl = (v: any): string => {
    const s = String(v || '').trim();
    if (!s) return '';
    if (!isValidSafeImageUrl(s)) {
      throw new ExtApiError(400, 'INVALID_IMAGE_URL', 'অবৈধ ছবির লিংক বা ফরম্যাট।');
    }
    return s;
  };
  const galleryRaw = Array.isArray(raw?.galleryImages) ? raw.galleryImages : [];
  const galleryImages = galleryRaw
    .slice(0, 3)
    .map((u: any) => cleanUrl(u))
    .filter(Boolean);
  const videoRaw = String(raw?.videoUrl || '').trim();
  if (videoRaw && !/^https:\/\//i.test(videoRaw)) {
    throw new ExtApiError(400, 'INVALID_VIDEO_URL', 'ভিডিও লিংক অবশ্যই https:// দিয়ে শুরু হতে হবে।');
  }
  const bundle = resolveCampaignCreatives({
    bannerImage: cleanUrl(raw?.bannerImage ?? raw?.imageUrl),
    popupImage: cleanUrl(raw?.popupImage),
    logoImage: cleanUrl(raw?.logoImage ?? raw?.logoUrl),
    galleryImages,
    videoUrl: videoRaw,
    imageFocalPoints: raw?.imageFocalPoints
  });
  return {
    bannerImage: bundle.bannerImage,
    popupImage: bundle.popupImage,
    logoImage: bundle.logoImage,
    galleryImages: bundle.galleryImages,
    videoUrl: bundle.videoUrl,
    imageFocalPoints: bundle.imageFocalPoints
  };
}

function isCampaignCurrentlyLiveForCreativeReview(camp: LiveSponsoredCampaign): boolean {
  if (camp.status !== 'active') return false;
  if (isCampaignExpiredByDate(camp, getDhakaDateKey())) return false;
  return true;
}

export function mountMerchantExtensionsRoutes({
  app,
  safeAsync,
  getAdminDb,
  verifyFirebaseIdToken,
  verifyAdminRequest,
  requireMerchantSession,
  resolveCampaignByTokenOrId,
  verifyOwnerPinHash,
  isSameOriginOrCustomHeader,
  encryptionSecret = ''
}: MerchantExtensionsDeps): void {
  async function requireFirebaseUser(req: express.Request): Promise<{
    uid: string;
    email: string;
    displayName: string;
    emailVerified: boolean;
  }> {
    const authHeader = String(req.headers.authorization || '').trim();
    const idToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    if (!idToken || !idToken.includes('.') || !verifyFirebaseIdToken) {
      throw new ExtApiError(401, 'LOGIN_REQUIRED', 'অনুগ্রহ করে আপনার Google / T.U.T. অ্যাকাউন্টে লগইন করুন।');
    }
    const decoded = await verifyFirebaseIdToken(idToken);
    if (!decoded?.localId) {
      throw new ExtApiError(401, 'TOKEN_INVALID', 'লগইন সেশন যাচাই করা যায়নি। আবার লগইন করুন।');
    }
    return {
      uid: decoded.localId,
      email: String(decoded.email || '').trim(),
      displayName: String(decoded.displayName || '').trim(),
      emailVerified: Boolean(decoded.emailVerified)
    };
  }

  async function writeAudit(
    adminDb: Firestore,
    action: string,
    details: string,
    actor: string,
    severity: 'info' | 'warning' | 'critical' = 'info'
  ): Promise<void> {
    await adminDb
      .collection('audit_logs')
      .add({
        action,
        details,
        actor,
        severity,
        createdAt: new Date().toISOString()
      })
      .catch(() => {});
  }

  // ── 1. CLAIM EXISTING BUSINESS AS OWNER (requires Firebase ID token + PIN session OR token+PIN) ──
  app.post(
    '/api/merchant/claim-owner',
    safeAsync(async (req, res) => {
      try {
        if (!isSameOriginOrCustomHeader(req)) {
          throw new ExtApiError(403, 'ORIGIN_DENIED', 'অনুরোধটি অনুমোদিত নয়।');
        }
        const adminDb = getAdminDb();
        if (!adminDb) throw new ExtApiError(503, 'SERVER_ERROR', 'সার্ভার সংযোগ পাওয়া যায়নি।');
        const user = await requireFirebaseUser(req);

        let campaignId = '';
        let campaignToken = '';
        let pinSessionRef: FirebaseFirestore.DocumentReference | null = null;

        // Path A: User is already unlocked inside Merchant Mode with Owner PIN cookie
        const rawCampaignToken = String(req.body?.campaignToken || '').trim();
        const rawPin = String(req.body?.pin || '').trim();

        if (rawPin && rawCampaignToken) {
          if (!isValidFourDigitPin(rawPin)) {
            throw new ExtApiError(400, 'INVALID_PIN', 'সঠিক ৪-ডিজিট Owner PIN দিন।');
          }
          const resolved = await resolveCampaignByTokenOrId(adminDb, rawCampaignToken);
          if (!resolved) {
            throw new ExtApiError(404, 'NOT_FOUND', 'এই Merchant লিংকটি সঠিক নয়।');
          }
          const pinSnap = await adminDb.collection('sponsor_pins').doc(resolved.campaignId).get();
          if (!pinSnap.exists) {
            throw new ExtApiError(404, 'PIN_NOT_FOUND', 'মালিকের PIN পাওয়া যায়নি। অ্যাডমিনের সাথে যোগাযোগ করুন।');
          }
          const check = verifyOwnerPinHash(rawPin, resolved.campaignId, pinSnap.data() as SponsorPinDoc);
          if (!check.ok) {
            throw new ExtApiError(403, 'INVALID_PIN', 'Owner PIN সঠিক নয়।');
          }
          campaignId = resolved.campaignId;
          campaignToken = resolved.campaignToken;
        } else {
          // Verify via existing active Owner PIN session cookie (never Firebase auth alone!)
          const { session, sessionRef } = await requireMerchantSession(adminDb, req, { ownerOnly: true });
          if (session.authType === 'firebase') {
            return res.json({
              success: true,
              alreadyLinkedToYou: true,
              campaignId: session.campaignId,
              message: 'এই ব্যবসাটি ইতিমধ্যেই আপনার অ্যাকাউন্টে যুক্ত আছে।'
            });
          }
          campaignId = session.campaignId;
          pinSessionRef = sessionRef;
          campaignToken = campaignId;
        }

        // Ensure canonical rec_ & mer_ tokens exist via unified server-side token service
        if (encryptionSecret) {
          try {
            const ensured = await ensureTokensForCampaignWithStore({
              store: createFirestoreTokenStore(adminDb),
              campaignId,
              encryptionSecret,
              createdBy: `claim_owner:${user.uid}`
            });
            campaignToken = ensured.merchantToken;
          } catch {
            // Keep existing campaignToken if token service transiently unavailable
          }
        }

        // Check if already claimed by another active owner UID
        const existingOwnersSnap = await adminDb
          .collection('merchantMembers')
          .where('campaignId', '==', campaignId)
          .where('role', '==', 'owner')
          .where('status', '==', 'active')
          .limit(10)
          .get();

        const otherOwner = existingOwnersSnap.docs.find(
          (d) => (d.data() as MerchantMemberDoc).uid !== user.uid
        );
        if (otherOwner) {
          throw new ExtApiError(
            409,
            'ALREADY_LINKED',
            'এই ব্যবসাটি ইতিমধ্যেই অন্য একটি অ্যাকাউন্টে যুক্ত করা হয়েছে। পরিবর্তনের জন্য অ্যাডমিনের সাথে যোগাযোগ করুন।'
          );
        }

        const nowIso = new Date().toISOString();
        const memberDocId = buildMerchantMemberDocId(campaignId, user.uid);
        const memberDoc: MerchantMemberDoc = {
          id: memberDocId,
          campaignId,
          businessId: campaignId,
          uid: user.uid,
          role: 'owner',
          status: 'active',
          memberEmail: user.email || '',
          memberName: user.displayName || user.email || 'Owner',
          linkedAt: nowIso,
          linkedBy: 'pin_claim'
        };

        const batch = adminDb.batch();
        batch.set(adminDb.collection('merchantMembers').doc(memberDocId), memberDoc);
        if (pinSessionRef) {
          batch.update(pinSessionRef, { linkedUid: user.uid });
        }
        await batch.commit();

        await writeAudit(
          adminDb,
          'MERCHANT_OWNER_CLAIMED',
          `UID ${user.uid} (${user.email || 'no-email'}) claimed ownership of campaign ${campaignId} via PIN verification.`,
          user.email || user.uid,
          'info'
        );

        return res.json({
          success: true,
          campaignId,
          campaignToken,
          message: 'অভিনন্দন! আপনার ব্যবসা সফলভাবে অ্যাকাউন্টে যুক্ত হয়েছে।'
        });
      } catch (err: any) {
        if (err instanceof ExtApiError) {
          return res.status(err.status).json({ success: false, errorCode: err.errorCode, message: err.message });
        }
        if (err?.status && err?.message) {
          return res.status(err.status).json({ success: false, errorCode: err.errorCode || 'ERROR', message: err.message });
        }
        console.error('[merchant/claim-owner] error:', err);
        return res.status(500).json({ success: false, message: 'ব্যবসা যুক্ত করা যায়নি, একটু পরে আবার চেষ্টা করুন।' });
      }
    })
  );

  // ── 2. MEMBER DEALS: My Linked Businesses + Verified-Email Pending Staff Invites ──
  app.get(
    '/api/merchant/my-businesses',
    safeAsync(async (req, res) => {
      try {
        const adminDb = getAdminDb();
        if (!adminDb) throw new ExtApiError(503, 'SERVER_ERROR', 'সার্ভার সংযোগ পাওয়া যায়নি।');
        const user = await requireFirebaseUser(req);
        const todayKey = getDhakaDateKey();

        const membersSnap = await adminDb
          .collection('merchantMembers')
          .where('uid', '==', user.uid)
          .where('status', '==', 'active')
          .limit(30)
          .get();

        const businesses: MyBusinessSummary[] = [];
        for (const d of membersSnap.docs) {
          const m = d.data() as MerchantMemberDoc;
          const [campSnap, pinSnap, couponsSnap] = await Promise.all([
            adminDb.collection('sponsorships').doc(m.campaignId).get(),
            adminDb.collection('sponsor_pins').doc(m.campaignId).get(),
            adminDb.collection('sponsorship_coupons').where('campaignId', '==', m.campaignId).limit(500).get()
          ]);
          if (!campSnap.exists) continue;
          const camp = campSnap.data() as LiveSponsoredCampaign;
          const creatives = resolveCampaignCreatives(camp);
          const isExpired = isCampaignExpiredByDate(camp, todayKey);
          const recordToken = pinSnap.exists
            ? String((pinSnap.data() as SponsorPinDoc)?.recordToken || m.campaignId)
            : m.campaignId;

          let todayClaims = 0;
          let todayRedeemed = 0;
          for (const cd of couponsSnap.docs) {
            const c = cd.data() as SponsorCouponDoc;
            if (isoToDhakaDateKey(c.claimedAt) === todayKey) todayClaims++;
            if (c.status === 'used' && c.redeemedAt && isoToDhakaDateKey(c.redeemedAt) === todayKey) {
              todayRedeemed++;
            }
          }

          businesses.push({
            campaignId: m.campaignId,
            campaignToken: recordToken,
            businessName: camp.companyName || 'Business',
            logoImage: creatives.logoImage,
            role: m.role,
            status: isExpired ? 'expired' : camp.status === 'active' ? 'live' : 'paused',
            isExpired,
            endDate: String(camp.endDate || '').slice(0, 10),
            ...(m.role === 'owner' ? { todayClaims } : {}),
            todayRedeemed
          });
        }

        // Only surface email invites when Firebase Auth confirms emailVerified === true
        let pendingInvites: MerchantInviteDoc[] = [];
        if (user.emailVerified && user.email) {
          const emailLower = user.email.toLowerCase();
          const invSnap = await adminDb
            .collection('merchant_invites')
            .where('emailLower', '==', emailLower)
            .where('status', '==', 'pending')
            .limit(20)
            .get();
          pendingInvites = invSnap.docs.map((d) => ({
            ...(d.data() as MerchantInviteDoc),
            id: d.id
          }));
        }

        return res.json({
          success: true,
          businesses,
          pendingInvites
        });
      } catch (err: any) {
        if (err instanceof ExtApiError) {
          return res.status(err.status).json({ success: false, errorCode: err.errorCode, message: err.message });
        }
        console.error('[merchant/my-businesses] error:', err);
        return res.status(500).json({ success: false, message: 'তথ্য লোড করা যায়নি।' });
      }
    })
  );

  // ── 3. OWNER ONLY: List & Create Email Staff Invites + Linked Members ──
  app.get(
    '/api/merchant/invites',
    safeAsync(async (req, res) => {
      try {
        const adminDb = getAdminDb();
        if (!adminDb) throw new ExtApiError(503, 'SERVER_ERROR', 'সার্ভার সংযোগ পাওয়া যায়নি।');
        const { session } = await requireMerchantSession(adminDb, req, { ownerOnly: true });

        const [invitesSnap, membersSnap] = await Promise.all([
          adminDb.collection('merchant_invites').where('campaignId', '==', session.campaignId).limit(50).get(),
          adminDb.collection('merchantMembers').where('campaignId', '==', session.campaignId).limit(50).get()
        ]);

        const invites = invitesSnap.docs
          .map((d) => ({ ...(d.data() as MerchantInviteDoc), id: d.id }))
          .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));

        const members = membersSnap.docs
          .map((d) => ({ ...(d.data() as MerchantMemberDoc), id: d.id }))
          .filter((m) => m.status === 'active')
          .sort((a, b) => String(b.linkedAt).localeCompare(String(a.linkedAt)));

        return res.json({ success: true, invites, members });
      } catch (err: any) {
        if (err?.status && err?.message) {
          return res.status(err.status).json({ success: false, message: err.message });
        }
        console.error('[merchant/invites get] error:', err);
        return res.status(500).json({ success: false, message: 'তালিকা লোড করা যায়নি।' });
      }
    })
  );

  app.post(
    '/api/merchant/invites',
    safeAsync(async (req, res) => {
      try {
        const adminDb = getAdminDb();
        if (!adminDb) throw new ExtApiError(503, 'SERVER_ERROR', 'সার্ভার সংযোগ পাওয়া যায়নি।');
        const { session } = await requireMerchantSession(adminDb, req, {
          ownerOnly: true,
          requireSameOrigin: true
        });

        const invitedEmail = String(req.body?.email || '').trim().toLowerCase();
        if (!invitedEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(invitedEmail)) {
          throw new ExtApiError(400, 'INVALID_EMAIL', 'সঠিক ইমেইল ঠিকানা লিখুন।');
        }

        const campSnap = await adminDb.collection('sponsorships').doc(session.campaignId).get();
        if (!campSnap.exists) {
          throw new ExtApiError(404, 'CAMPAIGN_NOT_FOUND', 'ক্যাম্পেইন পাওয়া যায়নি।');
        }
        const businessName = (campSnap.data() as LiveSponsoredCampaign).companyName || 'Business';

        const dupSnap = await adminDb
          .collection('merchant_invites')
          .where('campaignId', '==', session.campaignId)
          .where('emailLower', '==', invitedEmail)
          .where('status', '==', 'pending')
          .limit(1)
          .get();
        if (!dupSnap.empty) {
          throw new ExtApiError(409, 'ALREADY_INVITED', 'এই ইমেইলে ইতিমধ্যেই একটি পেন্ডিং ইনভাইট পাঠানো আছে।');
        }

        const inviteId = `mi-${Date.now().toString(36)}-${crypto.randomBytes(3).toString('hex')}`;
        const nowIso = new Date().toISOString();
        const docPayload = {
          id: inviteId,
          campaignId: session.campaignId,
          businessName,
          invitedEmail,
          emailLower: invitedEmail,
          role: 'staff' as const,
          status: 'pending' as const,
          createdByUid: session.uid || 'owner_pin',
          invitedByUid: session.uid || 'owner_pin',
          createdAt: nowIso
        };
        await adminDb.collection('merchant_invites').doc(inviteId).set(docPayload);

        await writeAudit(
          adminDb,
          'MERCHANT_STAFF_INVITED',
          `Owner invited ${invitedEmail} as staff for ${businessName} (${session.campaignId}).`,
          session.uid || session.actorName,
          'info'
        );

        return res.json({
          success: true,
          invite: docPayload,
          message: `${invitedEmail} এর কাছে স্টাফ ইনভাইট পাঠানো হয়েছে।`
        });
      } catch (err: any) {
        if (err instanceof ExtApiError) {
          return res.status(err.status).json({ success: false, message: err.message });
        }
        if (err?.status && err?.message) {
          return res.status(err.status).json({ success: false, message: err.message });
        }
        console.error('[merchant/invites post] error:', err);
        return res.status(500).json({ success: false, message: 'ইনভাইট পাঠানো যায়নি।' });
      }
    })
  );

  // ── 4. STAFF: Accept Invite (requires emailVerified === true & exact lowercase match) ──
  app.post(
    '/api/merchant/invites/:inviteId/accept',
    safeAsync(async (req, res) => {
      try {
        if (!isSameOriginOrCustomHeader(req)) {
          throw new ExtApiError(403, 'ORIGIN_DENIED', 'অনুরোধটি অনুমোদিত নয়।');
        }
        const adminDb = getAdminDb();
        if (!adminDb) throw new ExtApiError(503, 'SERVER_ERROR', 'সার্ভার সংযোগ পাওয়া যায়নি।');
        const user = await requireFirebaseUser(req);

        if (!user.emailVerified || !user.email) {
          throw new ExtApiError(
            403,
            'EMAIL_NOT_VERIFIED',
            'ইনভাইট গ্রহণ করতে আপনার ইমেইল ভেরিফাই করা থাকতে হবে।'
          );
        }

        const inviteId = String(req.params?.inviteId || '').trim();
        const inviteRef = adminDb.collection('merchant_invites').doc(inviteId);
        const snap = await inviteRef.get();
        if (!snap.exists) {
          throw new ExtApiError(404, 'INVITE_NOT_FOUND', 'ইনভাইটটি পাওয়া যায়নি।');
        }
        const invite = snap.data() as MerchantInviteDoc & { emailLower?: string };
        if (invite.status !== 'pending') {
          throw new ExtApiError(409, 'INVITE_CLOSED', 'এই ইনভাইটটি আর সক্রিয় নয়।');
        }
        const expectedEmail = String(invite.emailLower || invite.invitedEmail || '').toLowerCase();
        if (expectedEmail !== user.email.toLowerCase()) {
          throw new ExtApiError(403, 'EMAIL_MISMATCH', 'এই ইনভাইটটি আপনার ইমেইলের জন্য নয়।');
        }

        const nowIso = new Date().toISOString();
        const memberDocId = buildMerchantMemberDocId(invite.campaignId, user.uid);
        const memberDoc: MerchantMemberDoc = {
          id: memberDocId,
          campaignId: invite.campaignId,
          businessId: invite.campaignId,
          uid: user.uid,
          role: 'staff',
          status: 'active',
          invitedEmail: expectedEmail,
          memberEmail: user.email,
          memberName: user.displayName || user.email,
          linkedAt: nowIso,
          linkedBy: `invite:${inviteId}`
        };

        const batch = adminDb.batch();
        batch.set(adminDb.collection('merchantMembers').doc(memberDocId), memberDoc);
        batch.update(inviteRef, {
          status: 'accepted',
          acceptedByUid: user.uid,
          acceptedAt: nowIso
        });
        await batch.commit();

        await writeAudit(
          adminDb,
          'MERCHANT_STAFF_INVITE_ACCEPTED',
          `Verified user ${user.uid} (${user.email}) accepted staff invite ${inviteId} for campaign ${invite.campaignId}.`,
          user.email,
          'info'
        );

        return res.json({
          success: true,
          campaignId: invite.campaignId,
          message: `"${invite.businessName}" এ স্টাফ হিসেবে যুক্ত হয়েছেন।`
        });
      } catch (err: any) {
        if (err instanceof ExtApiError) {
          return res.status(err.status).json({ success: false, message: err.message });
        }
        console.error('[merchant/invites accept] error:', err);
        return res.status(500).json({ success: false, message: 'ইনভাইট গ্রহণ করা যায়নি।' });
      }
    })
  );

  // ── 5. OWNER/ADMIN: Revoke Linked Member (immediately invalidates open sessions) ──
  app.post(
    '/api/merchant/members/:memberId/revoke',
    safeAsync(async (req, res) => {
      try {
        const adminDb = getAdminDb();
        if (!adminDb) throw new ExtApiError(503, 'SERVER_ERROR', 'সার্ভার সংযোগ পাওয়া যায়নি।');
        const { session } = await requireMerchantSession(adminDb, req, {
          ownerOnly: true,
          requireSameOrigin: true
        });

        const memberId = String(req.params?.memberId || '').trim();
        const memberRef = adminDb.collection('merchantMembers').doc(memberId);
        const snap = await memberRef.get();
        if (!snap.exists) {
          throw new ExtApiError(404, 'MEMBER_NOT_FOUND', 'সদস্য পাওয়া যায়নি।');
        }
        const member = snap.data() as MerchantMemberDoc;
        if (member.campaignId !== session.campaignId) {
          throw new ExtApiError(403, 'FORBIDDEN', 'অননুমোদিত অনুরোধ।');
        }
        if (member.role === 'owner' && session.uid && member.uid === session.uid) {
          throw new ExtApiError(400, 'CANNOT_REVOKE_SELF', 'নিজের মালিকানা এখান থেকে বাতিল করা যাবে না।');
        }

        const nowIso = new Date().toISOString();
        await memberRef.update({
          status: 'revoked',
          revokedAt: nowIso,
          revokedBy: session.uid || session.actorName
        });

        // Immediately revoke any open merchant_sessions tied to this linkedUid
        const sessSnap = await adminDb
          .collection('merchant_sessions')
          .where('campaignId', '==', session.campaignId)
          .where('linkedUid', '==', member.uid)
          .where('active', '==', true)
          .limit(50)
          .get();
        if (!sessSnap.empty) {
          const batch = adminDb.batch();
          for (const d of sessSnap.docs) {
            batch.update(d.ref, {
              active: false,
              revokedAt: nowIso,
              revokedBy: 'member_revoked'
            });
          }
          await batch.commit();
        }

        await writeAudit(
          adminDb,
          'MERCHANT_MEMBER_REVOKED',
          `Revoked ${member.role} member ${member.uid} (${member.memberEmail || ''}) from campaign ${session.campaignId}.`,
          session.uid || session.actorName,
          'warning'
        );

        return res.json({
          success: true,
          message: 'অ্যাক্সেস সাথে সাথে বাতিল করা হয়েছে।'
        });
      } catch (err: any) {
        if (err instanceof ExtApiError) {
          return res.status(err.status).json({ success: false, message: err.message });
        }
        if (err?.status && err?.message) {
          return res.status(err.status).json({ success: false, message: err.message });
        }
        console.error('[merchant/members revoke] error:', err);
        return res.status(500).json({ success: false, message: 'অ্যাক্সেস বাতিল করা যায়নি।' });
      }
    })
  );

  // ── 6. OWNER ONLY: Get & Update Campaign Creatives (LIVE -> approval queue; non-live -> direct) ──
  app.get(
    '/api/merchant/creatives',
    safeAsync(async (req, res) => {
      try {
        const adminDb = getAdminDb();
        if (!adminDb) throw new ExtApiError(503, 'SERVER_ERROR', 'সার্ভার সংযোগ পাওয়া যায়নি।');
        const { session } = await requireMerchantSession(adminDb, req, { ownerOnly: true });

        const [campSnap, reqSnap] = await Promise.all([
          adminDb.collection('sponsorships').doc(session.campaignId).get(),
          adminDb
            .collection('creative_change_requests')
            .where('campaignId', '==', session.campaignId)
            .limit(10)
            .get()
        ]);
        if (!campSnap.exists) {
          throw new ExtApiError(404, 'CAMPAIGN_NOT_FOUND', 'ক্যাম্পেইন পাওয়া যায়নি।');
        }
        const camp = campSnap.data() as LiveSponsoredCampaign;
        const creatives = resolveCampaignCreatives(camp);
        const requests = reqSnap.docs
          .map((d) => ({ ...(d.data() as CreativeChangeRequestDoc), id: d.id }))
          .sort((a, b) => String(b.submittedAt).localeCompare(String(a.submittedAt)));

        return res.json({
          success: true,
          isLive: isCampaignCurrentlyLiveForCreativeReview(camp),
          creatives,
          pendingRequest: requests.find((r) => r.status === 'pending') || null,
          lastReviewedRequest: requests.find((r) => r.status !== 'pending') || null,
          campaignMeta: {
            businessName: camp.companyName || '',
            category: camp.category || 'Others',
            offerHeadline: camp.specialOffer || camp.promotionText || '',
            offerTerms: camp.offerTerms || '',
            discountBadge: camp.discountBadge || 'OFFER',
            endDate: String(camp.endDate || '').slice(0, 10)
          }
        });
      } catch (err: any) {
        if (err instanceof ExtApiError) {
          return res.status(err.status).json({ success: false, message: err.message });
        }
        if (err?.status && err?.message) {
          return res.status(err.status).json({ success: false, message: err.message });
        }
        console.error('[merchant/creatives get] error:', err);
        return res.status(500).json({ success: false, message: 'ক্রিয়েটিভ লোড করা যায়নি।' });
      }
    })
  );

  app.post(
    '/api/merchant/creatives',
    safeAsync(async (req, res) => {
      try {
        const adminDb = getAdminDb();
        if (!adminDb) throw new ExtApiError(503, 'SERVER_ERROR', 'সার্ভার সংযোগ পাওয়া যায়নি।');
        const { session } = await requireMerchantSession(adminDb, req, {
          ownerOnly: true,
          requireSameOrigin: true
        });

        const afterCreatives = sanitizeIncomingCreatives(req.body?.creatives || req.body);
        const campRef = adminDb.collection('sponsorships').doc(session.campaignId);
        const campSnap = await campRef.get();
        if (!campSnap.exists) {
          throw new ExtApiError(404, 'CAMPAIGN_NOT_FOUND', 'ক্যাম্পেইন পাওয়া যায়নি।');
        }
        const camp = campSnap.data() as LiveSponsoredCampaign;
        const nowIso = new Date().toISOString();

        if (isCampaignCurrentlyLiveForCreativeReview(camp)) {
          // LIVE campaign: keep current creative live until Admin approves!
          const beforeBundle = resolveCampaignCreatives(camp);
          const reqId = `ccr-${Date.now().toString(36)}-${crypto.randomBytes(3).toString('hex')}`;
          const changeDoc: CreativeChangeRequestDoc = {
            id: reqId,
            campaignId: session.campaignId,
            businessName: camp.companyName || 'Business',
            status: 'pending',
            submittedByUid: session.uid || 'owner_pin',
            submittedByRole: session.role as MerchantRole,
            submittedAt: nowIso,
            beforeCreatives: {
              bannerImage: beforeBundle.bannerImage,
              popupImage: beforeBundle.popupImage,
              logoImage: beforeBundle.logoImage,
              galleryImages: beforeBundle.galleryImages,
              videoUrl: beforeBundle.videoUrl,
              imageFocalPoints: beforeBundle.imageFocalPoints
            },
            afterCreatives
          };

          const batch = adminDb.batch();
          batch.set(adminDb.collection('creative_change_requests').doc(reqId), changeDoc);
          batch.update(campRef, { hasPendingCreativeChange: true, updatedAt: nowIso });
          await batch.commit();

          await writeAudit(
            adminDb,
            'CREATIVE_CHANGE_SUBMITTED',
            `Live campaign ${camp.companyName} (${session.campaignId}) submitted creative change request ${reqId} for admin review.`,
            session.uid || session.actorName,
            'info'
          );

          return res.json({
            success: true,
            mode: 'pending_approval',
            request: changeDoc,
            message: 'পরিবর্তনটি অনুমোদনের জন্য পাঠানো হয়েছে। অ্যাডমিন অনুমোদন না করা পর্যন্ত পুরনো ছবিই চালু থাকবে।'
          });
        }

        // Draft / paused / expired: apply directly
        await campRef.update({
          ...extractCreativesPayloadForSave(afterCreatives),
          updatedAt: nowIso
        });
        await writeAudit(
          adminDb,
          'CREATIVE_UPDATED_DIRECT',
          `Merchant updated creatives directly for non-live campaign ${camp.companyName} (${session.campaignId}).`,
          session.uid || session.actorName,
          'info'
        );

        return res.json({
          success: true,
          mode: 'applied',
          creatives: afterCreatives,
          message: 'ছবি ও ক্রিয়েটিভ সফলভাবে সংরক্ষণ হয়েছে।'
        });
      } catch (err: any) {
        if (err instanceof ExtApiError) {
          return res.status(err.status).json({ success: false, message: err.message });
        }
        if (err?.status && err?.message) {
          return res.status(err.status).json({ success: false, message: err.message });
        }
        console.error('[merchant/creatives post] error:', err);
        return res.status(500).json({ success: false, message: 'ক্রিয়েটিভ সংরক্ষণ করা যায়নি।' });
      }
    })
  );

  // ── 7. ADMIN: Creative Change Requests List & Approve/Reject ──
  app.get(
    '/api/sponsorship/admin/creative-requests',
    safeAsync(async (req, res) => {
      try {
        const adminDb = getAdminDb();
        if (!adminDb) throw new ExtApiError(503, 'SERVER_ERROR', 'Admin Firestore unavailable.');
        await verifyAdminRequest(req);

        const snap = await adminDb.collection('creative_change_requests').limit(100).get();
        const requests = snap.docs
          .map((d) => ({ ...(d.data() as CreativeChangeRequestDoc), id: d.id }))
          .sort((a, b) => String(b.submittedAt).localeCompare(String(a.submittedAt)));

        return res.json({ success: true, requests });
      } catch (err: any) {
        if (err?.status && err?.message) {
          return res.status(err.status).json({ success: false, message: err.message });
        }
        console.error('[admin/creative-requests] error:', err);
        return res.status(500).json({ success: false, message: 'Could not load creative requests.' });
      }
    })
  );

  app.post(
    '/api/sponsorship/admin/creative-requests/:reqId/review',
    safeAsync(async (req, res) => {
      try {
        const adminDb = getAdminDb();
        if (!adminDb) throw new ExtApiError(503, 'SERVER_ERROR', 'Admin Firestore unavailable.');
        const admin = await verifyAdminRequest(req);

        const reqId = String(req.params?.reqId || '').trim();
        const decision = String(req.body?.decision || '').trim();
        const reason = String(req.body?.reason || '').trim().slice(0, 400);

        if (decision !== 'approve' && decision !== 'reject') {
          throw new ExtApiError(400, 'INVALID_DECISION', 'Decision must be approve or reject.');
        }

        const reqRef = adminDb.collection('creative_change_requests').doc(reqId);
        const snap = await reqRef.get();
        if (!snap.exists) {
          throw new ExtApiError(404, 'NOT_FOUND', 'Creative change request not found.');
        }
        const changeReq = snap.data() as CreativeChangeRequestDoc;
        if (changeReq.status !== 'pending') {
          throw new ExtApiError(409, 'ALREADY_REVIEWED', 'This request has already been reviewed.');
        }

        const nowIso = new Date().toISOString();
        const campRef = adminDb.collection('sponsorships').doc(changeReq.campaignId);
        const batch = adminDb.batch();

        if (decision === 'approve') {
          batch.update(campRef, {
            ...extractCreativesPayloadForSave(changeReq.afterCreatives),
            hasPendingCreativeChange: false,
            updatedAt: nowIso
          });
          batch.update(reqRef, {
            status: 'approved',
            reviewedBy: admin.email,
            reviewedAt: nowIso
          });
          await batch.commit();

          await writeAudit(
            adminDb,
            'CREATIVE_CHANGE_APPROVED',
            `Admin (${admin.email}) approved creative change ${reqId} for ${changeReq.businessName} (${changeReq.campaignId}).`,
            admin.email,
            'info'
          );
          return res.json({ success: true, message: 'Approved and published live.' });
        }

        batch.update(campRef, { hasPendingCreativeChange: false, updatedAt: nowIso });
        batch.update(reqRef, {
          status: 'rejected',
          rejectionReason: reason || 'Rejected by admin',
          reviewedBy: admin.email,
          reviewedAt: nowIso
        });
        await batch.commit();

        // Notify merchant account via in-app pushQueue if submitted by a linked UID
        if (changeReq.submittedByUid && changeReq.submittedByUid !== 'owner_pin') {
          await adminDb
            .collection('pushQueue')
            .add({
              uid: changeReq.submittedByUid,
              title: `${changeReq.businessName}: ক্রিয়েটিভ আপডেট বাতিল হয়েছে`,
              body: reason
                ? `কারণ: ${reason}। আগের ছবি চালু আছে।`
                : 'নতুন ছবি অনুমোদিত হয়নি। আগের ছবিই চালু আছে।',
              status: 'queued',
              createdAt: nowIso
            })
            .catch(() => {});
        }

        await writeAudit(
          adminDb,
          'CREATIVE_CHANGE_REJECTED',
          `Admin (${admin.email}) rejected creative change ${reqId} for ${changeReq.businessName}. Reason: ${reason || 'N/A'}`,
          admin.email,
          'warning'
        );

        return res.json({ success: true, message: 'Rejected; previous creative remains live.' });
      } catch (err: any) {
        if (err instanceof ExtApiError) {
          return res.status(err.status).json({ success: false, message: err.message });
        }
        if (err?.status && err?.message) {
          return res.status(err.status).json({ success: false, message: err.message });
        }
        console.error('[admin/creative-requests review] error:', err);
        return res.status(500).json({ success: false, message: 'Could not review creative request.' });
      }
    })
  );

  // ── 8. ADMIN: Linked Merchant Accounts View, Unlink, Relink Owner ──
  app.get(
    '/api/sponsorship/admin/linked-members',
    safeAsync(async (req, res) => {
      try {
        const adminDb = getAdminDb();
        if (!adminDb) throw new ExtApiError(503, 'SERVER_ERROR', 'Admin Firestore unavailable.');
        await verifyAdminRequest(req);

        const campaignId = String(req.query?.campaignId || '').trim();
        const colRef = adminDb.collection('merchantMembers');
        const snap = campaignId
          ? await colRef.where('campaignId', '==', campaignId).limit(50).get()
          : await colRef.limit(300).get();

        const byCampaign: Record<string, MerchantMemberDoc[]> = {};
        for (const d of snap.docs) {
          const m = { ...(d.data() as MerchantMemberDoc), id: d.id };
          if (m.status !== 'active') continue;
          if (!byCampaign[m.campaignId]) byCampaign[m.campaignId] = [];
          byCampaign[m.campaignId].push(m);
        }

        return res.json({ success: true, byCampaign });
      } catch (err: any) {
        if (err?.status && err?.message) {
          return res.status(err.status).json({ success: false, message: err.message });
        }
        console.error('[admin/linked-members] error:', err);
        return res.status(500).json({ success: false, message: 'Could not load linked members.' });
      }
    })
  );

  app.post(
    '/api/sponsorship/admin/unlink-member',
    safeAsync(async (req, res) => {
      try {
        const adminDb = getAdminDb();
        if (!adminDb) throw new ExtApiError(503, 'SERVER_ERROR', 'Admin Firestore unavailable.');
        const admin = await verifyAdminRequest(req);

        const memberId = String(req.body?.memberId || '').trim();
        if (!memberId) throw new ExtApiError(400, 'INVALID', 'memberId is required.');

        const ref = adminDb.collection('merchantMembers').doc(memberId);
        const snap = await ref.get();
        if (!snap.exists) throw new ExtApiError(404, 'NOT_FOUND', 'Linked member not found.');
        const member = snap.data() as MerchantMemberDoc;
        const nowIso = new Date().toISOString();

        await ref.update({ status: 'revoked', revokedAt: nowIso, revokedBy: admin.email });

        // Revoke active sessions tied to this UID
        const sessSnap = await adminDb
          .collection('merchant_sessions')
          .where('campaignId', '==', member.campaignId)
          .where('linkedUid', '==', member.uid)
          .where('active', '==', true)
          .limit(50)
          .get();
        if (!sessSnap.empty) {
          const batch = adminDb.batch();
          for (const d of sessSnap.docs) {
            batch.update(d.ref, { active: false, revokedAt: nowIso, revokedBy: `admin_unlink:${admin.email}` });
          }
          await batch.commit();
        }

        await writeAudit(
          adminDb,
          'ADMIN_MERCHANT_UNLINKED',
          `Admin (${admin.email}) unlinked ${member.role} UID ${member.uid} from campaign ${member.campaignId}.`,
          admin.email,
          'warning'
        );

        return res.json({ success: true, message: 'Member unlinked and active sessions revoked.' });
      } catch (err: any) {
        if (err instanceof ExtApiError) {
          return res.status(err.status).json({ success: false, message: err.message });
        }
        if (err?.status && err?.message) {
          return res.status(err.status).json({ success: false, message: err.message });
        }
        console.error('[admin/unlink-member] error:', err);
        return res.status(500).json({ success: false, message: 'Could not unlink member.' });
      }
    })
  );

  app.post(
    '/api/sponsorship/admin/relink-owner',
    safeAsync(async (req, res) => {
      try {
        const adminDb = getAdminDb();
        if (!adminDb) throw new ExtApiError(503, 'SERVER_ERROR', 'Admin Firestore unavailable.');
        const admin = await verifyAdminRequest(req);

        const campaignId = String(req.body?.campaignId || '').trim();
        const identifier = String(req.body?.emailOrUid || '').trim();
        if (!campaignId || !identifier) {
          throw new ExtApiError(400, 'INVALID', 'campaignId and emailOrUid are required.');
        }

        let targetUid = identifier;
        let targetEmail = '';
        let targetName = '';

        if (identifier.includes('@')) {
          const emailLower = identifier.toLowerCase();
          let userSnap = await adminDb
            .collection('users')
            .where('email', '==', emailLower)
            .limit(1)
            .get();
          if (userSnap.empty && identifier !== emailLower) {
            userSnap = await adminDb
              .collection('users')
              .where('email', '==', identifier)
              .limit(1)
              .get();
          }
          if (userSnap.empty) {
            throw new ExtApiError(404, 'USER_NOT_FOUND', 'No account found for that email.');
          }
          const matchedDoc = userSnap.docs[0];
          const matchedData = (matchedDoc.data() || {}) as Record<string, any>;
          targetUid = String(matchedData.uid || matchedDoc.id);
          targetEmail = String(matchedData.email || emailLower).toLowerCase();
          targetName = String(matchedData.name || matchedData.displayName || '');
        }

        const nowIso = new Date().toISOString();
        const existingOwners = await adminDb
          .collection('merchantMembers')
          .where('campaignId', '==', campaignId)
          .where('role', '==', 'owner')
          .where('status', '==', 'active')
          .limit(10)
          .get();

        const batch = adminDb.batch();
        for (const d of existingOwners.docs) {
          const old = d.data() as MerchantMemberDoc;
          if (old.uid !== targetUid) {
            batch.update(d.ref, { status: 'revoked', revokedAt: nowIso, revokedBy: `relink:${admin.email}` });
          }
        }

        const docId = buildMerchantMemberDocId(campaignId, targetUid);
        const ownerDoc: MerchantMemberDoc = {
          id: docId,
          campaignId,
          businessId: campaignId,
          uid: targetUid,
          role: 'owner',
          status: 'active',
          memberEmail: targetEmail,
          memberName: targetName || targetEmail || 'Owner',
          linkedAt: nowIso,
          linkedBy: `admin:${admin.email}`
        };
        batch.set(adminDb.collection('merchantMembers').doc(docId), ownerDoc);
        await batch.commit();

        await writeAudit(
          adminDb,
          'ADMIN_MERCHANT_RELINKED',
          `Admin (${admin.email}) relinked owner of campaign ${campaignId} to UID ${targetUid} (${targetEmail || 'direct UID'}).`,
          admin.email,
          'warning'
        );

        return res.json({ success: true, owner: ownerDoc, message: 'Owner relinked successfully.' });
      } catch (err: any) {
        if (err instanceof ExtApiError) {
          return res.status(err.status).json({ success: false, message: err.message });
        }
        if (err?.status && err?.message) {
          return res.status(err.status).json({ success: false, message: err.message });
        }
        console.error('[admin/relink-owner] error:', err);
        return res.status(500).json({ success: false, message: 'Could not relink owner.' });
      }
    })
  );

  // ── 9. MEMBER: Server-side Popup Seen / Dismiss / Claim State ──
  app.post(
    '/api/sponsorship/popup-state',
    safeAsync(async (req, res) => {
      try {
        const adminDb = getAdminDb();
        if (!adminDb) throw new ExtApiError(503, 'SERVER_ERROR', 'সার্ভার সংযোগ পাওয়া যায়নি।');
        const user = await requireFirebaseUser(req);

        const campaignId = String(req.body?.campaignId || '').trim();
        const action = String(req.body?.action || '').trim();
        if (!campaignId || !['shown', 'dismissed', 'claimed'].includes(action)) {
          throw new ExtApiError(400, 'INVALID', 'অবৈধ অনুরোধ।');
        }

        const todayKey = getDhakaDateKey();
        const nowIso = new Date().toISOString();
        const docId = buildPopupSeenDocId(user.uid, campaignId);
        const ref = adminDb.collection('popup_seen_state').doc(docId);
        const snap = await ref.get();
        const prev = snap.exists ? (snap.data() as Partial<PopupSeenStateDoc>) : {};

        const nextDoc: PopupSeenStateDoc = {
          userId: user.uid,
          campaignId,
          lastShownDateKey: todayKey,
          dismissedDateKey: action === 'dismissed' ? todayKey : prev.dismissedDateKey || null,
          permanentlyHidden: action === 'claimed' ? true : Boolean(prev.permanentlyHidden),
          permanentReason: action === 'claimed' ? 'claimed' : prev.permanentReason || null,
          updatedAt: nowIso
        };

        await ref.set(nextDoc, { merge: true });
        return res.json({ success: true, state: nextDoc });
      } catch (err: any) {
        if (err instanceof ExtApiError) {
          return res.status(err.status).json({ success: false, message: err.message });
        }
        console.error('[sponsorship/popup-state] error:', err);
        return res.status(500).json({ success: false, message: 'পপআপ তথ্য সংরক্ষণ করা যায়নি।' });
      }
    })
  );
}
