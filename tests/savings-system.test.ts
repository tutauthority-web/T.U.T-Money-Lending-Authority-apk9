import assert from "node:assert/strict";
import {
  evaluateSavingsPlanState,
  getMinWeeklyAmountForPlan,
  isEligibleForFirstSavingsPlan,
  resolveRewardBracket
} from "../src/utils/savingsEngine";
import { formatSavingsError } from "../src/services/savingsService";
import type { SavingsInstallment, SavingsPlan } from "../src/types/savings";

// ---------------------------------------------------------------------------
// Helpers mirroring firestore.rules validators
// ---------------------------------------------------------------------------
const isNumeric = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const safeDeposit = (data: Record<string, any>): number =>
  "totalDeposit" in data && isNumeric(data.totalDeposit) ? data.totalDeposit : 0;
const approxEq = (a: unknown, b: unknown): boolean =>
  isNumeric(a) && isNumeric(b) && a - b < 0.01 && b - a < 0.01;

const isValidUserMirror = (data: Record<string, any>): boolean => {
  const nullableStrMax = (k: string, max: number) =>
    !(k in data) || data[k] === null || (typeof data[k] === "string" && data[k].length <= max);
  const nullableNum = (k: string) => !(k in data) || data[k] === null || isNumeric(data[k]);
  const nullableBool = (k: string) => !(k in data) || data[k] === null || typeof data[k] === "boolean";
  const nullableStr = (k: string) => !(k in data) || data[k] === null || typeof data[k] === "string";

  return (
    nullableStrMax("name", 160) &&
    (!( "uid" in data) || (typeof data.uid === "string" && data.uid.length <= 128)) &&
    nullableStrMax("phone", 40) &&
    nullableStrMax("nid", 50) &&
    nullableStrMax("address", 500) &&
    nullableStrMax("memberId", 80) &&
    nullableNum("totalLoan") &&
    nullableNum("totalDeposit") &&
    nullableNum("remainingDebt") &&
    nullableNum("totalRepaid") &&
    nullableBool("emailNotificationsEnabled") &&
    nullableBool("promoNotificationsEnabled") &&
    nullableStrMax("email", 160) &&
    nullableStr("facebook") &&
    nullableStr("whatsapp") &&
    nullableStr("dob") &&
    nullableStr("nomineeName") &&
    nullableNum("borrowingLimit") &&
    nullableBool("hasUsedFirstSavingsPlanBenefit") &&
    nullableNum("savingsLimitBonusAmount") &&
    nullableNum("savingsDiscountPercent")
  );
};

// ---------------------------------------------------------------------------
// 1. First-plan eligibility (cancelled plans must not lock out members)
// ---------------------------------------------------------------------------
assert.equal(isEligibleForFirstSavingsPlan(false, []), true);
assert.equal(isEligibleForFirstSavingsPlan(undefined, []), true);
assert.equal(isEligibleForFirstSavingsPlan(null, [{ status: "cancelled" }]), true);
assert.equal(
  isEligibleForFirstSavingsPlan(false, [{ status: "cancelled" }, { status: "cancelled" }]),
  true
);
assert.equal(isEligibleForFirstSavingsPlan(false, [{ status: "active" }]), false);
assert.equal(isEligibleForFirstSavingsPlan(false, [{ status: "pending_first_deposit" }]), false);
assert.equal(isEligibleForFirstSavingsPlan(false, [{ status: "completed" }]), false);
assert.equal(isEligibleForFirstSavingsPlan(true, [{ status: "cancelled" }]), false);

// ---------------------------------------------------------------------------
// 2. Reward brackets & minimum weekly amounts (including round-down rules)
// ---------------------------------------------------------------------------
assert.equal(resolveRewardBracket(4).tier, "silver");
assert.equal(resolveRewardBracket(4).tierDays, 15);
assert.equal(resolveRewardBracket(5).bracketWeeks, 4);
assert.equal(resolveRewardBracket(6).tier, "silver");
assert.equal(resolveRewardBracket(6).tierDays, 30);
assert.equal(resolveRewardBracket(8).optionType, "or_choice");
assert.equal(resolveRewardBracket(10).tier, "gold");
assert.equal(resolveRewardBracket(10).tierDays, 15);
assert.equal(resolveRewardBracket(12).tier, "gold");
assert.equal(resolveRewardBracket(12).tierDays, 30);
assert.equal(resolveRewardBracket(15).optionType, "or_choice");
assert.equal(resolveRewardBracket(20).optionType, "both");
assert.equal(resolveRewardBracket(24).optionType, "or_choice");
assert.equal(resolveRewardBracket(26).optionType, "both");
assert.equal(resolveRewardBracket(26).completionCertificate, true);

assert.equal(getMinWeeklyAmountForPlan(4, true), 1);
assert.equal(getMinWeeklyAmountForPlan(26, true), 1);
assert.equal(getMinWeeklyAmountForPlan(4, false), 10);
assert.equal(getMinWeeklyAmountForPlan(12, false), 20);
assert.equal(getMinWeeklyAmountForPlan(24, false), 40);
assert.equal(getMinWeeklyAmountForPlan(26, false), 50);

// ---------------------------------------------------------------------------
// 3. Error formatter covers permission, auth, network, sync, and fallback
// ---------------------------------------------------------------------------
assert.match(
  formatSavingsError(Object.assign(new Error("Missing or insufficient permissions."), { code: "permission-denied" })),
  /permission-denied/
);
assert.match(
  formatSavingsError(Object.assign(new Error("Unauth"), { code: "unauthenticated" })),
  /লগইন সেশন/
);
assert.match(
  formatSavingsError(Object.assign(new Error("offline"), { code: "unavailable" })),
  /ইন্টারনেট/
);
assert.match(
  formatSavingsError(Object.assign(new Error("contention"), { code: "failed-precondition" })),
  /সিঙ্ক/
);
assert.equal(formatSavingsError(new Error("Minimum weekly amount is ৳10.")), "Minimum weekly amount is ৳10.");
assert.equal(formatSavingsError(new Error("x".repeat(300)), "Fallback"), "Fallback");

// ---------------------------------------------------------------------------
// 4. Rules mirrors: legacy null profile fields & float drift tolerance
// ---------------------------------------------------------------------------
const legacyProfile: Record<string, any> = {
  uid: "user_123",
  name: "Member Name That Is Extra Long ".repeat(4).slice(0, 145),
  email: `${"a".repeat(95)}@example.com`,
  phone: "+8801712345678",
  memberId: "TUT-LEGACY-MEMBER-ID-EXTENDED-000123",
  totalDeposit: 100.3,
  totalLoan: null,
  remainingDebt: null,
  totalRepaid: null,
  facebook: null,
  whatsapp: null,
  dob: null,
  nomineeName: null,
  emailNotificationsEnabled: null,
  borrowingLimit: null,
  hasUsedFirstSavingsPlanBenefit: null,
  savingsLimitBonusAmount: null,
  savingsDiscountPercent: null
};
assert.equal(isValidUserMirror(legacyProfile), true);

const afterDebit = Math.round((safeDeposit(legacyProfile) - 50) * 100) / 100;
assert.equal(afterDebit, 50.3);
assert.equal(approxEq(afterDebit, safeDeposit(legacyProfile) - 50), true);
assert.equal(approxEq(50.3, 50.300000000000004), true);
assert.equal(approxEq(50.3, 50.35), false);
assert.equal(safeDeposit({ uid: "no_deposit_field" }), 0);

// ---------------------------------------------------------------------------
// 5. Plan evaluation for Account Balance, external pending, and withdrawal modes
// ---------------------------------------------------------------------------
const makePlan = (overrides: Partial<SavingsPlan> = {}): SavingsPlan => ({
  id: "sav_test_1",
  userId: "user_123",
  userName: "Tariq",
  userEmail: "tariq@example.com",
  memberId: "TUT-01",
  goalType: "eid",
  title: "Eid Fund",
  iconKey: "moon",
  weeklyAmount: 50,
  durationWeeks: 12,
  targetAmount: 600,
  installmentWeekday: 5,
  withdrawalMode: "goal_lock",
  status: "active",
  isFirstPlan: true,
  savedAmount: 100,
  releasedAmount: 0,
  confirmedInstallmentsCount: 2,
  extraDepositsTotal: 0,
  pauseWeeksUsed: 0,
  maxPauseWeeks: 4,
  pausedUntil: null,
  pausedAt: null,
  missedShiftCount: 0,
  consecutiveMissedCount: 0,
  currentStreak: 2,
  longestStreak: 2,
  startDateIso: "2026-12-01T00:00:00.000Z",
  originalEndDateIso: "2027-02-16T00:00:00.000Z",
  currentEndDateIso: "2027-02-16T00:00:00.000Z",
  completedAtIso: null,
  autoMoveAtIso: null,
  fundsMovedToFlexible: false,
  fundsMovedAtIso: null,
  cancelledAtIso: null,
  emergencyUnlockUsed: false,
  rewardStatus: "pending_verification",
  rewardBracketWeeks: 12,
  rewardTier: "gold",
  rewardTierDays: 30,
  rewardChoiceType: "single",
  rewardChoiceSelected: "none",
  rewardLimitAmount: 0,
  rewardDiscountPercent: 20,
  rewardCompletionCertificate: false,
  rewardActivatedAtIso: null,
  rewardSuspendedReason: null,
  lastInstallmentPaidAtIso: "2026-12-08T00:00:00.000Z",
  idempotencyKey: "plan_sav_test_1",
  createdAt: "2026-12-01T00:00:00.000Z",
  updatedAt: "2026-12-08T00:00:00.000Z",
  ...overrides
});

const insts: SavingsInstallment[] = [
  {
    id: "i1",
    planId: "sav_test_1",
    userId: "user_123",
    weekIndex: 1,
    kind: "installment",
    amount: 50,
    method: "Account Balance",
    idempotencyKey: "k1",
    status: "confirmed",
    createdAt: "2026-12-01T00:00:00.000Z"
  },
  {
    id: "i2",
    planId: "sav_test_1",
    userId: "user_123",
    weekIndex: 2,
    kind: "installment",
    amount: 50,
    method: "Bkash",
    idempotencyKey: "k2",
    status: "confirmed",
    createdAt: "2026-12-08T00:00:00.000Z"
  },
  {
    id: "i3",
    planId: "sav_test_1",
    userId: "user_123",
    weekIndex: 3,
    kind: "installment",
    amount: 50,
    method: "Cash",
    idempotencyKey: "k3",
    status: "pending",
    createdAt: "2026-12-15T00:00:00.000Z"
  }
];

const evalActive = evaluateSavingsPlanState(makePlan(), insts, new Date("2026-12-16T00:00:00.000Z"));
assert.equal(evalActive.savedAmount, 100);
assert.equal(evalActive.pendingAmount, 50);
assert.equal(evalActive.weeksCovered, 2);
assert.equal(evalActive.remainingAmount, 500);
assert.equal(evalActive.currentStreak, 2);

const evalGoalLocked = evaluateSavingsPlanState(
  makePlan({ withdrawalMode: "goal_lock" }),
  insts,
  new Date("2027-03-01T00:00:00.000Z")
);
assert.equal(evalGoalLocked.canReleaseFunds, false);

const evalDateLockedIncomplete = evaluateSavingsPlanState(
  makePlan({ withdrawalMode: "date_unlock", currentEndDateIso: "2026-12-10T00:00:00.000Z" }),
  insts,
  new Date("2026-12-16T00:00:00.000Z")
);
assert.equal(evalDateLockedIncomplete.canReleaseFunds, false);

const evalDateUnlockedComplete = evaluateSavingsPlanState(
  makePlan({
    withdrawalMode: "date_unlock",
    startDateIso: "2026-09-01T00:00:00.000Z",
    originalEndDateIso: "2026-11-17T00:00:00.000Z",
    currentEndDateIso: "2026-11-17T00:00:00.000Z",
    savedAmount: 600
  }),
  [],
  new Date("2026-12-16T00:00:00.000Z")
);
assert.equal(evalDateUnlockedComplete.canReleaseFunds, true);

const evalFlex = evaluateSavingsPlanState(
  makePlan({ withdrawalMode: "flexible_goal" }),
  insts,
  new Date("2026-12-16T00:00:00.000Z")
);
assert.equal(evalFlex.canReleaseFunds, true);

console.log("savings-system tests passed!");
