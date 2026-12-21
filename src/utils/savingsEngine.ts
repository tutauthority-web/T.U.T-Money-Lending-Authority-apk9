import type {
  ComputedPlanEvaluation,
  ComputedTimelineWeek,
  RewardChoiceSelection,
  SavingsInstallment,
  SavingsPlan,
  SavingsRewardBracket,
  SuggestedGoalTemplate,
  WithdrawalMode
} from '../types/savings';

export const MAX_ACTIVE_SAVINGS_PLANS = 2;
export const MIN_SAVINGS_DURATION_WEEKS = 4;
export const MAX_PAUSE_WEEKS_PER_PLAN = 4;
export const GRACE_DAYS_AFTER_DUE = 2;
export const AUTO_MOVE_COMPLETED_DAYS = 7;
export const EMERGENCY_OTP_TTL_MS = 10 * 60 * 1000;
export const EMERGENCY_MAX_WRONG_ATTEMPTS = 3;
export const SHARIAH_REWARD_DISCLAIMER =
  'Reward is a loyalty benefit, never cash and never interest.';

export const WEEKDAY_NAMES = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday'
] as const;

export const QUICK_WEEKLY_AMOUNTS = [10, 20, 30, 50, 100] as const;
export const QUICK_DURATION_WEEKS = [4, 6, 8, 10, 12, 15, 20, 24] as const;

export const OWNER_WHATSAPP_NUMBER = '8801713710607';

/**
 * Exact Shariah-compliant loyalty reward brackets.
 * Unmatched durations always round DOWN to the lower bracket (e.g. 5w->4w, 11w->10w, 18w->15w, 22w->20w).
 */
export const SAVINGS_REWARD_BRACKETS: readonly SavingsRewardBracket[] = [
  {
    bracketWeeks: 25,
    label: '>24 weeks',
    tier: 'gold',
    tierDays: 30,
    limitIncreaseAmount: 500,
    limitIncreaseDays: 30,
    discountPercent: 50,
    discountExpiryDays: 60,
    optionType: 'both',
    completionCertificate: true,
    minWeeklySecondPlan: 50,
    summaryText: 'Gold 30d + ৳500 borrow limit (30d) AND 50% sub discount + Certificate'
  },
  {
    bracketWeeks: 24,
    label: '24 weeks',
    tier: 'gold',
    tierDays: 30,
    limitIncreaseAmount: 500,
    limitIncreaseDays: 30,
    discountPercent: 50,
    discountExpiryDays: 60,
    optionType: 'or_choice',
    completionCertificate: false,
    minWeeklySecondPlan: 40,
    summaryText: 'Gold 30d + (৳500 limit 30d OR 50% sub discount)',
    choiceTitle: 'Choose ৳500 Limit Boost or 50% Subscription Discount'
  },
  {
    bracketWeeks: 20,
    label: '20 weeks',
    tier: 'gold',
    tierDays: 30,
    limitIncreaseAmount: 300,
    limitIncreaseDays: 30,
    discountPercent: 30,
    discountExpiryDays: 60,
    optionType: 'both',
    completionCertificate: false,
    minWeeklySecondPlan: 30,
    summaryText: 'Gold 30d + ৳300 borrow limit (30d) AND 30% sub discount'
  },
  {
    bracketWeeks: 15,
    label: '15 weeks',
    tier: 'gold',
    tierDays: 30,
    limitIncreaseAmount: 300,
    limitIncreaseDays: 30,
    discountPercent: 30,
    discountExpiryDays: 60,
    optionType: 'or_choice',
    completionCertificate: false,
    minWeeklySecondPlan: 30,
    summaryText: 'Gold 30d + (৳300 limit 30d OR 30% sub discount)',
    choiceTitle: 'Choose ৳300 Limit Boost or 30% Subscription Discount'
  },
  {
    bracketWeeks: 12,
    label: '12 weeks',
    tier: 'gold',
    tierDays: 30,
    limitIncreaseAmount: 0,
    limitIncreaseDays: 0,
    discountPercent: 20,
    discountExpiryDays: 60,
    optionType: 'single',
    completionCertificate: false,
    minWeeklySecondPlan: 20,
    summaryText: 'Gold 30d + 20% subscription discount'
  },
  {
    bracketWeeks: 10,
    label: '10 weeks',
    tier: 'gold',
    tierDays: 15,
    limitIncreaseAmount: 0,
    limitIncreaseDays: 0,
    discountPercent: 20,
    discountExpiryDays: 60,
    optionType: 'single',
    completionCertificate: false,
    minWeeklySecondPlan: 20,
    summaryText: 'Gold 15d + 20% subscription discount'
  },
  {
    bracketWeeks: 8,
    label: '8 weeks',
    tier: 'silver',
    tierDays: 30,
    limitIncreaseAmount: 100,
    limitIncreaseDays: 30,
    discountPercent: 20,
    discountExpiryDays: 60,
    optionType: 'or_choice',
    completionCertificate: false,
    minWeeklySecondPlan: 20,
    summaryText: 'Silver 30d + (৳100 limit 30d OR 20% sub discount)',
    choiceTitle: 'Choose ৳100 Limit Boost or 20% Subscription Discount'
  },
  {
    bracketWeeks: 6,
    label: '6 weeks',
    tier: 'silver',
    tierDays: 30,
    limitIncreaseAmount: 0,
    limitIncreaseDays: 0,
    discountPercent: 0,
    discountExpiryDays: 0,
    optionType: 'single',
    completionCertificate: false,
    minWeeklySecondPlan: 10,
    summaryText: 'Silver 30d membership reward'
  },
  {
    bracketWeeks: 4,
    label: '4 weeks',
    tier: 'silver',
    tierDays: 15,
    profileBadge: 'Amanah Starter',
    limitIncreaseAmount: 0,
    limitIncreaseDays: 0,
    discountPercent: 0,
    discountExpiryDays: 0,
    optionType: 'single',
    completionCertificate: false,
    minWeeklySecondPlan: 10,
    summaryText: 'Silver 15d + Profile Badge'
  }
];

export function resolveRewardBracket(durationWeeks: number): SavingsRewardBracket {
  const weeks = Math.max(MIN_SAVINGS_DURATION_WEEKS, Math.floor(Number(durationWeeks) || 4));
  if (weeks > 24) return SAVINGS_REWARD_BRACKETS[0];
  for (const bracket of SAVINGS_REWARD_BRACKETS) {
    if (weeks >= bracket.bracketWeeks) {
      return bracket;
    }
  }
  return SAVINGS_REWARD_BRACKETS[SAVINGS_REWARD_BRACKETS.length - 1];
}

export function getMinWeeklyAmountForPlan(durationWeeks: number, isFirstPlan: boolean): number {
  if (isFirstPlan) return 1; // First plan has NO minimum weekly amount requirement (still >= ৳1)
  return resolveRewardBracket(durationWeeks).minWeeklySecondPlan;
}

export function isEligibleForFirstSavingsPlan(
  hasUsedFirstSavingsPlanBenefit: boolean | undefined | null,
  existingPlans: ReadonlyArray<{ status?: string | null }>
): boolean {
  if (hasUsedFirstSavingsPlanBenefit) return false;
  return !existingPlans.some((p) => p.status !== 'cancelled');
}

export function getDefaultRewardChoiceForBracket(bracket: SavingsRewardBracket): RewardChoiceSelection {
  if (bracket.optionType === 'both') return 'both';
  return 'none';
}

export function formatRewardClaimLabel(params: {
  rewardTier: 'silver' | 'gold';
  rewardTierDays: number;
  discountPercent?: number;
  limitIncreaseAmount?: number;
  choiceType?: 'none' | 'single' | 'or_choice' | 'both';
  profileBadge?: string | null;
}): string {
  const tierLabel = params.rewardTier === 'gold' ? 'Gold' : 'Silver';
  const parts: string[] = [`${tierLabel} ${params.rewardTierDays}d`];
  const discount = Number(params.discountPercent) || 0;
  const limit = Number(params.limitIncreaseAmount) || 0;
  if (params.choiceType === 'or_choice' && limit > 0 && discount > 0) {
    parts.push(`(৳${limit} limit / ${discount}% discount)`);
  } else {
    if (limit > 0) parts.push(`+৳${limit} limit`);
    if (discount > 0) parts.push(`${discount}% discount`);
  }
  if (params.profileBadge) parts.push(params.profileBadge);
  return parts.join(' + ').replace(' + (', ' · (');
}

/**
 * Withdrawal mode strictness ranking:
 * flexible_goal (1) -> date_unlock (2) -> goal_lock (3)
 * Mid-plan changes may ONLY strengthen mode (newRank > oldRank).
 */
export const WITHDRAWAL_MODE_RANK: Record<WithdrawalMode, number> = {
  flexible_goal: 1,
  date_unlock: 2,
  goal_lock: 3
};

export function canStrengthenWithdrawalMode(currentMode: WithdrawalMode, nextMode: WithdrawalMode): boolean {
  return WITHDRAWAL_MODE_RANK[nextMode] > WITHDRAWAL_MODE_RANK[currentMode];
}

export function getAllowedStricterModes(currentMode: WithdrawalMode): WithdrawalMode[] {
  return (['flexible_goal', 'date_unlock', 'goal_lock'] as WithdrawalMode[]).filter(
    (m) => WITHDRAWAL_MODE_RANK[m] > WITHDRAWAL_MODE_RANK[currentMode]
  );
}

export function getWithdrawalModeMeta(mode: WithdrawalMode): {
  label: string;
  shortDesc: string;
  recommended?: boolean;
} {
  if (mode === 'goal_lock') {
    return {
      label: 'Goal Lock',
      shortDesc: 'Funds unlock on reaching 100% goal (or emergency).',
      recommended: true
    };
  }
  if (mode === 'date_unlock') {
    return {
      label: 'Date Unlock',
      shortDesc: 'Funds stay committed until full selected duration finishes.'
    };
  }
  return {
    label: 'Flexible Goal',
    shortDesc: 'Withdraw anytime, but early withdrawal cancels loyalty reward.'
  };
}

export function addDaysIso(isoOrDate: string | Date, days: number): string {
  const base = typeof isoOrDate === 'string' ? new Date(isoOrDate) : new Date(isoOrDate.getTime());
  const d = isNaN(base.getTime()) ? new Date() : base;
  const out = new Date(d.getTime() + days * 24 * 60 * 60 * 1000);
  return out.toISOString();
}

export function alignToWeekdayIso(startDate: Date, targetWeekday: number): string {
  const d = new Date(startDate.getFullYear(), startDate.getMonth(), startDate.getDate(), 12, 0, 0, 0);
  const currentDay = d.getDay();
  const delta = (targetWeekday - currentDay + 7) % 7;
  d.setDate(d.getDate() + delta);
  return d.toISOString();
}

export function toDayNumberUtc(isoOrDate: string | Date): number {
  const d = typeof isoOrDate === 'string' ? new Date(isoOrDate) : isoOrDate;
  if (isNaN(d.getTime())) return 0;
  // Normalize to Asia/Dhaka calendar day (UTC+6)
  const dhakaMs = d.getTime() + 6 * 60 * 60 * 1000;
  const dhaka = new Date(dhakaMs);
  return Math.floor(Date.UTC(dhaka.getUTCFullYear(), dhaka.getUTCMonth(), dhaka.getUTCDate()) / 86400000);
}

/**
 * Computes extended subscription expiry date when a loyalty tier reward is granted.
 * Paid Gold (or higher/active same tier) EXTENDS expiry instead of cutting it short.
 */
export function computeExtendedSubscriptionExpiry(params: {
  currentTier?: string | null;
  currentStatus?: string | null;
  currentExpiresAt?: string | null;
  rewardTier: 'silver' | 'gold';
  rewardDays: number;
  now?: Date;
}): {
  newTier: 'silver' | 'gold';
  newExpiresAtIso: string;
} {
  const now = params.now || new Date();
  const tierOrder: Record<string, number> = { standard: 0, bronze: 1, silver: 2, gold: 3 };
  const curRank = tierOrder[String(params.currentTier || 'standard').toLowerCase()] || 0;
  const rewardRank = tierOrder[params.rewardTier];
  const isCurrentActive =
    params.currentStatus === 'active' &&
    params.currentExpiresAt &&
    new Date(params.currentExpiresAt).getTime() > now.getTime();

  const newTier: 'silver' | 'gold' =
    isCurrentActive && curRank > rewardRank ? (params.currentTier as 'gold') : params.rewardTier;

  const baseTime =
    isCurrentActive && params.currentExpiresAt
      ? Math.max(now.getTime(), new Date(params.currentExpiresAt).getTime())
      : now.getTime();

  return {
    newTier,
    newExpiresAtIso: new Date(baseTime + params.rewardDays * 86400000).toISOString()
  };
}

/**
 * Recomputes a Savings Plan's verified progress, timeline, 2-day grace, automatic +1w shifts,
 * streak, milestones, and unlock readiness strictly from verified installment records.
 */
export function evaluateSavingsPlanState(
  plan: SavingsPlan,
  allInstallments: SavingsInstallment[],
  now: Date = new Date()
): ComputedPlanEvaluation {
  const planTxs = allInstallments
    .filter((i) => i.planId === plan.id)
    .sort((a, b) => {
      const ta = toEpoch(a.createdAt);
      const tb = toEpoch(b.createdAt);
      return ta - tb;
    });

  const confirmedDeposits = planTxs.filter(
    (t) => t.status === 'confirmed' && (t.kind === 'installment' || t.kind === 'extra_deposit')
  );
  const confirmedReleases = planTxs.filter(
    (t) => t.status === 'confirmed' && (t.kind === 'withdrawal_release' || t.kind === 'refund_release')
  );
  const pendingDeposits = planTxs.filter(
    (t) => t.status === 'pending' && (t.kind === 'installment' || t.kind === 'extra_deposit')
  );

  // Authoritative sum strictly from verified ledger records (falls back to plan.savedAmount if records array empty during hydration)
  const verifiedCredits = confirmedDeposits.reduce((s, t) => s + (Number(t.amount) || 0), 0);
  const verifiedDebits = confirmedReleases.reduce((s, t) => s + (Number(t.amount) || 0), 0);
  const computedGrossSaved = Math.max(0, Math.round(verifiedCredits - verifiedDebits));
  const pendingAmount = Math.max(0, Math.round(pendingDeposits.reduce((s, t) => s + (Number(t.amount) || 0), 0)));

  // Use authoritative ledger sum when installment history is supplied; fall back safely if plan was just hydrated without sub-records
  const netSaved =
    planTxs.length > 0
      ? computedGrossSaved
      : Math.max(0, Math.round((Number(plan.savedAmount) || 0) - (Number(plan.releasedAmount) || 0)));

  // Gross cumulative deposits credited towards goal fulfillment (before emergency/final release)
  const cumulativeContributed =
    planTxs.length > 0 ? Math.max(0, Math.round(verifiedCredits)) : Math.max(0, Math.round(Number(plan.savedAmount) || 0));

  const targetAmount = Math.max(1, Math.round(Number(plan.targetAmount) || plan.weeklyAmount * plan.durationWeeks));
  const weeklyAmount = Math.max(1, Math.round(Number(plan.weeklyAmount) || 1));
  const durationWeeks = Math.max(MIN_SAVINGS_DURATION_WEEKS, Math.floor(Number(plan.durationWeeks) || 4));
  const weeksCovered = Math.min(durationWeeks, Math.floor(cumulativeContributed / weeklyAmount));

  const pauseWeeksUsed = Math.max(0, Math.min(MAX_PAUSE_WEEKS_PER_PLAN, Math.floor(Number(plan.pauseWeeksUsed) || 0)));
  const todayDay = toDayNumberUtc(now);
  const firstDueDateIso = plan.startDateIso || alignToWeekdayIso(now, plan.installmentWeekday || 0);

  let autoShifts = 0;
  let consecutiveMissed = 0;
  let currentStreak = 0;
  let longestStreak = 0;

  // Walk week 1..durationWeeks to determine paid, pending, grace, shifted, due_today, or upcoming
  const timeline: ComputedTimelineWeek[] = [];
  let assignedPendingSlot = false;

  // Check if plan is currently paused cleanly
  const isPaused = plan.status === 'paused';

  for (let w = 1; w <= durationWeeks; w++) {
    const rawWeekOffset = (w - 1 + pauseWeeksUsed + autoShifts) * 7;
    let dueIso = addDaysIso(firstDueDateIso, rawWeekOffset);
    let graceIso = addDaysIso(dueIso, GRACE_DAYS_AFTER_DUE);

    if (w <= weeksCovered) {
      const coveringTx = confirmedDeposits[Math.min(w - 1, confirmedDeposits.length - 1)];
      timeline.push({
        weekIndex: w,
        dueDateIso: dueIso,
        graceEndIso: graceIso,
        amount: weeklyAmount,
        status: 'paid',
        paidAtIso: coveringTx ? new Date(toEpoch(coveringTx.createdAt)).toISOString() : undefined,
        method: coveringTx?.method
      });
      currentStreak += 1;
      consecutiveMissed = 0;
      if (currentStreak > longestStreak) longestStreak = currentStreak;
    } else if (!assignedPendingSlot && pendingDeposits.length > 0) {
      assignedPendingSlot = true;
      timeline.push({
        weekIndex: w,
        dueDateIso: dueIso,
        graceEndIso: graceIso,
        amount: weeklyAmount,
        status: 'pending_verification'
      });
    } else if (plan.status === 'active' || plan.status === 'pending_first_deposit') {
      const dueDay = toDayNumberUtc(dueIso);
      const graceDay = toDayNumberUtc(graceIso);
      if (todayDay > graceDay && cumulativeContributed < targetAmount) {
        // Grace expired -> automatically shift +1 week; plan never fails, streak resets
        autoShifts += 1;
        consecutiveMissed += 1;
        currentStreak = 0;
        dueIso = addDaysIso(firstDueDateIso, (w - 1 + pauseWeeksUsed + autoShifts) * 7);
        graceIso = addDaysIso(dueIso, GRACE_DAYS_AFTER_DUE);
        timeline.push({
          weekIndex: w,
          dueDateIso: dueIso,
          graceEndIso: graceIso,
          amount: weeklyAmount,
          status: todayDay === toDayNumberUtc(dueIso) ? 'due_today' : todayDay > toDayNumberUtc(dueIso) ? 'grace' : 'shifted'
        });
      } else if (todayDay === dueDay) {
        timeline.push({
          weekIndex: w,
          dueDateIso: dueIso,
          graceEndIso: graceIso,
          amount: weeklyAmount,
          status: 'due_today'
        });
      } else if (todayDay > dueDay && todayDay <= graceDay) {
        timeline.push({
          weekIndex: w,
          dueDateIso: dueIso,
          graceEndIso: graceIso,
          amount: weeklyAmount,
          status: 'grace'
        });
      } else {
        timeline.push({
          weekIndex: w,
          dueDateIso: dueIso,
          graceEndIso: graceIso,
          amount: weeklyAmount,
          status: 'upcoming'
        });
      }
    } else {
      timeline.push({
        weekIndex: w,
        dueDateIso: dueIso,
        graceEndIso: graceIso,
        amount: weeklyAmount,
        status: 'upcoming'
      });
    }
  }

  const totalShiftWeeks = Math.max(Number(plan.missedShiftCount) || 0, autoShifts);
  const currentEndDateIso = addDaysIso(firstDueDateIso, (durationWeeks - 1 + pauseWeeksUsed + totalShiftWeeks) * 7);
  const isTargetReached = cumulativeContributed >= targetAmount;
  const isDurationElapsed = now.getTime() >= new Date(currentEndDateIso).getTime();

  const effectiveStatus =
    plan.status === 'cancelled'
      ? 'cancelled'
      : isTargetReached && !plan.fundsMovedToFlexible
      ? 'completed'
      : plan.status;

  const progressPercent = Math.min(100, Math.max(0, Math.round((cumulativeContributed / targetAmount) * 100)));
  const milestonePercent: 0 | 25 | 50 | 75 | 100 =
    progressPercent >= 100 ? 100 : progressPercent >= 75 ? 75 : progressPercent >= 50 ? 50 : progressPercent >= 25 ? 25 : 0;

  const nextUnpaid = timeline.find((t) => t.status !== 'paid');
  const remainingAmount = Math.max(0, targetAmount - cumulativeContributed);

  // Withdrawal & Reward completion checks
  const canReleaseFunds =
    !plan.fundsMovedToFlexible &&
    plan.status !== 'cancelled' &&
    netSaved > 0 &&
    (plan.withdrawalMode === 'date_unlock'
      ? isTargetReached && isDurationElapsed
      : plan.withdrawalMode === 'flexible_goal'
      ? true
      : isTargetReached);

  // 2nd+ plans require BOTH 100% funded AND full selected duration elapsed;
  // 1st plan activates early, and any remaining completion items unlock after 100% + duration
  const canUnlockReward =
    plan.status !== 'cancelled' &&
    !plan.emergencyUnlockUsed &&
    isTargetReached &&
    isDurationElapsed;

  return {
    planId: plan.id,
    savedAmount: netSaved,
    pendingAmount,
    targetAmount,
    remainingAmount,
    progressPercent,
    effectiveStatus,
    isTargetReached,
    isDurationElapsed,
    canReleaseFunds,
    canUnlockReward,
    weeksCovered,
    nextDueWeekIndex: isTargetReached ? null : nextUnpaid?.weekIndex ?? null,
    nextDueDateIso: isTargetReached ? null : nextUnpaid?.dueDateIso ?? null,
    nextInstallmentStatus: isTargetReached
      ? 'completed'
      : isPaused
      ? 'paused'
      : nextUnpaid?.status ?? 'upcoming',
    missedShiftCount: totalShiftWeeks,
    consecutiveMissedCount: consecutiveMissed,
    currentEndDateIso,
    currentStreak,
    longestStreak: Math.max(longestStreak, Number(plan.longestStreak) || 0),
    milestonePercent,
    timeline
  };
}

export function calculateTotalSaved(flexibleDeposit: number, plans: SavingsPlan[]): {
  flexibleBalance: number;
  goalSavingsBalance: number;
  totalSaved: number;
  activePlansCount: number;
} {
  const flexibleBalance = Math.max(0, Number(flexibleDeposit) || 0);
  const activeOrHoldingPlans = plans.filter((p) => p.status !== 'cancelled' && !p.fundsMovedToFlexible);
  const goalSavingsBalance = activeOrHoldingPlans.reduce((sum, p) => {
    const net = Math.max(0, (Number(p.savedAmount) || 0) - (Number(p.releasedAmount) || 0));
    return sum + net;
  }, 0);
  const activePlansCount = plans.filter((p) => p.status === 'active' || p.status === 'paused' || p.status === 'pending_first_deposit').length;
  return {
    flexibleBalance,
    goalSavingsBalance,
    totalSaved: flexibleBalance + goalSavingsBalance,
    activePlansCount
  };
}

export function getSuggestedGoals(now: Date = new Date()): SuggestedGoalTemplate[] {
  const month = now.getMonth() + 1; // 1..12
  const base: SuggestedGoalTemplate[] = [
    {
      id: 'sg-ramadan',
      goalType: 'ramadan',
      title: 'Ramadan Goal',
      subtitle: 'Save ৳50 weekly for 10 weeks = ৳500',
      iconKey: 'crescent',
      weeklyAmount: 50,
      durationWeeks: 10,
      targetAmount: 500,
      weekday: 5,
      seasonalTag: month >= 1 && month <= 4 ? 'Seasonal Pick' : 'Blessed Prep'
    },
    {
      id: 'sg-eid',
      goalType: 'eid',
      title: 'Eid Gift & Celebration',
      subtitle: 'Save ৳100 weekly for 12 weeks = ৳1,200',
      iconKey: 'sparkles',
      weeklyAmount: 100,
      durationWeeks: 12,
      targetAmount: 1200,
      weekday: 0,
      seasonalTag: 'Popular Goal'
    },
    {
      id: 'sg-tuition',
      goalType: 'tuition',
      title: 'Tuition & Semester Fund',
      subtitle: 'Save ৳100 weekly for 15 weeks = ৳1,500',
      iconKey: 'graduation',
      weeklyAmount: 100,
      durationWeeks: 15,
      targetAmount: 1500,
      weekday: 6,
      seasonalTag: 'Student Essential'
    },
    {
      id: 'sg-emergency',
      goalType: 'emergency',
      title: 'Emergency Buffer',
      subtitle: 'Save ৳30 weekly for 8 weeks = ৳240',
      iconKey: 'shield',
      weeklyAmount: 30,
      durationWeeks: 8,
      targetAmount: 240,
      weekday: 5,
      seasonalTag: 'Safety Net'
    },
    {
      id: 'sg-exam',
      goalType: 'exam_fee',
      title: 'Exam & Form Fee',
      subtitle: 'Save ৳50 weekly for 6 weeks = ৳300',
      iconKey: 'book',
      weeklyAmount: 50,
      durationWeeks: 6,
      targetAmount: 300,
      weekday: 4,
      seasonalTag: month === 1 || month === 5 || month === 10 || month === 11 ? 'Due Soon' : undefined
    },
    {
      id: 'sg-winter',
      goalType: 'winter_clothing',
      title: 'Winter Clothing & Aid',
      subtitle: 'Save ৳20 weekly for 8 weeks = ৳160',
      iconKey: 'heart',
      weeklyAmount: 20,
      durationWeeks: 8,
      targetAmount: 160,
      weekday: 5,
      seasonalTag: month >= 10 || month <= 1 ? 'Winter Season' : undefined
    }
  ];

  // Put seasonal picks first
  return [...base].sort((a, b) => (b.seasonalTag ? 1 : 0) - (a.seasonalTag ? 1 : 0));
}

export function buildEmergencyWhatsAppUrl(params: {
  memberName: string;
  requestNumber: string;
  goalName: string;
  amount: number;
}): string {
  const cleanName = (params.memberName || 'Member').trim();
  const cleanReq = (params.requestNumber || 'EMG-PENDING').trim();
  const cleanGoal = (params.goalName || 'Savings Goal').trim();
  const cleanAmt = Math.max(0, Math.round(Number(params.amount) || 0)).toLocaleString();
  // Explicitly NEVER includes any OTP/unlock code
  const message = `Assalamu Alaikum, I am ${cleanName}. My emergency unlock request is in verification. Request No: ${cleanReq}, Goal: ${cleanGoal}, Amount: ৳${cleanAmt}. It is very urgent, please check quickly.`;
  return `https://wa.me/${OWNER_WHATSAPP_NUMBER}?text=${encodeURIComponent(message)}`;
}

/**
 * Quiet hours in Asia/Dhaka (UTC+6): 11:00 PM (23) to 7:00 AM (06:59).
 * Urgent alerts (Emergency Unlock approval code) bypass quiet hours immediately.
 */
export function getAsiaDhakaHour(date: Date = new Date()): number {
  const dhakaMs = date.getTime() + 6 * 60 * 60 * 1000;
  return new Date(dhakaMs).getUTCHours();
}

export function isAsiaDhakaQuietHours(date: Date = new Date()): boolean {
  const hour = getAsiaDhakaHour(date);
  return hour >= 23 || hour < 7;
}

export function evaluateSavingsReminderDispatch(params: {
  now?: Date;
  urgent?: boolean;
  installmentAlreadyPaid?: boolean;
  sentReminderKeysToday?: Set<string>;
  planId: string;
}): {
  shouldSendNow: boolean;
  queueUntilMorning: boolean;
  reason: 'ok' | 'urgent_bypass' | 'suppressed_already_paid' | 'suppressed_daily_cap' | 'queued_quiet_hours';
} {
  if (params.installmentAlreadyPaid) {
    return { shouldSendNow: false, queueUntilMorning: false, reason: 'suppressed_already_paid' };
  }
  if (params.urgent) {
    return { shouldSendNow: true, queueUntilMorning: false, reason: 'urgent_bypass' };
  }
  const now = params.now || new Date();
  const dayKey = `${params.planId}:${toDayNumberUtc(now)}`;
  if (params.sentReminderKeysToday?.has(dayKey)) {
    return { shouldSendNow: false, queueUntilMorning: false, reason: 'suppressed_daily_cap' };
  }
  if (isAsiaDhakaQuietHours(now)) {
    return { shouldSendNow: false, queueUntilMorning: true, reason: 'queued_quiet_hours' };
  }
  return { shouldSendNow: true, queueUntilMorning: false, reason: 'ok' };
}

function toEpoch(ts: any): number {
  if (!ts) return 0;
  if (typeof ts === 'number') return ts;
  if (typeof ts.toMillis === 'function') return ts.toMillis();
  if (typeof ts.toDate === 'function') return ts.toDate().getTime();
  if (typeof ts.seconds === 'number') return ts.seconds * 1000;
  const parsed = Date.parse(String(ts));
  return isNaN(parsed) ? 0 : parsed;
}
