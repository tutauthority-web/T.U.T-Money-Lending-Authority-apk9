import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  DEFAULT_PROMO_SETTINGS,
  TIER_PRICING,
  checkPromoAntiSpam,
  classifySubscriptionSegment,
  evaluateMemberPromos,
  getDhakaDateKey,
  isDhakaQuietHours,
  sanitizePromoUrl,
  type MemberPromoContext,
  type PromoOffer,
  type PromoSentLogEntry
} from "../src/utils/promoNotificationEngine";

// Helper: construct an Asia/Dhaka timestamp cleanly from UTC
const dhakaIso = (dateStr: string, hourDhaka: number, minute = 0): string => {
  const [y, m, d] = dateStr.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d, hourDhaka - 6, minute, 0)).toISOString();
};

const NOW_DAYTIME = dhakaIso("2026-12-20", 13, 0); // 1:00 PM Asia/Dhaka
const NOW_QUIET = dhakaIso("2026-12-20", 23, 30);  // 11:30 PM Asia/Dhaka
const NOW_MORNING_QUIET = dhakaIso("2026-12-20", 6, 15); // 6:15 AM Asia/Dhaka

const baseMember = (overrides: Partial<MemberPromoContext> = {}): MemberPromoContext => ({
  uid: "mem_1",
  name: "Rafiq Hasan",
  tier: "bronze",
  activeLoanAmount: 0,
  creditScorePercent: 50,
  repaidLoansCount: 0,
  hasOverdueLoan: false,
  flexibleBalance: 0,
  hasActiveSavingsPlan: false,
  createdAt: dhakaIso("2026-10-01", 10),
  lastActiveAt: dhakaIso("2026-12-19", 10),
  promoNotificationsEnabled: true,
  hasNotificationPermission: true,
  ...overrides
});

// ---------------------------------------------------------------------------
// (a) Bronze in every segment + no-segment fallback all receive correct promo w/ real numbers
// ---------------------------------------------------------------------------
const segCases: Array<{ name: string; member: MemberPromoContext; expectedSeg: string }> = [
  {
    name: "near_limit",
    member: baseMember({ uid: "u_near", activeLoanAmount: 420 }),
    expectedSeg: "near_limit"
  },
  {
    name: "good_repayment",
    member: baseMember({ uid: "u_good", repaidLoansCount: 2, creditScorePercent: 86 }),
    expectedSeg: "good_repayment"
  },
  {
    name: "depositor_saver",
    member: baseMember({ uid: "u_save", flexibleBalance: 300, hasActiveSavingsPlan: true }),
    expectedSeg: "depositor_saver"
  },
  {
    name: "new_member_day2",
    member: baseMember({ uid: "u_new2", createdAt: dhakaIso("2026-12-18", 12) }),
    expectedSeg: "new_member"
  },
  {
    name: "new_member_day7",
    member: baseMember({ uid: "u_new7", createdAt: dhakaIso("2026-12-13", 12) }),
    expectedSeg: "new_member"
  },
  {
    name: "dormant_21d",
    member: baseMember({ uid: "u_dorm", lastActiveAt: dhakaIso("2026-11-25", 10) }),
    expectedSeg: "dormant"
  },
  {
    name: "general_fallback",
    member: baseMember({ uid: "u_gen" }),
    expectedSeg: "general"
  }
];

for (const sc of segCases) {
  const seg = classifySubscriptionSegment(sc.member, NOW_DAYTIME);
  assert.equal(seg, sc.expectedSeg, `(a) segment mismatch for ${sc.name}`);
  const decisions = evaluateMemberPromos({
    member: sc.member,
    offers: [],
    settings: DEFAULT_PROMO_SETTINGS,
    sentLogs: [],
    now: NOW_DAYTIME
  });
  const purchase = decisions.find((d) => d.campaignId === "subscription_purchase");
  assert.ok(purchase, `(a) missing subscription_purchase for ${sc.name}`);
  assert.equal(purchase!.originalPrice, TIER_PRICING.silver.monthly, "(a) must use real Silver price");
  assert.equal(purchase!.discountedPrice, TIER_PRICING.silver.monthly, "(a) no fake discount");
  assert.ok(purchase!.body.includes("50") || purchase!.body.includes("1500"), `(a) real numbers missing for ${sc.name}`);
  assert.equal(purchase!.targetUrl, "/?tab=subscription&tier=silver", "(a) deep-link must preselect Silver");
  assert.equal(purchase!.bannerUrl, "/assets/promo/subscription.jpg", "(a) subscription banner");
}
// Variant rotation check: next send must not duplicate variant index
const firstPick = evaluateMemberPromos({
  member: baseMember({ uid: "u_rot" }),
  offers: [],
  settings: DEFAULT_PROMO_SETTINGS,
  sentLogs: [],
  now: NOW_DAYTIME
}).find((d) => d.campaignId === "subscription_purchase")!;
const secondPick = evaluateMemberPromos({
  member: baseMember({ uid: "u_rot" }),
  offers: [],
  settings: DEFAULT_PROMO_SETTINGS,
  sentLogs: [
    {
      id: "subscription_purchase__u_rot__2026-12-19",
      dedupeKey: "subscription_purchase__u_rot__2026-12-19",
      campaignId: "subscription_purchase",
      segmentId: "general",
      userId: "u_rot",
      dateKey: "2026-12-19",
      variantIndex: firstPick.variantIndex,
      title: firstPick.title,
      body: firstPick.body,
      targetUrl: firstPick.targetUrl,
      sentAt: dhakaIso("2026-12-19", 13),
      status: "sent"
    }
  ],
  now: NOW_DAYTIME
}).find((d) => d.campaignId === "subscription_purchase")!;
assert.notEqual(secondPick.variantIndex, firstPick.variantIndex, "(a) copy variant must rotate");
console.log("PASS (a): All 6 Bronze segments + general fallback + real pricing + variant rotation");

// ---------------------------------------------------------------------------
// (b) Expiry at 3, 1, 0 days deep-links directly to Premium with tier pre-selected
// ---------------------------------------------------------------------------
for (const dLeft of [3, 1, 0]) {
  const expDate = dhakaIso(`2026-12-${20 + dLeft}`, 18);
  const res = evaluateMemberPromos({
    member: baseMember({ uid: `u_exp_${dLeft}`, tier: "silver", subscriptionExpiresAt: expDate }),
    offers: [],
    settings: DEFAULT_PROMO_SETTINGS,
    sentLogs: [],
    now: NOW_DAYTIME
  });
  const exp = res.find((r) => r.campaignId === "expiry_renewal");
  assert.ok(exp, `(b) missing expiry reminder for ${dLeft}d left`);
  assert.equal(exp!.segmentId, `expiry_${dLeft}d`);
  assert.equal(exp!.targetUrl, "/?tab=subscription&tier=silver&renew=1");
  assert.equal(exp!.bannerUrl, "/assets/promo/expiry.jpg");
}
// Renewed member (20 days left) gets NO expiry reminder
const renewedRes = evaluateMemberPromos({
  member: baseMember({ uid: "u_renewed", tier: "silver", subscriptionExpiresAt: dhakaIso("2027-01-10", 12) }),
  offers: [],
  settings: DEFAULT_PROMO_SETTINGS,
  sentLogs: [],
  now: NOW_DAYTIME
});
assert.equal(renewedRes.some((r) => r.campaignId === "expiry_renewal"), false, "(b) renewed member must stop receiving expiry promo");
console.log("PASS (b): Expiry at 3/1/0 days deep-links to Premium & stops after renewal");

// ---------------------------------------------------------------------------
// (c) Daily (1/day) and weekly (3/week) caps & dedupe shared across ALL promo types
// ---------------------------------------------------------------------------
const todayKey = getDhakaDateKey(NOW_DAYTIME);
const dailyLog: PromoSentLogEntry = {
  id: `deposit_reminder__u_cap__${todayKey}`,
  dedupeKey: `deposit_reminder__u_cap__${todayKey}`,
  campaignId: "deposit_reminder",
  segmentId: "deposit_low",
  userId: "u_cap",
  dateKey: todayKey,
  variantIndex: 0,
  title: "t",
  body: "b",
  targetUrl: "/?action=deposit",
  sentAt: dhakaIso("2026-12-20", 9),
  status: "sent"
};
const dailyCheck = checkPromoAntiSpam({
  member: baseMember({ uid: "u_cap" }),
  campaignId: "subscription_purchase",
  segmentId: "general",
  dedupeKey: `subscription_purchase__u_cap__${todayKey}`,
  sentLogs: [dailyLog],
  settings: DEFAULT_PROMO_SETTINGS,
  now: NOW_DAYTIME
});
assert.equal(dailyCheck.allowed, false);
assert.equal(dailyCheck.reason, "daily_cap", "(c) daily cap must block across different promo types");

const dedupeCheck = checkPromoAntiSpam({
  member: baseMember({ uid: "u_cap" }),
  campaignId: "deposit_reminder",
  segmentId: "deposit_low",
  dedupeKey: dailyLog.dedupeKey,
  sentLogs: [dailyLog],
  settings: { ...DEFAULT_PROMO_SETTINGS, maxPerDay: 5 },
  now: NOW_DAYTIME
});
assert.equal(dedupeCheck.allowed, false);
assert.equal(dedupeCheck.reason, "dedupe", "(c) dedupe key must block duplicate send");

const weeklyLogs: PromoSentLogEntry[] = [1, 2, 4].map((ago) => ({
  id: `c__u_wk__2026-12-${20 - ago}`,
  dedupeKey: `c__u_wk__2026-12-${20 - ago}`,
  campaignId: ago === 1 ? "deposit_reminder" : ago === 2 ? "savings_installment" : "subscription_purchase",
  segmentId: "general",
  userId: "u_wk",
  dateKey: `2026-12-${20 - ago}`,
  variantIndex: 0,
  title: "t",
  body: "b",
  targetUrl: "/?tab=subscription",
  sentAt: dhakaIso(`2026-12-${20 - ago}`, 12),
  status: "sent"
}));
const weeklyCheck = checkPromoAntiSpam({
  member: baseMember({ uid: "u_wk" }),
  campaignId: "admin_offer",
  segmentId: "offer_active",
  dedupeKey: `admin_offer__u_wk__${todayKey}`,
  sentLogs: weeklyLogs,
  settings: DEFAULT_PROMO_SETTINGS,
  now: NOW_DAYTIME
});
assert.equal(weeklyCheck.allowed, false);
assert.equal(weeklyCheck.reason, "weekly_cap", "(c) weekly cap of 3 across all promo types combined");
console.log("PASS (c): Daily cap (1/day), weekly cap (3/week), and dedupe block extras across all promo types");

// ---------------------------------------------------------------------------
// (d) Quiet hours (10 PM – 8 AM Asia/Dhaka) block promos, NEVER transactional
// ---------------------------------------------------------------------------
assert.equal(isDhakaQuietHours(NOW_QUIET), true);
assert.equal(isDhakaQuietHours(NOW_MORNING_QUIET), true);
assert.equal(isDhakaQuietHours(NOW_DAYTIME), false);

const quietPromo = checkPromoAntiSpam({
  member: baseMember({ uid: "u_q" }),
  campaignId: "subscription_purchase",
  segmentId: "general",
  dedupeKey: `subscription_purchase__u_q__${todayKey}`,
  sentLogs: [],
  settings: DEFAULT_PROMO_SETTINGS,
  now: NOW_QUIET
});
assert.equal(quietPromo.allowed, false);
assert.equal(quietPromo.reason, "quiet_hours");
assert.ok(quietPromo.deferUntil, "(d) must defer to Dhaka morning");

const quietTx = checkPromoAntiSpam({
  member: baseMember({ uid: "u_q", promoNotificationsEnabled: false }),
  campaignId: "subscription_purchase",
  segmentId: "general",
  dedupeKey: "tx_loan_123",
  sentLogs: [dailyLog],
  settings: DEFAULT_PROMO_SETTINGS,
  now: NOW_QUIET,
  isTransactional: true
});
assert.equal(quietTx.allowed, true, "(d) transactional must bypass quiet hours, caps, and opt-out");
console.log("PASS (d): Quiet hours block promos & defer to morning; transactional exempt");

// ---------------------------------------------------------------------------
// (e) Purchased member stops receiving purchase promo immediately
// ---------------------------------------------------------------------------
const paidMember = baseMember({
  uid: "u_paid",
  tier: "silver",
  subscriptionExpiresAt: dhakaIso("2027-01-19", 12)
});
const paidDecisions = evaluateMemberPromos({
  member: paidMember,
  offers: [],
  settings: DEFAULT_PROMO_SETTINGS,
  sentLogs: [],
  now: NOW_DAYTIME
});
assert.equal(
  paidDecisions.some((d) => d.campaignId === "subscription_purchase"),
  false,
  "(e) active paid member must not get purchase promo"
);
console.log("PASS (e): Purchased member stops receiving purchase promo");

// ---------------------------------------------------------------------------
// (f) Gold member gets NO Silver promo; overdue member gets NO bigger-limit pitch
// ---------------------------------------------------------------------------
const activeOfferAll: PromoOffer = {
  id: "off_all",
  title: "Winter Offer",
  discountPercent: 20,
  eligibleTiers: ["bronze", "silver", "gold"],
  targetTier: "silver",
  startAt: dhakaIso("2026-12-19", 0),
  endAt: dhakaIso("2026-12-25", 23),
  active: true
};
const goldDecisions = evaluateMemberPromos({
  member: baseMember({ uid: "u_gold", tier: "gold", subscriptionExpiresAt: dhakaIso("2027-01-19", 12) }),
  offers: [activeOfferAll],
  settings: DEFAULT_PROMO_SETTINGS,
  sentLogs: [],
  now: NOW_DAYTIME
});
assert.ok(
  goldDecisions.every((d) => d.tierPromoted !== "silver"),
  "(f) Gold member must NEVER be promoted Silver"
);

const overdueDecisions = evaluateMemberPromos({
  member: baseMember({ uid: "u_od", activeLoanAmount: 450, hasOverdueLoan: true }),
  offers: [],
  settings: DEFAULT_PROMO_SETTINGS,
  sentLogs: [],
  now: NOW_DAYTIME
});
const overduePurchase = overdueDecisions.find((d) => d.campaignId === "subscription_purchase");
assert.ok(overduePurchase, "(f) overdue Bronze still receives general benefit card");
assert.equal(overduePurchase!.segmentId, "general");
assert.equal(overduePurchase!.body.includes("1500"), false, "(f) overdue member must NOT get bigger-limit pitch");
console.log("PASS (f): Gold gets no Silver promo; overdue gets no bigger-limit pitch");

// ---------------------------------------------------------------------------
// (g) Admin offer sends ONLY while active with honest real deadline
// ---------------------------------------------------------------------------
const expiredOffer: PromoOffer = {
  id: "off_exp",
  title: "Old Offer",
  discountPercent: 30,
  eligibleTiers: ["bronze"],
  targetTier: "silver",
  startAt: dhakaIso("2026-12-01", 0),
  endAt: dhakaIso("2026-12-10", 23),
  active: true
};
const withExpiredOffer = evaluateMemberPromos({
  member: baseMember({ uid: "u_off1" }),
  offers: [expiredOffer],
  settings: DEFAULT_PROMO_SETTINGS,
  sentLogs: [],
  now: NOW_DAYTIME
});
assert.equal(withExpiredOffer.some((d) => d.campaignId === "admin_offer"), false, "(g) expired offer must auto-stop");

const withLiveOffer = evaluateMemberPromos({
  member: baseMember({ uid: "u_off2" }),
  offers: [activeOfferAll],
  settings: DEFAULT_PROMO_SETTINGS,
  sentLogs: [],
  now: NOW_DAYTIME
});
const offerDecision = withLiveOffer.find((d) => d.campaignId === "admin_offer");
assert.ok(offerDecision, "(g) live offer must trigger");
assert.equal(offerDecision!.originalPrice, 50);
assert.equal(offerDecision!.discountedPrice, 40);
assert.ok(offerDecision!.offerEndAt === activeOfferAll.endAt, "(g) real offerEndAt preserved");
assert.ok(offerDecision!.body.includes("অফার শেষ:"), "(g) honest Bangla deadline rendered");
console.log("PASS (g): Admin offer sends only while active with honest price & deadline");

// ---------------------------------------------------------------------------
// (h) Opt-out stops promos only (not transactional)
// ---------------------------------------------------------------------------
const optedOutPromo = checkPromoAntiSpam({
  member: baseMember({ uid: "u_out", promoNotificationsEnabled: false }),
  campaignId: "admin_offer",
  segmentId: "offer_active",
  dedupeKey: `admin_offer__u_out__${todayKey}`,
  sentLogs: [],
  settings: DEFAULT_PROMO_SETTINGS,
  now: NOW_DAYTIME
});
assert.equal(optedOutPromo.allowed, false);
assert.equal(optedOutPromo.reason, "opt_out");

const optedOutTx = checkPromoAntiSpam({
  member: baseMember({ uid: "u_out", promoNotificationsEnabled: false }),
  campaignId: "admin_offer",
  segmentId: "offer_active",
  dedupeKey: "tx_repay_99",
  sentLogs: [],
  settings: DEFAULT_PROMO_SETTINGS,
  now: NOW_DAYTIME,
  isTransactional: true
});
assert.equal(optedOutTx.allowed, true);
console.log("PASS (h): Opt-out blocks promos only; transactional still passes");

// ---------------------------------------------------------------------------
// (i) Existing SW & transactional push compatibility + banners + safe URL check
// ---------------------------------------------------------------------------
const swSource = fs.readFileSync(path.join(process.cwd(), "public/firebase-messaging-sw.js"), "utf8");
assert.ok(swSource.includes("onBackgroundMessage"), "(i) SW keeps FCM background handler");
assert.ok(swSource.includes("rememberSwPushTag"), "(i) SW keeps push deduplication");
assert.ok(swSource.includes("view_memo") && swSource.includes("open_vault"), "(i) SW keeps transactional loan actions");
assert.ok(swSource.includes("safeImage"), "(i) SW adds safe optional banner image");
assert.ok(swSource.includes("dismiss_later"), "(i) SW handles dismiss_later cleanly");

for (const name of ["subscription", "expiry", "discount", "deposit", "savings"]) {
  const bannerPath = path.join(process.cwd(), "public/assets/promo", `${name}.jpg`);
  assert.ok(fs.existsSync(bannerPath), `(i) banner missing: ${bannerPath}`);
}
assert.equal(sanitizePromoUrl("https://evil.com/phish"), "/?tab=subscription");
assert.equal(sanitizePromoUrl("//evil.com/x"), "/?tab=subscription");
assert.equal(sanitizePromoUrl("/?tab=subscription&tier=silver"), "/?tab=subscription&tier=silver");

// Deposit & savings reminder checks
const depositedToday = evaluateMemberPromos({
  member: baseMember({ uid: "u_deptoday", flexibleBalance: 10, lastDepositAt: NOW_DAYTIME }),
  offers: [],
  settings: DEFAULT_PROMO_SETTINGS,
  sentLogs: [],
  now: NOW_DAYTIME
});
assert.equal(depositedToday.some((d) => d.campaignId === "deposit_reminder"), false, "never remind if deposited today");

const savingsTomorrow = evaluateMemberPromos({
  member: baseMember({
    uid: "u_savtom",
    hasActiveSavingsPlan: true,
    nextSavingsDueDate: dhakaIso("2026-12-21", 10),
    nextSavingsPlanId: "plan_1",
    nextSavingsPlanName: "Eid Gift",
    nextSavingsAmount: 50
  }),
  offers: [],
  settings: DEFAULT_PROMO_SETTINGS,
  sentLogs: [],
  now: NOW_DAYTIME
});
const savDec = savingsTomorrow.find((d) => d.campaignId === "savings_installment");
assert.ok(savDec, "savings installment due tomorrow must trigger");
assert.equal(savDec!.targetUrl, "/?action=view_savings&planId=plan_1");
console.log("PASS (i): Existing SW preserved, no duplicate logic, all 5 banners present, URLs sanitized");

console.log("\nALL PROMOTIONAL NOTIFICATION TESTS (a)-(i) PASSED!");
