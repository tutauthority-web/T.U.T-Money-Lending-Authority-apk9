/**
 * T.U.T. Private Lending Authority — Single Source of Truth Credit Score Engine
 *
 * Computes one canonical 0–100 score, fixed band label, consistent colors,
 * real-ledger factor breakdown, and engine-calculated improvement actions.
 * Used identically by Home, Vault, Credit Score Detail, and Admin views.
 */

import { calculateMemberLoanAllocations, AllocatedLoan } from './loanAllocationEngine';
import { calculateTotalSaved } from './savingsEngine';
import type { SavingsPlan } from '../types/savings';

export type CreditScoreBandKey = 'low' | 'average' | 'good' | 'very_good' | 'excellent';

export interface CreditScoreBand {
  key: CreditScoreBandKey;
  label: 'Low' | 'Average' | 'Good' | 'Very Good' | 'Excellent';
  labelBn: string;
  min: number;
  max: number;
  riskRating: 'High Risk' | 'Needs Care' | 'Normal' | 'Safe' | 'Very Safe';
  hex: string;
  textClass: string;
  bgClass: string;
  borderClass: string;
  barClass: string;
  badgeStyle: string;
  riskColor: string;
  meaningBn: string;
}

/**
 * Fixed bands used identically across Home, Vault, Detail, and Admin:
 * 0-39 Low | 40-54 Average | 55-69 Good | 70-84 Very Good | 85-100 Excellent
 */
export const CREDIT_SCORE_BANDS: CreditScoreBand[] = [
  {
    key: 'low',
    label: 'Low',
    labelBn: 'কম',
    min: 0,
    max: 39,
    riskRating: 'High Risk',
    hex: '#F43F5E',
    textClass: 'text-rose-400',
    bgClass: 'bg-rose-500/15',
    borderClass: 'border-rose-500/35',
    barClass: 'bg-rose-500',
    badgeStyle: 'text-rose-400 bg-rose-500/15 border-rose-500/35',
    riskColor: 'text-rose-400 bg-rose-500/15 border-rose-500/35',
    meaningBn: 'আপনার স্কোর এখনো কম। সময়মতো পরিশোধ ও নিয়মিত সঞ্চয় বাড়ালে স্কোর বাড়বে।'
  },
  {
    key: 'average',
    label: 'Average',
    labelBn: 'সাধারণ',
    min: 40,
    max: 54,
    riskRating: 'Needs Care',
    hex: '#F59E0B',
    textClass: 'text-amber-400',
    bgClass: 'bg-amber-500/15',
    borderClass: 'border-amber-500/35',
    barClass: 'bg-amber-500',
    badgeStyle: 'text-amber-400 bg-amber-500/15 border-amber-500/35',
    riskColor: 'text-amber-400 bg-amber-500/15 border-amber-500/35',
    meaningBn: 'আপনার স্কোর সাধারণ পর্যায়ে আছে। বকেয়া কমিয়ে ও সঞ্চয় বাড়িয়ে পরবর্তী ধাপে যেতে পারবেন।'
  },
  {
    key: 'good',
    label: 'Good',
    labelBn: 'ভালো',
    min: 55,
    max: 69,
    riskRating: 'Normal',
    hex: '#38BDF8',
    textClass: 'text-sky-400',
    bgClass: 'bg-sky-500/15',
    borderClass: 'border-sky-500/35',
    barClass: 'bg-sky-400',
    badgeStyle: 'text-sky-400 bg-sky-500/15 border-sky-500/35',
    riskColor: 'text-sky-400 bg-sky-500/15 border-sky-500/35',
    meaningBn: 'আপনার স্কোর ভালো। সময়মতো পরিশোধ ও নিয়মিত সঞ্চয় বজায় রাখলে স্কোর আরও বাড়বে।'
  },
  {
    key: 'very_good',
    label: 'Very Good',
    labelBn: 'খুব ভালো',
    min: 70,
    max: 84,
    riskRating: 'Safe',
    hex: '#34D399',
    textClass: 'text-emerald-400',
    bgClass: 'bg-emerald-500/15',
    borderClass: 'border-emerald-500/35',
    barClass: 'bg-emerald-400',
    badgeStyle: 'text-emerald-400 bg-emerald-500/15 border-emerald-500/35',
    riskColor: 'text-emerald-400 bg-emerald-500/15 border-emerald-500/35',
    meaningBn: 'আপনার স্কোর খুব ভালো। এভাবে সময়মতো পরিশোধ ও সঞ্চয় চালিয়ে গেলে Excellent (৮৫+) হতে পারবেন।'
  },
  {
    key: 'excellent',
    label: 'Excellent',
    labelBn: 'অসাধারণ',
    min: 85,
    max: 100,
    riskRating: 'Very Safe',
    hex: '#D4AF37',
    textClass: 'text-[#E5C76B]',
    bgClass: 'bg-[#D4AF37]/15',
    borderClass: 'border-[#D4AF37]/40',
    barClass: 'bg-[#D4AF37]',
    badgeStyle: 'text-[#E5C76B] bg-[#D4AF37]/15 border-[#D4AF37]/40',
    riskColor: 'text-[#E5C76B] bg-[#D4AF37]/15 border-[#D4AF37]/40',
    meaningBn: 'অসাধারণ! আপনার স্কোর সর্বোচ্চ পর্যায়ে আছে। আপনার পরিশোধ ও সঞ্চয়ের রেকর্ড শক্তিশালী।'
  }
];

export const NO_DATA_LABEL_BN = 'এখনো তথ্য নেই';

/** Real tier base limits matching loan policy & Home Max Borrow Cap */
export const TIER_BASE_LIMITS: Record<string, number> = {
  bronze: 500,
  silver: 1500,
  gold: 2500
};

/**
 * Returns the single canonical band metadata for any 0–100 score.
 */
export function getCreditScoreBand(score: number): CreditScoreBand {
  const safe = Number.isFinite(score) ? Math.max(0, Math.min(100, Math.round(score))) : 0;
  for (const band of CREDIT_SCORE_BANDS) {
    if (safe >= band.min && safe <= band.max) return band;
  }
  return CREDIT_SCORE_BANDS[0];
}

export interface CreditScoreFactor {
  id: 'repayment' | 'utilization' | 'savings' | 'membership' | 'verification';
  name: string;
  nameBn: string;
  weightPct: number;
  maxPoints: number;
  earnedPoints: number;
  status: 'optimal' | 'good' | 'moderate' | 'critical';
  hasData: boolean;
  summary: string;
  tip: string;
  metrics: Record<string, string | number | boolean | null | string[]>;
}

export interface CreditImprovementAction {
  id: string;
  titleBn: string;
  reasonBn: string;
  pointsGain: number; // Strictly computed by re-running the real engine
  actionType?: 'pay_due' | 'deposit' | 'subscription' | 'profile';
  factorId: CreditScoreFactor['id'];
}

export interface VerifiedItem {
  key: 'account' | 'nid' | 'nominee' | 'phone';
  labelBn: string;
  verified: boolean;
}

export interface ComprehensiveCreditReport {
  score: number; // 0 to 100
  band: CreditScoreBand;
  tier: CreditScoreBandKey;
  label: CreditScoreBand['label'];
  labelBn: string;
  riskRating: CreditScoreBand['riskRating'];
  riskColor: string;
  badgeStyle: string;
  textClass: string;
  barClass: string;
  colorHex: string;
  gaugePercentage: number;
  meaningBn: string;

  // Real financial metrics from ledger & profile
  totalBorrowLimit: number;
  remainingDebt: number;
  availableLimit: number;
  utilizationPct: number;
  flexibleBalance: number;
  amanahBalance: number;
  totalDeposit: number;
  collateralRatio: number; // 0 when deposit is 0
  totalLoan: number;
  totalRepaid: number;
  hasLoanHistory: boolean;
  repaymentRatio: number;
  onTimeCount: number;
  isOverdue: boolean;
  overdueDateStr: string | null;
  overdueLoansCount: number;
  activeLoansCount: number;
  completedLoansCount: number;
  overdueLoanDetails?: {
    loanNumber: string;
    remainingAmount: number;
    dueDateStr: string;
  }[];
  membershipTier: string;
  membershipActive: boolean;
  monthsActive: number | null;
  verifiedItems: VerifiedItem[];
  lastUpdatedIso: string | null;

  // Honest limit fields (no fake multiplier or extra-limit claims)
  borrowMultiplier: number; // Always 1
  effectiveLimitCeiling: number; // Always equals totalBorrowLimit
  borrowingStatusLabel: string;

  // Breakdown & Engine-computed actions
  factors: CreditScoreFactor[];
  improvementActions: CreditImprovementAction[];

  // Compatibility alias for existing callers
  improvementTips: {
    action: string;
    pointsGain: number;
    impact: 'High' | 'Medium' | 'Low';
    category: 'Repayment' | 'Savings' | 'Membership' | 'Verification';
  }[];
}

function toTimestampMs(val: any): number | null {
  if (!val) return null;
  try {
    if (typeof val?.toMillis === 'function') {
      const ms = val.toMillis();
      return Number.isFinite(ms) && ms > 0 ? ms : null;
    }
    if (typeof val?.toDate === 'function') {
      const ms = val.toDate().getTime();
      return Number.isFinite(ms) && ms > 0 ? ms : null;
    }
    if (typeof val?.seconds === 'number') {
      return val.seconds * 1000;
    }
    const d = new Date(val);
    const ms = d.getTime();
    return Number.isFinite(ms) && ms > 0 ? ms : null;
  } catch {
    return null;
  }
}

function isRealValue(val: unknown): boolean {
  if (val === null || val === undefined) return false;
  const s = String(val).trim();
  if (!s) return false;
  const lower = s.toLowerCase();
  return lower !== 'not available' && lower !== 'n/a' && lower !== 'none';
}

function computeMonthsActive(profile: any): number | null {
  const streak = Number(profile?.continuousSubscriptionMonths);
  if (Number.isFinite(streak) && streak > 0) return Math.floor(streak);

  const createdMs = toTimestampMs(profile?.createdAt);
  if (createdMs) {
    const diffDays = Math.max(0, (Date.now() - createdMs) / 86400000);
    return Math.max(1, Math.floor(diffDays / 30));
  }
  return null;
}

function computeLatestTimestampIso(profile: any, transactions: any[]): string | null {
  let latestMs: number | null = null;
  const consider = (val: any) => {
    const ms = toTimestampMs(val);
    if (ms && (!latestMs || ms > latestMs)) latestMs = ms;
  };
  consider(profile?.updatedAt);
  consider(profile?.lastSeenAt);
  consider(profile?.createdAt);
  for (const tx of transactions || []) {
    consider(tx?.timestamp || tx?.updatedAt || tx?.createdAt || tx?.date);
  }
  return latestMs ? new Date(latestMs).toISOString() : null;
}

function resolveRealBorrowLimit(profile: any): number {
  const explicit = Number(profile?.borrowingLimit);
  if (Number.isFinite(explicit) && explicit > 0) {
    return Math.round(explicit);
  }
  const tier = String(profile?.subscriptionTier || '').toLowerCase();
  const status = String(profile?.subscriptionStatus || '').toLowerCase();
  if (status === 'active' || status === 'pending_approval') {
    return TIER_BASE_LIMITS[tier] || 0;
  }
  return 0;
}

function resolveSavingsBreakdown(profile: any, savingsPlans: SavingsPlan[] = []): {
  flexibleBalance: number;
  amanahBalance: number;
  totalDeposit: number;
} {
  const flexibleBalance = Math.max(0, Number(profile?.totalDeposit) || 0);
  if (Array.isArray(savingsPlans) && savingsPlans.length > 0) {
    const saved = calculateTotalSaved(flexibleBalance, savingsPlans);
    return {
      flexibleBalance: saved.flexibleBalance,
      amanahBalance: saved.goalSavingsBalance,
      totalDeposit: saved.totalSaved
    };
  }
  const explicitAmanah = Math.max(0, Number(profile?.amanahBalance) || 0);
  return {
    flexibleBalance,
    amanahBalance: explicitAmanah,
    totalDeposit: flexibleBalance + explicitAmanah
  };
}

/**
 * Pure core score calculation (without improvement simulation recursion).
 */
function evaluateCoreScore(
  profile: any,
  transactions: any[] = [],
  savingsPlans: SavingsPlan[] = []
) {
  const remainingDebt = Math.max(0, Number(profile?.remainingDebt) || 0);
  const { flexibleBalance, amanahBalance, totalDeposit } = resolveSavingsBreakdown(profile, savingsPlans);

  const borrowLimit = resolveRealBorrowLimit(profile);
  const availableLimit = Math.max(0, borrowLimit - remainingDebt);
  const utilizationPct =
    remainingDebt <= 0
      ? 0
      : borrowLimit > 0
      ? Math.min(100, Math.round((remainingDebt / borrowLimit) * 100))
      : 100;

  let loanSummary: any = null;
  try {
    loanSummary = calculateMemberLoanAllocations(profile?.uid || '', transactions, profile);
  } catch {
    loanSummary = null;
  }

  const loansList: AllocatedLoan[] = Array.isArray(loanSummary?.loans) ? loanSummary.loans : [];
  const completedLoansCount = loanSummary ? Number(loanSummary.completedLoans) || 0 : 0;
  const activeLoansCount = loanSummary
    ? Number(loanSummary.activeLoans) || 0
    : remainingDebt > 0
    ? 1
    : 0;
  const overdueLoansList = loansList.filter((l) => l.isOverdue && l.remainingAmount > 0);
  const overdueLoansCount = Math.max(
    loanSummary ? Number(loanSummary.overdueLoans) || 0 : 0,
    overdueLoansList.length
  );

  const totalLoan = Math.max(
    0,
    Number(loanSummary?.totalBorrowed) || 0,
    Number(profile?.totalLoan) || 0,
    remainingDebt
  );
  const totalRepaid = Math.max(
    0,
    loanSummary?.totalRepaid !== undefined
      ? Number(loanSummary.totalRepaid) || 0
      : Number(profile?.totalRepaid) || Math.max(0, totalLoan - remainingDebt)
  );

  const hasLoanHistory =
    totalLoan > 0 || totalRepaid > 0 || completedLoansCount > 0 || activeLoansCount > 0;
  const repaymentRatio =
    hasLoanHistory && totalLoan > 0
      ? Math.min(100, Math.round((totalRepaid / totalLoan) * 100))
      : 0;
  const onTimeCount = loansList.filter((l) => !l.isOverdue && (l.status === 'PAID' || l.paidAmount > 0)).length;

  // Real collateral coverage: 0 deposit MUST equal 0% coverage.
  const collateralRatio =
    totalDeposit <= 0
      ? 0
      : remainingDebt > 0
      ? Math.min(100, Math.round((totalDeposit / remainingDebt) * 100))
      : 100;

  const isOverdue = remainingDebt > 0 && overdueLoansCount > 0;
  const overdueDateStr = overdueLoansList.length > 0 ? overdueLoansList[0].dueDateStr : null;
  const overdueLoanDetails = overdueLoansList.map((l) => ({
    loanNumber: l.loanNumber,
    remainingAmount: l.remainingAmount,
    dueDateStr: l.dueDateStr
  }));

  const membershipActive = String(profile?.subscriptionStatus || '').toLowerCase() === 'active';
  const rawTier = String(profile?.subscriptionTier || '').toLowerCase();
  const membershipTier =
    rawTier === 'gold' || rawTier === 'silver' || rawTier === 'bronze'
      ? rawTier
      : membershipActive
      ? 'bronze'
      : 'none';
  const monthsActive = computeMonthsActive(profile);

  // Verified items — strictly what is actually stored/verified in profile
  const hasAccountApproved = String(profile?.status || '').toLowerCase() === 'approved';
  const hasValidNid = isRealValue(profile?.nid) && String(profile.nid).replace(/\s+/g, '').length >= 8;
  const hasNomineeAndEmergency =
    isRealValue(profile?.nomineeName) && isRealValue(profile?.emergencyContact);
  const hasValidPhone =
    isRealValue(profile?.phone) && String(profile.phone).replace(/\D/g, '').length >= 10;

  const verifiedItems: VerifiedItem[] = [
    { key: 'account', labelBn: 'অ্যাকাউন্ট অনুমোদন', verified: hasAccountApproved },
    { key: 'nid', labelBn: 'NID তথ্য', verified: hasValidNid },
    { key: 'nominee', labelBn: 'নমিনি ও জরুরি যোগাযোগ', verified: hasNomineeAndEmergency },
    { key: 'phone', labelBn: 'মোবাইল নম্বর', verified: hasValidPhone }
  ];

  // -------------------------------------------------------------
  // 1. পরিশোধের ইতিহাস (Repayment) — 35 pts
  // -------------------------------------------------------------
  let p1Points = 22; // Neutral baseline when member has no loan history yet
  if (hasLoanHistory) {
    p1Points = 22;
    p1Points += Math.round((repaymentRatio / 100) * 8);
    p1Points += Math.min(5, completedLoansCount * 2);
    if (isOverdue) {
      p1Points -= 15;
    } else if (remainingDebt > 0 && utilizationPct > 85) {
      p1Points -= 3;
    }
  }
  p1Points = Math.max(0, Math.min(35, Math.round(p1Points)));

  const p1Status: CreditScoreFactor['status'] = isOverdue
    ? 'critical'
    : p1Points >= 29
    ? 'optimal'
    : p1Points >= 22
    ? 'good'
    : 'moderate';

  const p1Summary = !hasLoanHistory
    ? NO_DATA_LABEL_BN
    : isOverdue
    ? `পরিশোধিত ৳${totalRepaid.toLocaleString()} (মোট ৳${totalLoan.toLocaleString()}) · মেয়াদোত্তীর্ণ ঋণ: ${overdueLoansCount}টি`
    : `পরিশোধিত ৳${totalRepaid.toLocaleString()} (মোট ৳${totalLoan.toLocaleString()}) · সময়মতো পরিশোধ: ${onTimeCount}টি`;

  // -------------------------------------------------------------
  // 2. ঋণ ব্যবহারের হার (Utilization) — 30 pts
  // -------------------------------------------------------------
  let p2Points = 30;
  if (remainingDebt <= 0) {
    p2Points = 30;
  } else if (utilizationPct <= 25) {
    p2Points = 27;
  } else if (utilizationPct <= 50) {
    p2Points = 22;
  } else if (utilizationPct <= 75) {
    p2Points = 15;
  } else if (utilizationPct <= 90) {
    p2Points = 8;
  } else {
    p2Points = 3;
  }
  if (remainingDebt > 0 && totalDeposit >= remainingDebt) {
    p2Points = Math.min(30, p2Points + 4);
  }
  p2Points = Math.max(0, Math.min(30, Math.round(p2Points)));

  const p2Status: CreditScoreFactor['status'] =
    p2Points >= 25 ? 'optimal' : p2Points >= 18 ? 'good' : p2Points >= 11 ? 'moderate' : 'critical';

  const p2Summary =
    borrowLimit <= 0 && remainingDebt <= 0
      ? NO_DATA_LABEL_BN
      : remainingDebt <= 0
      ? `চলমান ঋণ নেই (৳0 বকেয়া) · সর্বোচ্চ সীমা ৳${borrowLimit.toLocaleString()}`
      : `চলমান বকেয়া ৳${remainingDebt.toLocaleString()} / ৳${borrowLimit.toLocaleString()} সীমা (${utilizationPct}%)`;

  // -------------------------------------------------------------
  // 3. সঞ্চয় (Savings: Flexible + Amanah) — 20 pts
  // -------------------------------------------------------------
  let p3Points = 0;
  if (totalDeposit >= 20000) p3Points = 20;
  else if (totalDeposit >= 10000) p3Points = 17;
  else if (totalDeposit >= 5000) p3Points = 15;
  else if (totalDeposit >= 2000) p3Points = 12;
  else if (totalDeposit >= 1000) p3Points = 10;
  else if (totalDeposit >= 500) p3Points = 8;
  else if (totalDeposit > 0) p3Points = 4;
  else p3Points = 0;

  if (remainingDebt > 0 && totalDeposit >= remainingDebt) {
    p3Points = Math.min(20, p3Points + 2);
  }
  p3Points = Math.max(0, Math.min(20, Math.round(p3Points)));

  const p3Status: CreditScoreFactor['status'] =
    p3Points >= 15 ? 'optimal' : p3Points >= 10 ? 'good' : p3Points >= 4 ? 'moderate' : 'critical';

  const p3Summary =
    totalDeposit <= 0
      ? `${NO_DATA_LABEL_BN} (Flexible ৳0 · Amanah ৳0)`
      : `Flexible ৳${flexibleBalance.toLocaleString()} · Amanah ৳${amanahBalance.toLocaleString()} (মোট ৳${totalDeposit.toLocaleString()})`;

  // -------------------------------------------------------------
  // 4. সদস্যপদ (Membership) — 10 pts
  // -------------------------------------------------------------
  let p4Points = 2;
  if (membershipActive) {
    if (membershipTier === 'gold') p4Points = 8;
    else if (membershipTier === 'silver') p4Points = 7;
    else p4Points = 5;

    if (monthsActive && monthsActive > 0) {
      p4Points += Math.min(2, Math.floor(monthsActive * 0.5));
    }
  }
  p4Points = Math.max(0, Math.min(10, Math.round(p4Points)));

  const p4Status: CreditScoreFactor['status'] =
    p4Points >= 8 ? 'optimal' : p4Points >= 5 ? 'good' : 'moderate';

  const tierTitle =
    membershipTier === 'gold'
      ? 'Gold'
      : membershipTier === 'silver'
      ? 'Silver'
      : membershipTier === 'bronze'
      ? 'Bronze'
      : '';
  const p4Summary = !membershipActive
    ? NO_DATA_LABEL_BN
    : monthsActive && monthsActive > 0
    ? `${tierTitle} প্ল্যান · ${monthsActive} মাস সক্রিয়`
    : `${tierTitle} প্ল্যান · সক্রিয়`;

  // -------------------------------------------------------------
  // 5. তথ্য যাচাই (Verification) — 5 pts
  // -------------------------------------------------------------
  let p5Points = 0;
  if (hasAccountApproved) p5Points += 2;
  if (hasValidNid) p5Points += 1.5;
  if (hasNomineeAndEmergency) p5Points += 1;
  if (hasValidPhone) p5Points += 0.5;
  p5Points = Math.min(5, Math.round(p5Points * 10) / 10);

  const verifiedCount = verifiedItems.filter((v) => v.verified).length;
  const verifiedNames = verifiedItems.filter((v) => v.verified).map((v) => v.labelBn);

  const p5Status: CreditScoreFactor['status'] =
    p5Points >= 4 ? 'optimal' : p5Points >= 2.5 ? 'good' : 'moderate';

  const p5Summary =
    verifiedCount === 0
      ? NO_DATA_LABEL_BN
      : `যাচাইকৃত (${verifiedCount}/${verifiedItems.length}): ${verifiedNames.join(', ')}`;

  const finalScore = Math.max(
    0,
    Math.min(100, Math.round(p1Points + p2Points + p3Points + p4Points + p5Points))
  );
  const band = getCreditScoreBand(finalScore);

  const factors: CreditScoreFactor[] = [
    {
      id: 'repayment',
      name: 'Repayment History',
      nameBn: 'পরিশোধের ইতিহাস',
      weightPct: 35,
      maxPoints: 35,
      earnedPoints: p1Points,
      status: p1Status,
      hasData: hasLoanHistory,
      summary: p1Summary,
      tip: isOverdue
        ? `মেয়াদোত্তীর্ণ ৳${remainingDebt.toLocaleString()} পরিশোধ করলে স্কোরের চাপ কমে যাবে।`
        : !hasLoanHistory
        ? 'প্রথম ঋণ সময়মতো পরিশোধ করলে এই অংশে পূর্ণ পয়েন্ট অর্জন করতে পারবেন।'
        : 'প্রতিটি ঋণ নির্ধারিত তারিখের মধ্যে পরিশোধ করুন।',
      metrics: {
        repaidAmount: totalRepaid,
        totalBorrowed: totalLoan,
        onTimeCount,
        completedLoansCount,
        overdueLoansCount
      }
    },
    {
      id: 'utilization',
      name: 'Loan Usage',
      nameBn: 'ঋণ ব্যবহারের হার',
      weightPct: 30,
      maxPoints: 30,
      earnedPoints: p2Points,
      status: p2Status,
      hasData: borrowLimit > 0 || remainingDebt > 0,
      summary: p2Summary,
      tip:
        remainingDebt > 0 && utilizationPct > 25
          ? 'চলমান ঋণ সীমার ২৫% এর নিচে রাখলে সর্বোচ্চ পয়েন্ট পাওয়া যায়।'
          : 'চলমান ঋণ কম রাখা আপনার স্কোরের জন্য ভালো।',
      metrics: {
        activeDebt: remainingDebt,
        tierLimit: borrowLimit,
        utilizationPct
      }
    },
    {
      id: 'savings',
      name: 'Savings',
      nameBn: 'সঞ্চয়',
      weightPct: 20,
      maxPoints: 20,
      earnedPoints: p3Points,
      status: p3Status,
      hasData: totalDeposit > 0,
      summary: p3Summary,
      tip:
        totalDeposit < 500
          ? 'ন্যূনতম ৳৫০০ সঞ্চয় রাখলে সঞ্চয় অংশে পয়েন্ট যোগ হবে।'
          : 'Flexible ও Amanah সঞ্চয় নিয়মিত বাড়ালে এই অংশ আরও শক্তিশালী হবে।',
      metrics: {
        flexibleBalance,
        amanahBalance,
        totalDeposit,
        collateralRatio
      }
    },
    {
      id: 'membership',
      name: 'Membership',
      nameBn: 'সদস্যপদ',
      weightPct: 10,
      maxPoints: 10,
      earnedPoints: p4Points,
      status: p4Status,
      hasData: membershipActive,
      summary: p4Summary,
      tip: !membershipActive
        ? 'সক্রিয় মেম্বারশিপ প্ল্যান থাকলে সদস্যপদ অংশে বেশি পয়েন্ট পাওয়া যায়।'
        : 'নিয়মিত প্ল্যান চালু রাখলে ধারাবাহিকতার পয়েন্ট যোগ হয়।',
      metrics: {
        tier: membershipTier,
        active: membershipActive,
        monthsActive
      }
    },
    {
      id: 'verification',
      name: 'Verification',
      nameBn: 'তথ্য যাচাই',
      weightPct: 5,
      maxPoints: 5,
      earnedPoints: p5Points,
      status: p5Status,
      hasData: verifiedCount > 0,
      summary: p5Summary,
      tip:
        verifiedCount < verifiedItems.length
          ? 'বাকি প্রোফাইল তথ্য যোগ করলে যাচাই অংশে পূর্ণ ৫ পয়েন্ট পাবেন।'
          : 'আপনার প্রোফাইল তথ্য সম্পূর্ণ যাচাইকৃত আছে।',
      metrics: {
        verifiedCount,
        totalItems: verifiedItems.length,
        verifiedItems: verifiedNames
      }
    }
  ];

  return {
    score: finalScore,
    band,
    totalBorrowLimit: borrowLimit,
    remainingDebt,
    availableLimit,
    utilizationPct,
    flexibleBalance,
    amanahBalance,
    totalDeposit,
    collateralRatio,
    totalLoan,
    totalRepaid,
    hasLoanHistory,
    repaymentRatio,
    onTimeCount,
    isOverdue,
    overdueDateStr,
    overdueLoansCount,
    activeLoansCount,
    completedLoansCount,
    overdueLoanDetails,
    membershipTier,
    membershipActive,
    monthsActive,
    verifiedItems,
    factors
  };
}

/**
 * Generates up to 4 concrete Bangla actions from the member's weakest real factors.
 * Every displayed pointsGain is computed strictly by re-running evaluateCoreScore.
 */
function buildImprovementActions(
  profile: any,
  transactions: any[],
  savingsPlans: SavingsPlan[],
  core: ReturnType<typeof evaluateCoreScore>
): CreditImprovementAction[] {
  const candidates: (CreditImprovementAction & { gap: number })[] = [];

  // 1. Overdue or active loan repayment
  if (core.remainingDebt > 0) {
    const settledProfile = {
      ...profile,
      remainingDebt: 0,
      totalRepaid: core.totalRepaid + core.remainingDebt
    };
    const settledTxs = (transactions || []).map((t) =>
      t?.type === 'loan' ? { ...t, status: 'completed', remainingAmount: 0 } : t
    );
    const simulated = evaluateCoreScore(settledProfile, settledTxs, savingsPlans);
    const gain = Math.max(0, simulated.score - core.score);
    const repGap = (35 - (core.factors.find((f) => f.id === 'repayment')?.earnedPoints || 0)) +
      (30 - (core.factors.find((f) => f.id === 'utilization')?.earnedPoints || 0));

    candidates.push({
      id: core.isOverdue ? 'act-pay-overdue' : 'act-pay-debt',
      titleBn: core.isOverdue
        ? `মেয়াদোত্তীর্ণ ৳${core.remainingDebt.toLocaleString()} পরিশোধ করুন`
        : `চলমান ঋণ ৳${core.remainingDebt.toLocaleString()} সময়মতো পরিশোধ করুন`,
      reasonBn: core.isOverdue
        ? 'মেয়াদোত্তীর্ণ ঋণ থাকায় পরিশোধের ইতিহাসে পয়েন্ট কাটা গেছে।'
        : `বর্তমানে আপনার সীমার ${core.utilizationPct}% ঋণ ব্যবহৃত আছে।`,
      pointsGain: gain,
      actionType: 'pay_due',
      factorId: 'repayment',
      gap: repGap
    });
  } else if (!core.hasLoanHistory) {
    candidates.push({
      id: 'act-build-repayment',
      titleBn: 'প্রয়োজনে ছোট ঋণ নিয়ে সময়মতো পরিশোধ করুন',
      reasonBn: 'এখনো পরিশোধের ইতিহাস তৈরি হয়নি। সময়মতো পরিশোধে রেকর্ড শক্তিশালী হয়।',
      pointsGain: 0,
      factorId: 'repayment',
      gap: Math.max(1, 35 - (core.factors.find((f) => f.id === 'repayment')?.earnedPoints || 0))
    });
  }

  // 2. Savings next real milestone
  const savingsFactor = core.factors.find((f) => f.id === 'savings');
  if (savingsFactor && savingsFactor.earnedPoints < savingsFactor.maxPoints) {
    const milestones = [500, 1000, 2000, 5000, 10000, 20000];
    const nextTarget = milestones.find((m) => m > core.totalDeposit);
    if (nextTarget) {
      const needed = nextTarget - core.totalDeposit;
      const simulated = evaluateCoreScore(
        { ...profile, totalDeposit: core.flexibleBalance + needed },
        transactions,
        savingsPlans
      );
      const gain = Math.max(0, simulated.score - core.score);
      candidates.push({
        id: 'act-save-more',
        titleBn: `সঞ্চয়ে আরও ৳${needed.toLocaleString()} রাখুন`,
        reasonBn: `মোট সঞ্চয় ৳${nextTarget.toLocaleString()} হলে সঞ্চয় অংশে বেশি পয়েন্ট পাবেন (এখন ৳${core.totalDeposit.toLocaleString()})।`,
        pointsGain: gain,
        actionType: 'deposit',
        factorId: 'savings',
        gap: savingsFactor.maxPoints - savingsFactor.earnedPoints
      });
    }
  }

  // 3. Membership tier / activation
  const membershipFactor = core.factors.find((f) => f.id === 'membership');
  if (membershipFactor && membershipFactor.earnedPoints < membershipFactor.maxPoints) {
    const targetTier = !core.membershipActive
      ? 'bronze'
      : core.membershipTier === 'bronze'
      ? 'silver'
      : core.membershipTier === 'silver'
      ? 'gold'
      : null;

    if (targetTier) {
      const targetName =
        targetTier === 'gold' ? 'Gold' : targetTier === 'silver' ? 'Silver' : 'Bronze';
      const simulated = evaluateCoreScore(
        {
          ...profile,
          subscriptionStatus: 'active',
          subscriptionTier: targetTier
        },
        transactions,
        savingsPlans
      );
      const gain = Math.max(0, simulated.score - core.score);
      candidates.push({
        id: 'act-membership',
        titleBn: !core.membershipActive
          ? `${targetName} মেম্বারশিপ চালু করুন`
          : `${targetName} প্ল্যানে আপগ্রেড করুন`,
        reasonBn: !core.membershipActive
          ? 'সক্রিয় মেম্বারশিপ থাকলে সদস্যপদ অংশে পয়েন্ট যোগ হয়।'
          : `বর্তমানে ${core.membershipTier.toUpperCase()} প্ল্যান চালু আছে।`,
        pointsGain: gain,
        actionType: 'subscription',
        factorId: 'membership',
        gap: membershipFactor.maxPoints - membershipFactor.earnedPoints
      });
    }
  }

  // 4. Verification missing items
  const verFactor = core.factors.find((f) => f.id === 'verification');
  const missingItems = core.verifiedItems.filter((v) => !v.verified);
  if (verFactor && missingItems.length > 0 && verFactor.earnedPoints < verFactor.maxPoints) {
    const simulated = evaluateCoreScore(
      {
        ...profile,
        status: 'approved',
        nid: isRealValue(profile?.nid) ? profile.nid : '1234567890',
        nomineeName: isRealValue(profile?.nomineeName) ? profile.nomineeName : 'Verified',
        emergencyContact: isRealValue(profile?.emergencyContact)
          ? profile.emergencyContact
          : '01700000000',
        phone: isRealValue(profile?.phone) ? profile.phone : '01700000000'
      },
      transactions,
      savingsPlans
    );
    const gain = Math.max(0, simulated.score - core.score);
    const missingNames = missingItems.map((m) => m.labelBn).join(', ');
    candidates.push({
      id: 'act-verify-profile',
      titleBn: 'প্রোফাইলের বাকি তথ্য সম্পূর্ণ করুন',
      reasonBn: `বাকি আছে: ${missingNames}।`,
      pointsGain: gain,
      actionType: 'profile',
      factorId: 'verification',
      gap: verFactor.maxPoints - verFactor.earnedPoints
    });
  }

  return candidates
    .sort((a, b) => b.pointsGain - a.pointsGain || b.gap - a.gap)
    .slice(0, 4)
    .map(({ gap: _gap, ...action }) => action);
}

/**
 * Canonical credit score calculation used identically everywhere in the app.
 */
export function calculateComprehensiveCreditScore(
  profile: any,
  transactions: any[] = [],
  _pendingLoanAmount: number = 0,
  savingsPlans: SavingsPlan[] = []
): ComprehensiveCreditReport {
  const core = evaluateCoreScore(profile, transactions, savingsPlans);
  const improvementActions = buildImprovementActions(profile, transactions, savingsPlans, core);
  const lastUpdatedIso = computeLatestTimestampIso(profile, transactions);

  const borrowingStatusLabel =
    core.totalBorrowLimit > 0
      ? `বর্তমান সর্বোচ্চ ঋণসীমা ৳${core.totalBorrowLimit.toLocaleString()}`
      : 'কোনো সক্রিয় ঋণসীমা নেই';

  const meaningBn = core.isOverdue
    ? 'আপনার একটি ঋণের মেয়াদ শেষ হয়েছে। পরিশোধ করলে স্কোরের চাপ কমে যাবে।'
    : core.band.meaningBn;

  const improvementTips: ComprehensiveCreditReport['improvementTips'] = improvementActions.map((a) => ({
    action: a.titleBn,
    pointsGain: a.pointsGain,
    impact: a.pointsGain >= 8 ? 'High' : a.pointsGain >= 4 ? 'Medium' : 'Low',
    category:
      a.factorId === 'repayment' || a.factorId === 'utilization'
        ? 'Repayment'
        : a.factorId === 'savings'
        ? 'Savings'
        : a.factorId === 'membership'
        ? 'Membership'
        : 'Verification'
  }));

  return {
    score: core.score,
    band: core.band,
    tier: core.band.key,
    label: core.band.label,
    labelBn: core.band.labelBn,
    riskRating: core.band.riskRating,
    riskColor: core.band.riskColor,
    badgeStyle: core.band.badgeStyle,
    textClass: core.band.textClass,
    barClass: core.band.barClass,
    colorHex: core.band.hex,
    gaugePercentage: core.score,
    meaningBn,
    totalBorrowLimit: core.totalBorrowLimit,
    remainingDebt: core.remainingDebt,
    availableLimit: core.availableLimit,
    utilizationPct: core.utilizationPct,
    flexibleBalance: core.flexibleBalance,
    amanahBalance: core.amanahBalance,
    totalDeposit: core.totalDeposit,
    collateralRatio: core.collateralRatio,
    totalLoan: core.totalLoan,
    totalRepaid: core.totalRepaid,
    hasLoanHistory: core.hasLoanHistory,
    repaymentRatio: core.repaymentRatio,
    onTimeCount: core.onTimeCount,
    isOverdue: core.isOverdue,
    overdueDateStr: core.overdueDateStr,
    overdueLoansCount: core.overdueLoansCount,
    activeLoansCount: core.activeLoansCount,
    completedLoansCount: core.completedLoansCount,
    overdueLoanDetails: core.overdueLoanDetails,
    membershipTier: core.membershipTier,
    membershipActive: core.membershipActive,
    monthsActive: core.monthsActive,
    verifiedItems: core.verifiedItems,
    lastUpdatedIso,
    borrowMultiplier: 1,
    effectiveLimitCeiling: core.totalBorrowLimit,
    borrowingStatusLabel,
    factors: core.factors,
    improvementActions,
    improvementTips
  };
}
