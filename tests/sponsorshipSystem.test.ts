import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  DEFAULT_SPONSORSHIP_CONFIG,
  SPONSOR_CATEGORIES,
  buildDailyImpressionDocId,
  buildMemberCouponDocId,
  computeCouponEffectiveStatus,
  computeSponsorPaymentStatus,
  generateSponsorPin,
  generateSponsorRecordToken,
  generateUniqueCouponCode,
  getDhakaDateKey,
  getMinimumLivePackagePrice,
  isBannerEligibleCampaign,
  isCampaignExpiredByDate,
  isCampaignLiveNow,
  isPopupEligibleCampaign,
  isValidFourDigitPin,
  mergeSponsorshipConfig,
  resolveEffectivePackagePrice,
  sanitizeExternalUrl,
  shouldShowEntrancePopupNow
} from '../src/utils/sponsorshipEngine';
import {
  buildCampaignVerifyUrl,
  buildMerchantUrl,
  buildSponsorOwnerShareMessage,
  buildSponsorRecordShareMessage,
  buildSponsorRecordUrl
} from '../src/utils/sponsorshipShare';
import {
  computeCampaignDaysProgress,
  computeConversionFunnel,
  computePercentDelta,
  extractManualFallbackCode,
  extractMemberFirstName
} from '../src/utils/merchantAnalytics';
import {
  buildPopupSeenDocId,
  focalPointToObjectPosition,
  isValidSafeImageUrl,
  resolveCampaignCreatives,
  sanitizeFocalPoint,
  shouldShowPopupForCampaignState,
  validateCreativeFile
} from '../src/utils/creativeEngine';
import { hashPinScrypt, verifyPinScrypt } from '../server/merchantRoutes';
import { buildMerchantMemberDocId } from '../server/merchantExtensionsRoutes';

// 1. Founding vs Regular pricing switch after 10 sponsors
const cfgFounding = mergeSponsorshipConfig({ ...DEFAULT_SPONSORSHIP_CONFIG, foundingUsedCount: 0 });
assert.equal(resolveEffectivePackagePrice('listing', cfgFounding).activePrice, 19);
assert.equal(resolveEffectivePackagePrice('listing', cfgFounding).regularPrice, 39);
assert.equal(resolveEffectivePackagePrice('banner', cfgFounding).activePrice, 29);
assert.equal(resolveEffectivePackagePrice('banner', cfgFounding).regularPrice, 59);
assert.equal(resolveEffectivePackagePrice('banner_popup', cfgFounding).activePrice, 49);
assert.equal(resolveEffectivePackagePrice('banner_popup', cfgFounding).regularPrice, 99);
assert.equal(getMinimumLivePackagePrice(cfgFounding), 19);

const cfgAfterLimit = mergeSponsorshipConfig({ ...DEFAULT_SPONSORSHIP_CONFIG, foundingUsedCount: 10 });
assert.equal(resolveEffectivePackagePrice('listing', cfgAfterLimit).activePrice, 39);
assert.equal(resolveEffectivePackagePrice('listing', cfgAfterLimit).isFoundingActive, false);
assert.equal(resolveEffectivePackagePrice('banner', cfgAfterLimit).activePrice, 59);
assert.equal(resolveEffectivePackagePrice('banner_popup', cfgAfterLimit).activePrice, 99);
assert.equal(getMinimumLivePackagePrice(cfgAfterLimit), 39);

// Admin custom price propagates to public minimum price
const cfgCustom = mergeSponsorshipConfig({
  packages: {
    ...DEFAULT_SPONSORSHIP_CONFIG.packages,
    listing: { ...DEFAULT_SPONSORSHIP_CONFIG.packages.listing, foundingPrice: 25 }
  },
  foundingUsedCount: 2
});
assert.equal(getMinimumLivePackagePrice(cfgCustom), 25);

// 2. Categories match required list
assert.deepEqual(SPONSOR_CATEGORIES, ['Coaching', 'Food', 'Books', 'Mobile', 'Online Shop', 'Others']);

// 3. Unique coupon code & deterministic single-claim doc ID + 4-digit PIN
const c1 = generateUniqueCouponCode('Campus Book House');
const c2 = generateUniqueCouponCode('Campus Book House');
assert.match(c1, /^TUT-[A-Z0-9]{3,4}-[A-Z0-9]{6}$/);
assert.notEqual(c1, c2);
assert.equal(buildMemberCouponDocId('sp-123', 'user-abc'), 'sp-123__user-abc');

const pin = generateSponsorPin();
assert.equal(isValidFourDigitPin(pin), true);
assert.equal(isValidFourDigitPin('12a4'), false);
assert.equal(isValidFourDigitPin('123'), false);

// 4. Coupon expiration & used statuses
assert.equal(computeCouponEffectiveStatus({ status: 'active', expiryDate: '2020-01-01' }, '2026-12-21'), 'expired');
assert.equal(computeCouponEffectiveStatus({ status: 'active', expiryDate: '2026-12-30' }, '2026-12-21'), 'active');
assert.equal(computeCouponEffectiveStatus({ status: 'used', expiryDate: '2020-01-01' }, '2026-12-21'), 'used');

// 5. Campaign liveness & honest daily impression ID
assert.equal(isCampaignLiveNow({ id: 'sp-1', status: 'active', startDate: '2026-12-01', endDate: '2026-12-30' }, '2026-12-21'), true);
assert.equal(isCampaignLiveNow({ id: 'sp-1', status: 'paused', startDate: '2026-12-01', endDate: '2026-12-30' }, '2026-12-21'), false);
assert.equal(isCampaignLiveNow({ id: 'sp-1', status: 'active', startDate: '2026-12-01', endDate: '2026-12-10' }, '2026-12-21'), false);
assert.equal(isCampaignExpiredByDate({ status: 'active', endDate: '2026-12-10' }, '2026-12-21'), true);
assert.equal(isCampaignExpiredByDate({ status: 'active', endDate: '2026-12-30' }, '2026-12-21'), false);
assert.equal(isCampaignExpiredByDate({ status: 'completed', endDate: '2026-12-30' }, '2026-12-21'), true);
assert.equal(
  buildDailyImpressionDocId('sp-1', 'uid-1', getDhakaDateKey(new Date('2026-12-21T10:00:00Z'))),
  'sp-1__uid-1__2026-12-21'
);

// 6. Placement & Popup rules (only banner_popup package; max 1/day; never in checkout)
assert.equal(isPopupEligibleCampaign({ id: 'sp-a', status: 'active', packageId: 'listing', placement: 'all', startDate: '2026-12-01', endDate: '2026-12-30' }, '2026-12-21'), false);
assert.equal(isPopupEligibleCampaign({ id: 'sp-b', status: 'active', packageId: 'banner', placement: 'deals_hero', startDate: '2026-12-01', endDate: '2026-12-30' }, '2026-12-21'), false);
assert.equal(isPopupEligibleCampaign({ id: 'sp-c', status: 'active', packageId: 'banner_popup', placement: 'entrance_popup', startDate: '2026-12-01', endDate: '2026-12-30' }, '2026-12-21'), true);
assert.equal(isBannerEligibleCampaign({ packageId: 'listing', placement: 'partner_grid' }), false);
assert.equal(isBannerEligibleCampaign({ packageId: 'banner', placement: 'deals_hero' }), true);

assert.equal(
  shouldShowEntrancePopupNow({
    enabled: true,
    isPaymentOrCheckoutOpen: true,
    lastShownDateKey: null,
    lastShownTimestampMs: 0,
    cooldownHours: 24,
    todayDateKey: '2026-12-21'
  }),
  false
);
assert.equal(
  shouldShowEntrancePopupNow({
    enabled: true,
    isPaymentOrCheckoutOpen: false,
    lastShownDateKey: '2026-12-21',
    lastShownTimestampMs: Date.now() - 1000,
    cooldownHours: 0, // even if stale 0 passed, hard cap blocks repeat same day!
    todayDateKey: '2026-12-21'
  }),
  false
);
assert.equal(
  shouldShowEntrancePopupNow({
    enabled: true,
    isPaymentOrCheckoutOpen: false,
    lastShownDateKey: '2026-12-19',
    lastShownTimestampMs: Date.now() - 36 * 3600 * 1000,
    cooldownHours: 24,
    todayDateKey: '2026-12-21'
  }),
  true
);

// 7. Payment status & URL sanitization
assert.equal(computeSponsorPaymentStatus(49, 49), 'paid');
assert.equal(computeSponsorPaymentStatus(49, 20), 'partial');
assert.equal(computeSponsorPaymentStatus(49, 0), 'due');
assert.equal(sanitizeExternalUrl('javascript:alert(1)'), '');
assert.equal(sanitizeExternalUrl('https://example.com'), 'https://example.com');

// 8. Static audit: zero legacy fake deal brands remain in MemberDashboard.tsx
const memberDashSrc = fs.readFileSync(path.join(process.cwd(), 'src/components/MemberDashboard.tsx'), 'utf8');
for (const banned of ['TUTDAR15', 'TUTFPDEL', 'TUTPATH20', 'BKASHZERO', 'Kamal Quadir', 'DealCountdownBadge', '2,500+ Saved', 'Referral Blitz']) {
  assert.equal(memberDashSrc.includes(banned), false, `Found banned legacy fake content: ${banned}`);
}

// 9. Permanent random record tokens (192-bit URL-safe, unique, never sequential)
const t1 = generateSponsorRecordToken();
const t2 = generateSponsorRecordToken();
assert.ok(t1.length >= 32, `Record token too short: ${t1.length}`);
assert.match(t1, /^[A-Za-z0-9_-]+$/);
assert.notEqual(t1, t2);

// 10. Share messages & URL hygiene (PIN never in URL or record-only share message)
const recordUrl = buildSponsorRecordUrl(t1);
const verifyUrl = buildCampaignVerifyUrl('sp-test-99');
assert.equal(recordUrl.includes(pin), false);
assert.equal(verifyUrl.includes(pin), false);
assert.ok(verifyUrl.includes('/verify-coupon?campaign=sp-test-99'));

const ownerMsg = buildSponsorOwnerShareMessage({
  businessName: 'Campus Book House',
  packageName: 'Banner + Popup',
  startDate: '2026-12-21',
  endDate: '2026-12-28',
  receiptNo: 'SP-261221-TEST1',
  recordUrl,
  verifyUrl,
  pin
});
assert.ok(ownerMsg.includes('গোপন PIN, কারো সঙ্গে শেয়ার করবেন না'));
assert.ok(ownerMsg.includes(recordUrl));
assert.ok(ownerMsg.includes(verifyUrl));
assert.ok(ownerMsg.includes(pin));

const recordOnlyMsg = buildSponsorRecordShareMessage({
  businessName: 'Campus Book House',
  packageName: 'Banner + Popup',
  startDate: '2026-12-21',
  endDate: '2026-12-28',
  recordUrl
});
assert.equal(recordOnlyMsg.includes(pin), false);

// 11. Transaction read-before-write & Bangla error audit on server/sponsorshipRoutes.ts
const serverRoutesSrc = fs.readFileSync(path.join(process.cwd(), 'server/sponsorshipRoutes.ts'), 'utf8');
const txStart = serverRoutesSrc.indexOf('runTransaction(');
assert.ok(txStart !== -1, 'Missing runTransaction in server/sponsorshipRoutes.ts');
const txBody = serverRoutesSrc.slice(txStart, serverRoutesSrc.indexOf('});', txStart) + 3);
const firstWriteIdx = Math.min(
  ...[txBody.indexOf('tx.update('), txBody.indexOf('tx.set('), txBody.indexOf('tx.delete(')].filter((n) => n >= 0)
);
const lastReadIdx = txBody.lastIndexOf('tx.get(');
assert.ok(lastReadIdx >= 0 && firstWriteIdx > lastReadIdx, 'Transaction must execute ALL reads before ANY write!');

for (const bnMsg of [
  'PIN সঠিক নয়',
  'এই কুপনটি আগেই ব্যবহার করা হয়েছে',
  'কুপনটির মেয়াদ শেষ',
  'কুপনটি পাওয়া যায়নি',
  'এই মুহূর্তে যাচাই করা যাচ্ছে না'
]) {
  assert.ok(serverRoutesSrc.includes(bnMsg), `Missing friendly Bangla error message: ${bnMsg}`);
}

// 12. Admin Campaign Requests & permanent deletion logging check
const adminAdsSrc = fs.readFileSync(path.join(process.cwd(), 'src/components/admin/AdminAdsView.tsx'), 'utf8');
assert.ok(adminAdsSrc.includes('Campaign Requests'));
assert.ok(adminAdsSrc.includes('logDeletedSponsorRecord'));

// 13. Merchant analytics math: clamped funnel, percent deltas, manual fallback code, first name privacy
const funnelClean = computeConversionFunnel(100, 25, 10);
assert.equal(funnelClean.claimRate, 25);
assert.equal(funnelClean.visitRate, 40);
assert.equal(funnelClean.overallRate, 10);

const funnelOver = computeConversionFunnel(10, 25, 50);
assert.equal(funnelOver.claimRate, 100, 'Funnel claim rate must clamp at 100%');
assert.equal(funnelOver.visitRate, 100, 'Funnel visit rate must clamp at 100%');
assert.equal(funnelOver.overallRate, 100, 'Funnel overall rate must clamp at 100%');

const funnelZero = computeConversionFunnel(0, 0, 0);
assert.equal(funnelZero.claimRate, 0);
assert.equal(funnelZero.visitRate, 0);
assert.equal(funnelZero.overallRate, 0);

assert.equal(computePercentDelta(10, 5), 100);
assert.equal(computePercentDelta(5, 10), -50);
assert.equal(computePercentDelta(5, 0), 100);
assert.equal(computePercentDelta(0, 0), null);

assert.equal(extractManualFallbackCode('TUT-BOOK-AB12CD'), 'AB12CD');
assert.equal(extractManualFallbackCode('short'), 'SHORT');
assert.equal(extractMemberFirstName('Rahim Uddin Ahmed'), 'Rahim');
assert.equal(extractMemberFirstName(''), 'সদস্য');

const progress = computeCampaignDaysProgress('2026-12-15', '2026-12-22', '2026-12-18');
assert.ok(progress.totalDays >= 7);
assert.ok(progress.remainingDays >= 0);
assert.ok(progress.progressPercent >= 0 && progress.progressPercent <= 100);

// 14. Merchant scrypt PIN hashing & verification (never plaintext equality)
const hashedPin = hashPinScrypt('4829');
assert.ok(hashedPin.startsWith('scrypt$'));
assert.equal(hashedPin.includes('4829'), false);
assert.equal(verifyPinScrypt('4829', hashedPin), true);
assert.equal(verifyPinScrypt('9999', hashedPin), false);
assert.equal(verifyPinScrypt('4829', 'invalid'), false);

// 15. Merchant Mode URL & Owner share message hygiene (no PIN in URL)
const merchantUrl = buildMerchantUrl(t1);
assert.ok(merchantUrl.includes(`/merchant/${t1}`));
assert.equal(merchantUrl.includes(pin), false);
const ownerMsgWithMerchant = buildSponsorOwnerShareMessage({
  businessName: 'Campus Book House',
  packageName: 'Banner + Popup',
  startDate: '2026-12-21',
  endDate: '2026-12-28',
  merchantUrl,
  recordUrl,
  verifyUrl,
  pin
});
assert.ok(ownerMsgWithMerchant.includes(merchantUrl));
assert.ok(ownerMsgWithMerchant.includes('Merchant Mode'));

// 16. Merchant routes transaction read-before-write & required Bangla QR expired message
const merchantRoutesSrc = fs.readFileSync(path.join(process.cwd(), 'server/merchantRoutes.ts'), 'utf8');
const mTxStart = merchantRoutesSrc.indexOf('runTransaction(');
assert.ok(mTxStart !== -1, 'Missing runTransaction in server/merchantRoutes.ts');
const mTxBody = merchantRoutesSrc.slice(mTxStart, merchantRoutesSrc.indexOf('});', mTxStart) + 3);
const mFirstWriteIdx = Math.min(
  ...[mTxBody.indexOf('tx.update('), mTxBody.indexOf('tx.set('), mTxBody.indexOf('tx.delete(')].filter((n) => n >= 0)
);
const mLastReadIdx = mTxBody.lastIndexOf('tx.get(');
assert.ok(mLastReadIdx >= 0 && mFirstWriteIdx > mLastReadIdx, 'Merchant redeem transaction must execute ALL reads before ANY write!');
assert.ok(
  merchantRoutesSrc.includes('এই QR-এর মেয়াদ শেষ, ক্রেতাকে নতুন QR দেখাতে বলুন'),
  'Missing required Bangla QR expired error message'
);

// 17. Admin applications tab exposes Reset Owner PIN & Revoke All Sessions controls
const adminAppsSrc = fs.readFileSync(path.join(process.cwd(), 'src/components/admin/sponsorship/AdminSponsorApplicationsTab.tsx'), 'utf8');
assert.ok(adminAppsSrc.includes('/api/sponsorship/admin/reset-owner-pin'));
assert.ok(adminAppsSrc.includes('/api/sponsorship/admin/revoke-sessions'));
assert.ok(adminAppsSrc.includes('/api/sponsorship/admin/merchant-summary'));

// 18. Creative validation: MIME & max size with Bangla errors
assert.equal(validateCreativeFile({ type: 'image/jpeg', size: 1024 * 1024, name: 'a.jpg' }, 'banner').ok, true);
assert.equal(validateCreativeFile({ type: 'image/webp', size: 1500 * 1024, name: 'logo.webp' }, 'logo').ok, true);
const badMime = validateCreativeFile({ type: 'image/gif', size: 1000, name: 'anim.gif' }, 'banner');
assert.equal(badMime.ok, false);
if (!badMime.ok) assert.ok(badMime.messageBn.includes('JPG'));
const tooBigLogo = validateCreativeFile({ type: 'image/png', size: 3 * 1024 * 1024, name: 'big.png' }, 'logo');
assert.equal(tooBigLogo.ok, false);
if (!tooBigLogo.ok) assert.ok(tooBigLogo.messageBn.includes('2MB'));
const tooBigBanner = validateCreativeFile({ type: 'image/jpeg', size: 6 * 1024 * 1024, name: 'big.jpg' }, 'banner');
assert.equal(tooBigBanner.ok, false);
if (!tooBigBanner.ok) assert.ok(tooBigBanner.messageBn.includes('5MB'));

// 19. Creative migration & popup fallback (old live campaign unchanged; no popup -> banner fallback)
const legacyResolved = resolveCampaignCreatives({
  imageUrl: 'https://cdn.example.com/old-banner.jpg',
  logoUrl: 'https://cdn.example.com/old-logo.png'
});
assert.equal(legacyResolved.bannerImage, 'https://cdn.example.com/old-banner.jpg');
assert.equal(legacyResolved.effectivePopupImage, 'https://cdn.example.com/old-banner.jpg');
assert.equal(legacyResolved.popupUsesFallback, true);
assert.equal(legacyResolved.logoImage, 'https://cdn.example.com/old-logo.png');
assert.equal(legacyResolved.notificationThumbnail, 'https://cdn.example.com/old-logo.png');

const separateResolved = resolveCampaignCreatives({
  bannerImage: 'https://cdn.example.com/banner.jpg',
  popupImage: 'https://cdn.example.com/popup.jpg',
  logoImage: 'https://cdn.example.com/logo.png',
  galleryImages: ['g1', 'g2', 'g3', 'g4']
});
assert.equal(separateResolved.effectivePopupImage, 'https://cdn.example.com/popup.jpg');
assert.equal(separateResolved.popupUsesFallback, false);
assert.equal(separateResolved.galleryImages.length, 3, 'Gallery images must cap at 3');

// 20. Focal point clamping & safe image URL check
assert.deepEqual(sanitizeFocalPoint({ x: -10, y: 150 }), { x: 0, y: 100 });
assert.equal(focalPointToObjectPosition({ x: 30, y: 70 }), '30% 70%');
assert.equal(isValidSafeImageUrl('https://example.com/a.jpg'), true);
assert.equal(isValidSafeImageUrl('javascript:alert(1)'), false);

// 21. Server-side popup frequency rules: once/day, dismiss hides day, claim hides permanently
assert.equal(buildPopupSeenDocId('uid-1', 'sp-1'), 'uid-1__sp-1');
assert.equal(
  shouldShowPopupForCampaignState({
    enabled: true,
    isCheckoutOpen: false,
    alreadyClaimed: false,
    state: null,
    todayDateKey: '2026-12-22'
  }),
  true
);
assert.equal(
  shouldShowPopupForCampaignState({
    enabled: true,
    isCheckoutOpen: false,
    alreadyClaimed: false,
    state: { dismissedDateKey: '2026-12-22' },
    todayDateKey: '2026-12-22'
  }),
  false
);
assert.equal(
  shouldShowPopupForCampaignState({
    enabled: true,
    isCheckoutOpen: false,
    alreadyClaimed: false,
    state: { dismissedDateKey: '2026-12-21' },
    todayDateKey: '2026-12-22'
  }),
  true
);
assert.equal(
  shouldShowPopupForCampaignState({
    enabled: true,
    isCheckoutOpen: false,
    alreadyClaimed: true,
    state: { dismissedDateKey: '2026-12-20' },
    todayDateKey: '2026-12-22'
  }),
  false
);
assert.equal(
  shouldShowPopupForCampaignState({
    enabled: true,
    isCheckoutOpen: false,
    alreadyClaimed: false,
    state: { permanentlyHidden: true },
    todayDateKey: '2026-12-22'
  }),
  false
);

// 22. Deterministic merchant member doc ID & UI/security wiring audit
assert.equal(buildMerchantMemberDocId('sp-abc', 'uid-xyz'), 'sp-abc__uid-xyz');
const merchantExtSrc = fs.readFileSync(path.join(process.cwd(), 'server/merchantExtensionsRoutes.ts'), 'utf8');
assert.ok(merchantExtSrc.includes('user.emailVerified'), 'Invite acceptance must check emailVerified');
assert.ok(merchantExtSrc.includes('ALREADY_LINKED'), 'Must block second account claiming linked business');
assert.ok(adminAppsSrc.includes('/api/sponsorship/admin/linked-members'));
assert.ok(adminAppsSrc.includes('/api/sponsorship/admin/unlink-member'));
assert.ok(adminAppsSrc.includes('/api/sponsorship/admin/relink-owner'));

// 23. Logged-out token endpoints & safe field guarantees
const sponsorRoutesSrc = fs.readFileSync(path.join(process.cwd(), 'server/sponsorshipRoutes.ts'), 'utf8');
const merchantRoutesSrc2 = fs.readFileSync(path.join(process.cwd(), 'server/merchantRoutes.ts'), 'utf8');
assert.ok(sponsorRoutesSrc.includes("'/api/sponsorship/record/:token'"));
assert.ok(sponsorRoutesSrc.includes("notes: ''"), 'Public sponsor record must not expose internal admin notes');
assert.ok(sponsorRoutesSrc.includes("'/api/sponsorship/verify-campaign-info'"));
assert.ok(sponsorRoutesSrc.includes("'/api/sponsorship/verify-coupon'"));
assert.ok(merchantRoutesSrc2.includes("'/api/merchant/context/:campaignToken'"));
assert.ok(merchantRoutesSrc2.includes("matchedBySecretToken: result.matchedBy !== 'campaign_id_fallback'"), 'Public campaignId fallback must never leak secret recordToken');
assert.ok(merchantRoutesSrc2.includes('const fallbackCookieToken = extractMerchantRawToken(req);'), 'Unlinked Firebase account must not block a valid PIN cookie session');

console.log('ALL SPONSORSHIP, MERCHANT MODE, CREATIVES & LINKING TESTS PASSED (100%)');
