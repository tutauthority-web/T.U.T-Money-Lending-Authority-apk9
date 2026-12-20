import assert from "node:assert/strict";
import {
  buildPricingSnapshot,
  computeSubscriptionPricing,
  formatDiscountBadgeBn,
  formatOfferEndBn,
  resolveApplicableOffer,
  resolveExpectedPayableFromSnapshot,
  type PricingOfferLike
} from "../src/utils/subscriptionPricing";
import {
  DEFAULT_PROMO_SETTINGS,
  evaluateMemberPromos,
  type MemberPromoContext,
  type PromoOffer
} from "../src/utils/promoNotificationEngine";

const dhakaIso = (dateStr: string, hourDhaka: number, minute = 0): string => {
  const [y, m, d] = dateStr.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d, hourDhaka - 6, minute, 0)).toISOString();
};

const NOW_ACTIVE = dhakaIso("2026-12-20", 13, 0);
const NOW_AFTER_EXPIRY = dhakaIso("2027-01-01", 10, 0);

const yearEnd60All: PromoOffer = {
  id: "off_yearend_60",
  title: "Year End Offer",
  titleBn: "বর্ষশেষ অফার",
  discountPercent: 60,
  eligibleTiers: ["bronze", "silver"],
  appliesTo: "all",
  targetTier: "silver",
  startAt: dhakaIso("2026-12-15", 0, 0),
  endAt: dhakaIso("2026-12-31", 23, 59),
  active: true
};

// ---------------------------------------------------------------------------
// (a) 60% All Subscriptions offer active -> Silver ৳50->৳20, Gold ৳100->৳40
// ---------------------------------------------------------------------------
const silverActive = computeSubscriptionPricing({
  targetTier: "silver",
  memberTier: "bronze",
  offers: [yearEnd60All],
  durationMonths: 1,
  now: NOW_ACTIVE
});
const goldActive = computeSubscriptionPricing({
  targetTier: "gold",
  memberTier: "bronze",
  offers: [yearEnd60All],
  durationMonths: 1,
  now: NOW_ACTIVE
});

assert.equal(silverActive.basePrice, 50);
assert.equal(silverActive.payableAmount, 20);
assert.equal(silverActive.discountPercent, 60);
assert.equal(silverActive.discountAmount, 30);
assert.equal(silverActive.discountBadgeBn, "৬০% ছাড়");
assert.equal(silverActive.offerTitle, "বর্ষশেষ অফার");
assert.equal(silverActive.hasActiveOffer, true);
assert.ok(silverActive.offerEndBn.startsWith("শেষ "));

assert.equal(goldActive.basePrice, 100);
assert.equal(goldActive.payableAmount, 40);
assert.equal(goldActive.discountPercent, 60);
assert.equal(goldActive.discountAmount, 60);
assert.equal(goldActive.discountBadgeBn, "৬০% ছাড়");
assert.equal(goldActive.offerTitle, "বর্ষশেষ অফার");
assert.equal(goldActive.hasActiveOffer, true);
assert.equal(formatDiscountBadgeBn(60), "৬০% ছাড়");
assert.ok(formatOfferEndBn(yearEnd60All.endAt).includes("ডিসেম্বর"));
console.log(
  `PASS (a): Active 60% All offer -> Silver ৳${silverActive.basePrice}->৳${silverActive.payableAmount}, Gold ৳${goldActive.basePrice}->৳${goldActive.payableAmount}, badge="${silverActive.discountBadgeBn}", end="${silverActive.offerEndBn}"`
);

// ---------------------------------------------------------------------------
// (b) Checkout & billing breakdown match ৳20 / ৳40 (no hidden lateBuffer)
// ---------------------------------------------------------------------------
assert.equal(silverActive.lateBuffer, 0);
assert.equal(silverActive.basePrice - silverActive.discountAmount + silverActive.lateBuffer, silverActive.payableAmount);
assert.equal(silverActive.payableAmount, 20);
assert.equal(goldActive.lateBuffer, 0);
assert.equal(goldActive.basePrice - goldActive.discountAmount + goldActive.lateBuffer, goldActive.payableAmount);
assert.equal(goldActive.payableAmount, 40);
console.log("PASS (b): Checkout & billing breakdown match ৳20 / ৳40 with zero hidden surcharge");

// ---------------------------------------------------------------------------
// (c) Admin verification expects snapshotted ৳20 / ৳40 (not base price)
// ---------------------------------------------------------------------------
const silverSnap = buildPricingSnapshot(silverActive, NOW_ACTIVE);
const goldSnap = buildPricingSnapshot(goldActive, NOW_ACTIVE);
const verifySilver = resolveExpectedPayableFromSnapshot(
  {
    amount: 20,
    subscriptionTier: "silver",
    subscriptionMonths: 1,
    ...silverSnap
  },
  [yearEnd60All],
  "bronze",
  NOW_ACTIVE
);
const verifyGold = resolveExpectedPayableFromSnapshot(
  {
    amount: 40,
    subscriptionTier: "gold",
    subscriptionMonths: 1,
    ...goldSnap
  },
  [yearEnd60All],
  "bronze",
  NOW_ACTIVE
);
assert.equal(verifySilver.expectedPayable, 20);
assert.equal(verifySilver.basePrice, 50);
assert.equal(verifySilver.discountPercent, 60);
assert.equal(verifySilver.isUnderpaid, false);
assert.equal(verifySilver.honoredSnapshot, true);

assert.equal(verifyGold.expectedPayable, 40);
assert.equal(verifyGold.basePrice, 100);
assert.equal(verifyGold.discountPercent, 60);
assert.equal(verifyGold.isUnderpaid, false);
assert.equal(verifyGold.honoredSnapshot, true);

// Genuine underpayment IS flagged
const verifyUnderpaid = resolveExpectedPayableFromSnapshot(
  {
    amount: 15,
    subscriptionTier: "silver",
    subscriptionMonths: 1,
    ...silverSnap
  },
  [yearEnd60All],
  "bronze",
  NOW_ACTIVE
);
assert.equal(verifyUnderpaid.isUnderpaid, true);
assert.equal(verifyUnderpaid.delta, -5);
console.log("PASS (c): Admin verification expects snapshotted ৳20 / ৳40, approves exact payment, flags genuine underpayment");

// ---------------------------------------------------------------------------
// (d) Offer expired -> prices back to ৳50 / ৳100 everywhere, no strikethrough
// ---------------------------------------------------------------------------
const silverExpired = computeSubscriptionPricing({
  targetTier: "silver",
  memberTier: "bronze",
  offers: [yearEnd60All],
  durationMonths: 1,
  now: NOW_AFTER_EXPIRY
});
const goldExpired = computeSubscriptionPricing({
  targetTier: "gold",
  memberTier: "bronze",
  offers: [yearEnd60All],
  durationMonths: 1,
  now: NOW_AFTER_EXPIRY
});
assert.equal(silverExpired.payableAmount, 50);
assert.equal(silverExpired.hasActiveOffer, false);
assert.equal(silverExpired.discountAmount, 0);
assert.equal(silverExpired.discountBadgeBn, "");

assert.equal(goldExpired.payableAmount, 100);
assert.equal(goldExpired.hasActiveOffer, false);
assert.equal(goldExpired.discountAmount, 0);
assert.equal(goldExpired.discountBadgeBn, "");
console.log("PASS (d): Expired offer reverts automatically to Silver ৳50 / Gold ৳100 with zero discount");

// ---------------------------------------------------------------------------
// (e) Ineligible member sees normal price
// ---------------------------------------------------------------------------
const silverOnlyBronze: PromoOffer = {
  ...yearEnd60All,
  id: "off_bronze_only",
  eligibleTiers: ["bronze"],
  appliesTo: "all"
};
const ineligibleGoldMember = computeSubscriptionPricing({
  targetTier: "gold",
  memberTier: "gold",
  offers: [silverOnlyBronze],
  durationMonths: 1,
  now: NOW_ACTIVE
});
assert.equal(ineligibleGoldMember.payableAmount, 100);
assert.equal(ineligibleGoldMember.hasActiveOffer, false);
assert.equal(ineligibleGoldMember.discountPercent, 0);

const silverTierOnlyOffer: PricingOfferLike = {
  ...yearEnd60All,
  id: "off_silver_only",
  appliesTo: "silver",
  eligibleTiers: ["bronze"]
};
const goldUnderSilverOnly = computeSubscriptionPricing({
  targetTier: "gold",
  memberTier: "bronze",
  offers: [silverTierOnlyOffer],
  durationMonths: 1,
  now: NOW_ACTIVE
});
assert.equal(goldUnderSilverOnly.payableAmount, 100);
assert.equal(goldUnderSilverOnly.hasActiveOffer, false);
console.log("PASS (e): Ineligible member tier and non-matching appliesTo tier pay normal price");

// ---------------------------------------------------------------------------
// (f) Overlapping offers do NOT stack — single highest discount wins
// ---------------------------------------------------------------------------
const smallerOffer: PromoOffer = {
  id: "off_20",
  title: "Small 20% Offer",
  discountPercent: 20,
  eligibleTiers: ["bronze", "silver"],
  appliesTo: "all",
  startAt: dhakaIso("2026-12-10", 0, 0),
  endAt: dhakaIso("2026-12-28", 23, 59),
  active: true
};
const bestOffer = resolveApplicableOffer(
  [smallerOffer, yearEnd60All],
  "bronze",
  "silver",
  NOW_ACTIVE
);
assert.equal(bestOffer?.id, yearEnd60All.id);
const noStackSilver = computeSubscriptionPricing({
  targetTier: "silver",
  memberTier: "bronze",
  offers: [smallerOffer, yearEnd60All],
  durationMonths: 12, // 20% duration discount must NOT stack on top of 60% offer
  now: NOW_ACTIVE
});
assert.equal(noStackSilver.basePrice, 600);
assert.equal(noStackSilver.discountPercent, 60);
assert.equal(noStackSilver.payableAmount, 240);
console.log("PASS (f): Overlapping offers (20% + 60%) and duration (20%) never stack; single highest 60% wins");

// ---------------------------------------------------------------------------
// (g) Purchase started before expiry, verified after expiry -> honored!
// ---------------------------------------------------------------------------
const verifyAfterExpiry = resolveExpectedPayableFromSnapshot(
  {
    amount: 20,
    subscriptionTier: "silver",
    subscriptionMonths: 1,
    ...silverSnap
  },
  [yearEnd60All],
  "bronze",
  NOW_AFTER_EXPIRY
);
assert.equal(verifyAfterExpiry.expectedPayable, 20);
assert.equal(verifyAfterExpiry.isUnderpaid, false);
assert.equal(verifyAfterExpiry.honoredSnapshot, true);
assert.equal(verifyAfterExpiry.offerExpiredSinceSubmit, true);
console.log("PASS (g): Purchase started before expiry and verified after expiry is honored at ৳20");

// ---------------------------------------------------------------------------
// (h) Notification price === Premium page price === Checkout price
// ---------------------------------------------------------------------------
const memberCtx: MemberPromoContext = {
  uid: "mem_price_check",
  name: "Karim",
  tier: "bronze",
  createdAt: dhakaIso("2026-10-01", 10),
  lastActiveAt: dhakaIso("2026-12-19", 10),
  promoNotificationsEnabled: true,
  hasNotificationPermission: true
};
const promoDecisions = evaluateMemberPromos({
  member: memberCtx,
  offers: [yearEnd60All],
  settings: DEFAULT_PROMO_SETTINGS,
  sentLogs: [],
  now: NOW_ACTIVE
});
const purchasePromo = promoDecisions.find((d) => d.campaignId === "subscription_purchase")!;
const offerPromo = promoDecisions.find((d) => d.campaignId === "admin_offer")!;
assert.equal(purchasePromo.originalPrice, silverActive.basePrice);
assert.equal(purchasePromo.discountedPrice, silverActive.payableAmount);
assert.equal(offerPromo.originalPrice, silverActive.basePrice);
assert.equal(offerPromo.discountedPrice, silverActive.payableAmount);
assert.equal(purchasePromo.discountedPrice, 20);
assert.equal(offerPromo.discountedPrice, 20);
console.log("PASS (h): Notification price (৳20) === Premium page price (৳20) === Checkout price (৳20)");

console.log("\nALL SUBSCRIPTION PRICING TESTS (a)-(h) PASSED!");
