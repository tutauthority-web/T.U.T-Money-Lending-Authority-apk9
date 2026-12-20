/**
 * T.U.T. Private Lending Authority — Unified Institutional Credit Score Engine
 * 
 * Implements a Sharia-compliant, zero-interest, 5-part trust score
 * measuring repayment history, loan usage, savings, active plan,
 * and profile verification on a simple 0% to 100% scale.
 */

import { calculateMemberLoanAllocations, AllocatedLoan } from './loanAllocationEngine';

export interface CreditScoreFactor {
  id: string;
  name: string;
  weightPct: number;
  maxPoints: number;
  earnedPoints: number;
  status: 'optimal' | 'good' | 'moderate' | 'critical';
  summary: string;
  tip: string;
}

export interface CreditAuditLog {
  id: string;
  title: string;
  detail: string;
  pointsDelta: number;
  type: 'positive' | 'negative' | 'neutral';
  timestamp?: number;
}

export interface CreditRegulation {
  code: string;
  title: string;
  category: 'Sharia & Usury' | 'Utilization' | 'Collateral' | 'Rehabilitation' | 'Charter' | 'Governance';
  summary: string;
  authorityClause: string;
  practicalImpact: string;
}

export interface ComprehensiveCreditReport {
  score: number; // 0 to 100 (%)
  tier: 'excellent' | 'very_good' | 'good' | 'average' | 'low';
  label: 'Excellent' | 'Very Good' | 'Good' | 'Average' | 'Low';
  riskRating: 'Very Safe' | 'Safe' | 'Normal' | 'Needs Care' | 'High Risk';
  riskColor: string;
  badgeStyle: string;
  gaugePercentage: number; // 0 to 100% for SVG arc
  
  // Real Financial System Metrics
  totalBorrowLimit: number;
  remainingDebt: number;
  availableLimit: number;
  utilizationPct: number;
  totalDeposit: number;
  collateralRatio: number;
  totalRepaid: number;
  repaymentRatio: number;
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

  // Borrowing power adjustments unlocked by score
  borrowMultiplier: number;
  effectiveLimitCeiling: number;
  borrowingStatusLabel: string;

  // Breakdown Pillars
  factors: CreditScoreFactor[];
  
  // Dynamic Score History Audit
  auditLogs: CreditAuditLog[];
  
  // Official Institutional Rules & Regulations
  regulations: CreditRegulation[];
  
  // Actionable Improvement Steps
  improvementTips: {
    action: string;
    pointsGain: number;
    impact: 'High' | 'Medium' | 'Low';
    category: 'Repayment' | 'Collateral' | 'Charter' | 'Identity';
  }[];
}

export interface CreditSimulationInput {
  simulatedRepayAmount?: number;
  simulatedDepositAmount?: number;
  simulatedTier?: 'standard' | 'bronze' | 'silver' | 'gold';
  simulatedKycComplete?: boolean;
}

export interface SimulatedCreditScoreResult {
  currentScore: number;
  projectedScore: number;
  pointsDelta: number;
  currentTierLabel: string;
  projectedTierLabel: string;
  currentBorrowLimit: number;
  projectedBorrowLimit: number;
  summary: string;
}

/**
 * Statutory Rules & Regulations of T.U.T. Credit Governance
 */
export const CREDIT_REGULATIONS: CreditRegulation[] = [
  {
    code: 'REG-101',
    title: 'Zero-Usury Non-Compounding Sharia Protocol',
    category: 'Sharia & Usury',
    summary: 'T.U.T. Private Lending Authority operates on strict Sharia-compliant, non-interest principles. Credit score reductions reflect mutual trust compliance and scheduled commitment fulfillment, never compounding interest, late-payment penalties, or usury (Riba).',
    authorityClause: 'Section 4.1, T.U.T. Mutual Risk Charter (2026 Revision)',
    practicalImpact: 'Your score will never drop due to accrued interest or artificial fees. Only actual contract fulfillment and schedule adherence determine reliability.'
  },
  {
    code: 'REG-202',
    title: 'Dynamic Utilization & Leverage Capacity Ceiling',
    category: 'Utilization',
    summary: 'Members maintaining outstanding borrow balances below 30% of their authorized credit limit preserve Priority Fast-Track status. Operating between 30% and 70% permits normal borrowing. Exceeding 85% utilization triggers liquidity rationing to protect the mutual pool.',
    authorityClause: 'Section 6.3, Capital Reserve & Liquidity Ratio Directive',
    practicalImpact: 'Keeping your active loan below 30% of your limit gives you the full 30 points for loan usage.'
  },
  {
    code: 'REG-303',
    title: 'Vault Collateral Reserve Backing & Multiplier Protocol',
    category: 'Collateral',
    summary: 'Verified funds locked in the member vault act as institutional security collateral. Holding vault deposits equal to or exceeding active debt creates a 100%+ collateralized safe-harbor, granting automatic tier multipliers and immunity to debt-burden score penalties.',
    authorityClause: 'Section 8.2, Self-Reliant Collateral Guidelines',
    practicalImpact: 'Adding savings to your Vault builds trust and gives you up to 20 points toward your score.'
  },
  {
    code: 'REG-404',
    title: 'Instant Delinquency Rehabilitation Protocol',
    category: 'Rehabilitation',
    summary: 'Unlike commercial credit bureaus that penalize users for years, T.U.T. operates an immediate restorative protocol: full settlement of an overdue loan automatically restores up to 80% of deducted penalty points within 24 hours of centralized ledger verification.',
    authorityClause: 'Section 11.5, Citizen Rehabilitation Protocol',
    practicalImpact: 'Pay off any late loan today to remove the penalty and quickly bring your score back up.'
  },
  {
    code: 'REG-505',
    title: 'Charter Risk-Sharing Pool Loyalty & Inactivity Defense',
    category: 'Charter',
    summary: 'Active subscription tier members (Bronze, Silver, Gold) contribute directly to the central mutual lending reserve. Continuous membership streaks yield compounding loyalty bonus points and unlock elevated single-loan ceilings up to ৳100,000 BDT.',
    authorityClause: 'Section 14.1, Active Membership Preservation Act',
    practicalImpact: 'Keeping an active membership plan earns up to 10 points and helps unlock bigger loan limits.'
  },
  {
    code: 'REG-606',
    title: 'Institutional KYC & Regulatory Identity Integrity',
    category: 'Governance',
    summary: 'All members must maintain verified National Identity (NID), emergency nominee, and validated mobile credentials. Full compliance protects against fraudulent disbursements and awards full statutory identity points.',
    authorityClause: 'Section 3.4, Anti-Fraud & Citizen Verification Code',
    practicalImpact: 'Completing your NID, nominee, and emergency contact details gives you the full 5 verification points.'
  },
  {
    code: 'REG-707',
    title: 'Emergency Hardship & Grace Period Directive',
    category: 'Governance',
    summary: 'In cases of documented medical emergency or unavoidable hardship, members may request an official administrative grace period via executive support without triggering adverse delinquency penalties.',
    authorityClause: 'Section 16.2, Mutual Assistance & Hardship Relief Code',
    practicalImpact: 'Members in contact with the executive desk maintain credit dignity while restructuring scheduled settlements.'
  }
];

/**
 * Calculates a simple 0% to 100% credit score directly from the member's
 * live financial data and transaction history.
 */
export function calculateComprehensiveCreditScore(
  profile: any,
  transactions: any[] = [],
  pendingLoanAmount: number = 0
): ComprehensiveCreditReport {
  // Financial baselines from profile
  const remainingDebt = Math.max(0, profile?.remainingDebt || 0);
  const totalLoan = Math.max(0, profile?.totalLoan || 0);
  const totalDeposit = Math.max(0, profile?.totalDeposit || 0);
  
  // Base borrowing limit based on tier or custom set limit
  const tierLimitMap: Record<string, number> = {
    standard: 10000,
    bronze: 25000,
    silver: 45000,
    gold: 100000
  };
  const tier = (profile?.subscriptionTier || (profile?.subscriptionStatus === 'active' ? 'bronze' : 'standard')) as string;
  const standardTierLimit = tierLimitMap[tier] || 10000;
  const borrowLimit = Math.max(500, profile?.borrowingLimit || standardTierLimit);
  const availableLimit = Math.max(0, borrowLimit - remainingDebt);
  const utilizationPct = borrowLimit > 0 ? Math.min(100, Math.round((remainingDebt / borrowLimit) * 100)) : 0;
  
  // Real multi-loan allocation calculation from loanAllocationEngine
  let loanSummary: any = null;
  try {
    loanSummary = calculateMemberLoanAllocations(profile?.uid || '', transactions, profile);
  } catch (e) {
    console.warn("Could not calculate member loan allocations:", e);
  }

  const completedLoansCount = loanSummary ? loanSummary.completedLoans : 0;
  const activeLoansCount = loanSummary ? loanSummary.activeLoans : (remainingDebt > 0 ? 1 : 0);
  const overdueLoansCount = loanSummary ? loanSummary.overdueLoans : 0;
  
  // Check for overdue loans
  const overdueLoansList = loanSummary?.loans?.filter((l: AllocatedLoan) => l.isOverdue && l.remainingAmount > 0) || [];
  const hasOverdueLoans = overdueLoansCount > 0 || overdueLoansList.length > 0;

  // Total successfully repaid
  const totalRepaid = Math.max(
    0, 
    loanSummary?.totalRepaid !== undefined 
      ? loanSummary.totalRepaid 
      : (profile?.totalRepaid || (totalLoan - remainingDebt))
  );
  const repaymentRatio = totalLoan > 0 ? Math.min(100, Math.round((totalRepaid / totalLoan) * 100)) : 100;
  
  // Collateral coverage ratio (Deposits vs Debt)
  const collateralRatio = remainingDebt > 0 
    ? Math.min(300, Math.round((totalDeposit / remainingDebt) * 100))
    : (totalDeposit > 0 ? 100 : 50);

  const isOverdue = remainingDebt > 0 && hasOverdueLoans;
  const overdueDateStr = overdueLoansList.length > 0 ? overdueLoansList[0].dueDateStr : null;

  const overdueLoanDetails = overdueLoansList.map((l: AllocatedLoan) => ({
    loanNumber: l.loanNumber,
    remainingAmount: l.remainingAmount,
    dueDateStr: l.dueDateStr
  }));

  // -------------------------------------------------------------
  // PART 1: ON-TIME REPAYMENT (35% - Max 35 pts)
  // -------------------------------------------------------------
  let p1Points = 22; // baseline for verified member
  if (totalRepaid > 0) {
    p1Points += Math.min(9, Math.floor(totalRepaid / 1000) * 1.8);
  }
  if (completedLoansCount > 0) {
    p1Points += Math.min(4, completedLoansCount * 1.5);
  }
  if (repaymentRatio >= 90) {
    p1Points += 2.5;
  } else if (repaymentRatio >= 70) {
    p1Points += 1.5;
  }

  if (isOverdue) {
    p1Points -= 15; // Late payment penalty
  } else if (remainingDebt > 0 && utilizationPct > 80) {
    p1Points -= 3.5; // High active balance penalty
  }
  p1Points = Math.max(4, Math.min(35, p1Points));

  const p1Status: CreditScoreFactor['status'] = isOverdue 
    ? 'critical' 
    : p1Points >= 29 
    ? 'optimal' 
    : p1Points >= 22 
    ? 'good' 
    : 'moderate';

  // -------------------------------------------------------------
  // PART 2: LOAN USAGE (30% - Max 30 pts)
  // -------------------------------------------------------------
  let p2Points = 30;
  if (utilizationPct === 0) {
    p2Points = 30; // No active debt
  } else if (utilizationPct <= 25) {
    p2Points = 27; // Very healthy
  } else if (utilizationPct <= 50) {
    p2Points = 22; // Good balance
  } else if (utilizationPct <= 75) {
    p2Points = 15; // Getting high
  } else if (utilizationPct <= 90) {
    p2Points = 8;  // High usage
  } else {
    p2Points = 3;  // Near or at limit
  }

  // Savings safety bonus: if savings fully cover active debt
  if (remainingDebt > 0 && totalDeposit >= remainingDebt) {
    p2Points = Math.min(30, p2Points + 4);
  }

  const p2Status: CreditScoreFactor['status'] = p2Points >= 25 
    ? 'optimal' 
    : p2Points >= 18 
    ? 'good' 
    : p2Points >= 11 
    ? 'moderate' 
    : 'critical';

  // -------------------------------------------------------------
  // PART 3: VAULT SAVINGS (20% - Max 20 pts)
  // -------------------------------------------------------------
  let p3Points = 6; // base presence
  if (totalDeposit >= 20000) p3Points = 20;
  else if (totalDeposit >= 10000) p3Points = 17;
  else if (totalDeposit >= 5000) p3Points = 14.5;
  else if (totalDeposit >= 2000) p3Points = 12;
  else if (totalDeposit >= 500) p3Points = 9;
  else if (totalDeposit > 0) p3Points = 7.5;

  // Bonus if savings cover active debt
  if (remainingDebt > 0 && totalDeposit >= remainingDebt) {
    p3Points = Math.min(20, p3Points + 2.5);
  }

  const p3Status: CreditScoreFactor['status'] = p3Points >= 16 
    ? 'optimal' 
    : p3Points >= 12 
    ? 'good' 
    : p3Points >= 8 
    ? 'moderate' 
    : 'critical';

  // -------------------------------------------------------------
  // PART 4: ACTIVE MEMBERSHIP (10% - Max 10 pts)
  // -------------------------------------------------------------
  let p4Points = 2.5;
  if (profile?.subscriptionStatus === 'active') {
    p4Points += 3.5;
    if (profile?.subscriptionTier === 'gold') p4Points += 2.5;
    else if (profile?.subscriptionTier === 'silver') p4Points += 2;
    else p4Points += 1;

    // Continuous months streak bonus
    const subMonths = profile?.continuousSubscriptionMonths || 0;
    p4Points += Math.min(2.5, subMonths * 0.5);
  }
  p4Points = Math.max(2, Math.min(10, p4Points));

  const p4Status: CreditScoreFactor['status'] = p4Points >= 8 
    ? 'optimal' 
    : p4Points >= 5.5 
    ? 'good' 
    : 'moderate';

  // -------------------------------------------------------------
  // PART 5: PROFILE VERIFICATION (5% - Max 5 pts)
  // -------------------------------------------------------------
  let p5Points = 1.5;
  if (profile?.status === 'approved') p5Points += 1.5;
  if (profile?.nid && profile.nid.length >= 8) p5Points += 1;
  if (profile?.nomineeName && profile?.emergencyContact) p5Points += 1;
  p5Points = Math.min(5, p5Points);

  const p5Status: CreditScoreFactor['status'] = p5Points >= 4 
    ? 'optimal' 
    : p5Points >= 3 
    ? 'good' 
    : 'moderate';

  // Total score directly on a 0% to 100% scale
  // Maximums: 35 + 30 + 20 + 10 + 5 = 100%
  const rawSum = p1Points + p2Points + p3Points + p4Points + p5Points;
  const finalScore = Math.max(0, Math.min(100, Math.round(rawSum)));

  // Determine simple, easy-to-understand Level, Safety Rating & Loan Limit Bonus
  let tierClassification: ComprehensiveCreditReport['tier'] = 'good';
  let label: ComprehensiveCreditReport['label'] = 'Good';
  let riskRating: ComprehensiveCreditReport['riskRating'] = 'Normal';
  let riskColor = 'text-blue-400 border-blue-500/30 bg-blue-500/10';
  let badgeStyle = 'text-blue-400 bg-blue-500/15 border-blue-500/30';
  let borrowMultiplier = 1.0;
  let borrowingStatusLabel = 'Full Standard Loan Limit';

  if (finalScore >= 85) {
    tierClassification = 'excellent';
    label = 'Excellent';
    riskRating = 'Very Safe';
    riskColor = 'text-emerald-400 border-emerald-500/30 bg-emerald-500/10';
    badgeStyle = 'text-emerald-400 bg-emerald-500/15 border-emerald-500/30 shadow-[0_0_12px_rgba(16,185,129,0.2)]';
    borrowMultiplier = 1.25;
    borrowingStatusLabel = '+25% Extra Loan Limit Unlocked';
  } else if (finalScore >= 70) {
    tierClassification = 'very_good';
    label = 'Very Good';
    riskRating = 'Safe';
    riskColor = 'text-teal-400 border-teal-500/30 bg-teal-500/10';
    badgeStyle = 'text-teal-400 bg-teal-500/15 border-teal-500/30';
    borrowMultiplier = 1.15;
    borrowingStatusLabel = '+15% Extra Loan Limit Unlocked';
  } else if (finalScore >= 55) {
    tierClassification = 'good';
    label = 'Good';
    riskRating = 'Normal';
    riskColor = 'text-blue-400 border-blue-500/30 bg-blue-500/10';
    badgeStyle = 'text-blue-400 bg-blue-500/15 border-blue-500/30';
    borrowMultiplier = 1.0;
    borrowingStatusLabel = 'Full Standard Loan Limit';
  } else if (finalScore >= 40) {
    tierClassification = 'average';
    label = 'Average';
    riskRating = 'Needs Care';
    riskColor = 'text-amber-400 border-amber-500/30 bg-amber-500/10';
    badgeStyle = 'text-amber-400 bg-amber-500/15 border-amber-500/30';
    borrowMultiplier = 0.70;
    borrowingStatusLabel = '70% Loan Limit (Add Savings to Increase)';
  } else {
    tierClassification = 'low';
    label = 'Low';
    riskRating = 'High Risk';
    riskColor = 'text-rose-400 border-rose-500/30 bg-rose-500/10';
    badgeStyle = 'text-rose-400 bg-rose-500/15 border-rose-500/30 animate-pulse';
    borrowMultiplier = 0.50;
    borrowingStatusLabel = 'Limited Mode (Clear Dues or Add Savings)';
  }

  const effectiveLimitCeiling = Math.round(borrowLimit * borrowMultiplier);

  // Gauge Percentage (directly 0% to 100%)
  const gaugePercentage = finalScore;

  // Pillar Factor Details (simple wording, out of 100 points total)
  const factors: CreditScoreFactor[] = [
    {
      id: 'repayment',
      name: 'On-Time Repayment',
      weightPct: 35,
      maxPoints: 35,
      earnedPoints: Math.round(p1Points * 10) / 10,
      status: p1Status,
      summary: isOverdue 
        ? `You have ${overdueLoansList.length} overdue loan(s). Pay them off to restore your score.` 
        : `${totalRepaid > 0 ? `৳${totalRepaid.toLocaleString()} repaid so far.` : 'No late payments recorded.'} Completed loans: ${completedLoansCount}. On-time rate: ${repaymentRatio}%.`,
      tip: isOverdue 
        ? 'Clear your overdue loan today to recover up to +14% right away.' 
        : 'Keep paying loans on or before the due date to stay at top marks.'
    },
    {
      id: 'utilization',
      name: 'Loan Usage',
      weightPct: 30,
      maxPoints: 30,
      earnedPoints: Math.round(p2Points * 10) / 10,
      status: p2Status,
      summary: remainingDebt === 0 
        ? 'No active loan balance. Your full limit is free.' 
        : `Active loan: ৳${remainingDebt.toLocaleString()} (${utilizationPct}% of your ৳${borrowLimit.toLocaleString()} limit).`,
      tip: utilizationPct > 30 
        ? 'Keep your active loan under 30% of your limit for the best score.' 
        : 'Great job keeping your loan usage low and safe.'
    },
    {
      id: 'reserves',
      name: 'Vault Savings',
      weightPct: 20,
      maxPoints: 20,
      earnedPoints: Math.round(p3Points * 10) / 10,
      status: p3Status,
      summary: `৳${totalDeposit.toLocaleString()} saved in your Vault. Covers ${collateralRatio}% of active loan.`,
      tip: totalDeposit < 5000 
        ? 'Saving ৳5,000 or more boosts your score and speeds up loan approvals.' 
        : 'Strong savings protect your account and keep your score high.'
    },
    {
      id: 'charter',
      name: 'Active Membership',
      weightPct: 10,
      maxPoints: 10,
      earnedPoints: Math.round(p4Points * 10) / 10,
      status: p4Status,
      summary: profile?.subscriptionStatus === 'active'
        ? `${profile?.subscriptionTier?.toUpperCase() || 'BRONZE'} plan active (${profile?.continuousSubscriptionMonths || 1} month streak).`
        : 'Free Standard account (no active plan).',
      tip: profile?.subscriptionStatus !== 'active'
        ? 'Join Bronze, Silver, or Gold to earn up to +6% and higher loan limits.'
        : 'Keep your plan active each month to earn extra loyalty points.'
    },
    {
      id: 'kyc',
      name: 'Profile Verification',
      weightPct: 5,
      maxPoints: 5,
      earnedPoints: Math.round(p5Points * 10) / 10,
      status: p5Status,
      summary: profile?.nid 
        ? 'Your NID, nominee, and contact details are verified.' 
        : 'Some profile details are still missing.',
      tip: !profile?.nid 
        ? 'Add your NID, nominee, and emergency contact in Profile to get the full 5%.' 
        : 'Your profile verification is complete.'
    }
  ];

  // Dynamic Audit Logs derived from live transactions
  const auditLogs: CreditAuditLog[] = [];
  
  if (isOverdue) {
    auditLogs.push({
      id: 'log-overdue',
      title: 'Late Payment Penalty',
      detail: `Loan past due date (${overdueDateStr || 'Current cycle'}).`,
      pointsDelta: -14,
      type: 'negative',
      timestamp: Date.now() - 3600000
    });
  }

  // Recent confirmed repayment transactions
  const confirmedRepayments = transactions.filter(t => t.type === 'pay_due' && t.status === 'confirmed');
  confirmedRepayments.slice(0, 3).forEach((tx, idx) => {
    auditLogs.push({
      id: `log-rep-${tx.id || idx}`,
      title: 'Loan Repayment Confirmed',
      detail: `Paid ৳${(tx.amount || 0).toLocaleString()} via ${tx.method || 'Online Channel'}.`,
      pointsDelta: 5,
      type: 'positive',
      timestamp: tx.timestamp?.seconds ? tx.timestamp.seconds * 1000 : Date.now() - (idx + 1) * 86400000
    });
  });

  // Recent confirmed deposit transactions
  const confirmedDeposits = transactions.filter(t => t.type === 'deposit' && t.status === 'confirmed');
  confirmedDeposits.slice(0, 2).forEach((tx, idx) => {
    auditLogs.push({
      id: `log-dep-${tx.id || idx}`,
      title: 'Vault Savings Added',
      detail: `Deposited ৳${(tx.amount || 0).toLocaleString()} into your Vault.`,
      pointsDelta: 3,
      type: 'positive',
      timestamp: tx.timestamp?.seconds ? tx.timestamp.seconds * 1000 : Date.now() - (idx + 2) * 86400000
    });
  });

  // Active Charter Log
  if (profile?.subscriptionStatus === 'active') {
    auditLogs.push({
      id: 'log-charter',
      title: `${profile?.subscriptionTier?.toUpperCase() || 'ACTIVE'} Plan Active`,
      detail: `Active membership for ${profile?.continuousSubscriptionMonths || 1} month(s).`,
      pointsDelta: 4,
      type: 'positive',
      timestamp: Date.now() - 604800000
    });
  }

  // Baseline Verification Log
  auditLogs.push({
    id: 'log-base',
    title: 'Account Verified',
    detail: `Member ID: ${profile?.memberId || 'TUT-MBR-2026'}.`,
    pointsDelta: 2,
    type: 'neutral',
    timestamp: Date.now() - 1209600000
  });

  // Actionable Improvement Steps
  const improvementTips: ComprehensiveCreditReport['improvementTips'] = [];

  if (isOverdue) {
    improvementTips.push({
      action: `Pay off overdue loan balance of ৳${remainingDebt.toLocaleString()}`,
      pointsGain: 14,
      impact: 'High',
      category: 'Repayment'
    });
  } else if (remainingDebt > 0) {
    improvementTips.push({
      action: `Repay active loan of ৳${remainingDebt.toLocaleString()} to lower loan usage to 0%`,
      pointsGain: Math.min(10, Math.round(utilizationPct * 0.1)),
      impact: 'High',
      category: 'Repayment'
    });
  }

  if (totalDeposit < 5000) {
    improvementTips.push({
      action: 'Save ৳5,000 or more in your Vault',
      pointsGain: 5,
      impact: 'Medium',
      category: 'Collateral'
    });
  }

  if (profile?.subscriptionStatus !== 'active') {
    improvementTips.push({
      action: 'Activate a Bronze, Silver, or Gold membership plan',
      pointsGain: 6,
      impact: 'High',
      category: 'Charter'
    });
  } else if (profile?.subscriptionTier !== 'gold') {
    improvementTips.push({
      action: 'Upgrade to Gold for a higher loan limit and bonus points',
      pointsGain: 3,
      impact: 'Medium',
      category: 'Charter'
    });
  }

  if (!profile?.nid) {
    improvementTips.push({
      action: 'Add your NID and address in your Profile',
      pointsGain: 2,
      impact: 'Medium',
      category: 'Identity'
    });
  }

  return {
    score: finalScore,
    tier: tierClassification,
    label,
    riskRating,
    riskColor,
    badgeStyle,
    gaugePercentage,
    totalBorrowLimit: borrowLimit,
    remainingDebt,
    availableLimit,
    utilizationPct,
    totalDeposit,
    collateralRatio,
    totalRepaid,
    repaymentRatio,
    isOverdue,
    overdueDateStr,
    overdueLoansCount,
    activeLoansCount,
    completedLoansCount,
    overdueLoanDetails,
    borrowMultiplier,
    effectiveLimitCeiling,
    borrowingStatusLabel,
    factors,
    auditLogs,
    regulations: CREDIT_REGULATIONS,
    improvementTips
  };
}

/**
 * Interactive Simulation Helper: Computes projected score and limit expansions
 * based on user adjustments in the "What-If" Credit Simulator.
 */
export function simulateCreditScore(
  baseProfile: any,
  baseTransactions: any[] = [],
  adjustments: CreditSimulationInput
): SimulatedCreditScoreResult {
  const currentReport = calculateComprehensiveCreditScore(baseProfile, baseTransactions);
  
  // Clone profile with simulated variables
  const simProfile = { ...baseProfile };

  // 1. Debt Repayment adjustment
  if (typeof adjustments.simulatedRepayAmount === 'number' && adjustments.simulatedRepayAmount > 0) {
    const repayAmt = Math.min(simProfile.remainingDebt || 0, adjustments.simulatedRepayAmount);
    simProfile.remainingDebt = Math.max(0, (simProfile.remainingDebt || 0) - repayAmt);
    simProfile.totalRepaid = (simProfile.totalRepaid || 0) + repayAmt;
  }

  // 2. Vault Deposit adjustment
  if (typeof adjustments.simulatedDepositAmount === 'number' && adjustments.simulatedDepositAmount > 0) {
    simProfile.totalDeposit = (simProfile.totalDeposit || 0) + adjustments.simulatedDepositAmount;
  }

  // 3. Subscription Tier adjustment
  if (adjustments.simulatedTier) {
    simProfile.subscriptionStatus = 'active';
    simProfile.subscriptionTier = adjustments.simulatedTier;
    simProfile.continuousSubscriptionMonths = Math.max(1, (simProfile.continuousSubscriptionMonths || 0) + 1);
  }

  // 4. KYC adjustment
  if (adjustments.simulatedKycComplete) {
    simProfile.nid = simProfile.nid || '19982691234567890';
    simProfile.nomineeName = simProfile.nomineeName || 'Verified Nominee';
    simProfile.emergencyContact = simProfile.emergencyContact || '+8801700000000';
    simProfile.status = 'approved';
  }

  // If debt is fully settled, remove overdue status from transactions in simulation
  let simTransactions = [...baseTransactions];
  if (simProfile.remainingDebt === 0) {
    simTransactions = simTransactions.map(t => {
      if (t.type === 'loan') {
        return { ...t, status: 'completed' };
      }
      return t;
    });
  }

  const projectedReport = calculateComprehensiveCreditScore(simProfile, simTransactions);
  const delta = projectedReport.score - currentReport.score;

  let summary = 'No major change to your score.';
  if (delta > 0) {
    summary = `Your score could go up by +${delta}%! You would reach ${projectedReport.label} level with a loan limit up to ৳${projectedReport.effectiveLimitCeiling.toLocaleString()}.`;
  } else if (delta < 0) {
    summary = `Your score could drop by ${delta}%. Higher loan usage lowers your available limit.`;
  } else {
    summary = 'Your score is already at its best for these choices.';
  }

  return {
    currentScore: currentReport.score,
    projectedScore: projectedReport.score,
    pointsDelta: delta,
    currentTierLabel: currentReport.label,
    projectedTierLabel: projectedReport.label,
    currentBorrowLimit: currentReport.effectiveLimitCeiling,
    projectedBorrowLimit: projectedReport.effectiveLimitCeiling,
    summary
  };
}
