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
  buildSponsorOwnerShareMessage,
  buildSponsorRecordShareMessage,
  buildSponsorRecordUrl
} from '../src/utils/sponsorshipShare';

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

console.log('ALL SPONSORSHIP SYSTEM TESTS PASSED (100%)');
