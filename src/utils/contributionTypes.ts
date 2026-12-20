/**
 * Shared Contribution & Recognition + Bronze Support Reserve Domain Model
 * Pure TypeScript (safe for both Node server and Vite React client)
 */

export type LeaderboardCategory =
  | 'since_joining'
  | 'this_year'
  | 'this_month'
  | 'support_impact'
  | 'recent_growth';

export type AchievementId =
  | 'first_contribution'
  | 'consistent_supporter'
  | 'silver_contributor'
  | 'gold_contributor'
  | 'lifetime_supporter';

export interface AchievementThresholdConfig {
  id: AchievementId;
  title: string;
  description: string;
  metric: 'verifiedTxCount' | 'consecutiveMonths' | 'lifetimeVerifiedAmount';
  threshold: number;
  badgeColor: string;
}

export interface ContributionPolicyConfig {
  bronzeSupportAllocationPercent: number;
  lendingPoolAllocationPercent: number;
  lateBufferIncludedInContribution: boolean;
  achievementThresholds: Record<AchievementId, number>;
  updatedAt: string;
  updatedBy?: string;
}

export const DEFAULT_ACHIEVEMENT_CATALOG: AchievementThresholdConfig[] = [
  {
    id: 'first_contribution',
    title: 'First Contribution',
    description: 'Completed your first verified subscription contribution.',
    metric: 'verifiedTxCount',
    threshold: 1,
    badgeColor: '#34D399'
  },
  {
    id: 'consistent_supporter',
    title: 'Consistent Supporter',
    description: 'Supported the community across multiple billing cycles.',
    metric: 'consecutiveMonths',
    threshold: 3,
    badgeColor: '#60A5FA'
  },
  {
    id: 'silver_contributor',
    title: 'Silver Contributor',
    description: 'Reached ৳250+ in cumulative verified contributions.',
    metric: 'lifetimeVerifiedAmount',
    threshold: 250,
    badgeColor: '#CBD5E1'
  },
  {
    id: 'gold_contributor',
    title: 'Gold Contributor',
    description: 'Reached ৳600+ in cumulative verified contributions.',
    metric: 'lifetimeVerifiedAmount',
    threshold: 600,
    badgeColor: '#EAD39C'
  },
  {
    id: 'lifetime_supporter',
    title: 'Lifetime Supporter',
    description: 'Reached ৳1,500+ in cumulative verified ecosystem support.',
    metric: 'lifetimeVerifiedAmount',
    threshold: 1500,
    badgeColor: '#F59E0B'
  }
];

export const DEFAULT_CONTRIBUTION_POLICY: ContributionPolicyConfig = {
  bronzeSupportAllocationPercent: 25,
  lendingPoolAllocationPercent: 75,
  lateBufferIncludedInContribution: false,
  achievementThresholds: {
    first_contribution: 1,
    consistent_supporter: 3,
    silver_contributor: 250,
    gold_contributor: 600,
    lifetime_supporter: 1500
  },
  updatedAt: '2026-01-01T00:00:00.000Z',
  updatedBy: 'system_default'
};

export interface ContributionMemberPrivate {
  uid: string;
  publicAlias: string;
  publicAliasDocId: string;
  optedOut: boolean;
  lifetimeVerifiedAmount: number;
  monthlyVerifiedAmount: number;
  yearlyVerifiedAmount: number;
  bronzeSupportAllocatedTotal: number;
  recentGrowthAmount: number;
  verifiedTxCount: number;
  consecutiveMonths: number;
  currentMonthKey: string;
  currentYearKey: string;
  activeSinceMonth: string;
  unlockedAchievements: AchievementId[];
  rankHistory?: Array<{
    dateKey: string;
    sinceJoiningRank: number | null;
    monthlyRank: number | null;
    yearlyRank: number | null;
  }>;
  updatedAt: string;
}

export interface ContributionPublicEntry {
  aliasDocId: string;
  publicAlias: string;
  lifetimeVerifiedAmount: number;
  monthlyVerifiedAmount: number;
  yearlyVerifiedAmount: number;
  bronzeSupportAllocatedTotal: number;
  recentGrowthAmount: number;
  verifiedTxCount: number;
  currentMonthKey: string;
  currentYearKey: string;
  activeSinceMonth: string;
  unlockedAchievements: AchievementId[];
  updatedAt: string;
}

export interface AnonymousLeaderboardRow {
  rank: number;
  publicAlias: string;
  lifetimeVerifiedAmount: number;
  monthlyVerifiedAmount: number;
  yearlyVerifiedAmount: number;
  bronzeSupportAllocatedTotal: number;
  recentGrowthAmount: number;
  verifiedTxCount: number;
  unlockedAchievements: AchievementId[];
  activeSinceMonth: string;
  isCurrentUser: boolean;
  rankDelta?: number;
}

export interface ContributionRecord {
  recordId: string;
  idempotencyKey: string;
  sourceTxId: string;
  userId: string;
  publicAlias: string;
  plan: 'bronze' | 'silver' | 'gold' | string;
  durationMonths: number;
  grossAmount: number;
  refundedAmount: number;
  netVerifiedAmount: number;
  allocationPercent: number;
  bronzeSupportAmount: number;
  lendingReserveAmount: number;
  paymentMethod: string;
  paymentRef: string;
  status: 'verified' | 'partially_refunded' | 'refunded' | 'reversed';
  isHistorical: boolean;
  reconciledForReserve: boolean;
  migrationRunId?: string;
  refundReason?: string;
  verifiedAt: string;
  monthKey: string;
  yearKey: string;
  updatedAt?: string;
  offerId?: string | null;
  offerTitle?: string | null;
  basePrice?: number;
  discountPercent?: number;
  discountAmount?: number;
  payableAmount?: number;
  offerEndAt?: string | null;
  pricingSnapshotAt?: string | null;
}

export interface BronzeSupportReserveSummary {
  openingBalance: number;
  totalAllocations: number;
  historicalAllocations: number;
  totalExpenditures: number;
  totalRefundsReversed: number;
  totalAdjustments: number;
  availableBalance: number;
  updatedAt: string;
  updatedBy?: string;
}

export type BronzeLedgerEntryType =
  | 'allocation'
  | 'historical_allocation'
  | 'expenditure'
  | 'partial_refund'
  | 'full_refund'
  | 'adjustment';

export interface BronzeSupportLedgerEntry {
  entryId: string;
  type: BronzeLedgerEntryType;
  amount: number;
  signedDelta: number;
  balanceBefore: number;
  balanceAfter: number;
  referenceId: string;
  sourceTxId?: string;
  reason: string;
  actorUid?: string;
  actorEmail?: string;
  migrationRunId?: string;
  timestamp: string;
}

export interface BronzeSupportGrant {
  grantId: string;
  beneficiaryUid?: string;
  beneficiaryAlias?: string;
  category: 'membership_subsidy' | 'emergency_waiver' | 'fee_relief' | 'onboarding_support';
  amount: number;
  description: string;
  approvedBy: string;
  ledgerEntryId: string;
  createdAt: string;
}

export interface MigrationRecordDetail {
  sourceCollection: 'transactions' | 'subscription_funds';
  sourceDocId: string;
  userId: string;
  plan: string;
  amount: number;
  paymentMethod: string;
  paymentRef: string;
  originalDate: string;
  originalStatus: string;
  classification: 'importable' | 'skipped' | 'duplicated' | 'unresolved';
  reason: string;
  historicalCreditEligible: boolean;
  theoreticalBronzeAllocation: number;
  reconciledBronzeAllocation: number;
}

export interface ContributionMigrationReport {
  runId: string;
  status: 'preview' | 'completed' | 'rolled_back';
  importedCount: number;
  skippedCount: number;
  duplicatedCount: number;
  unresolvedCount: number;
  historicalCreditTotal: number;
  theoreticalReserveTotal: number;
  reconciledReserveTotal: number;
  backupId?: string;
  executedBy: string;
  executedAt: string;
  items?: MigrationRecordDetail[];
}

export function roundMoney(n: number): number {
  if (!Number.isFinite(n)) return 0;
  return Math.round(n * 100) / 100;
}

export function getPeriodKeys(dateInput: Date | string = new Date()): { monthKey: string; yearKey: string } {
  const d = typeof dateInput === 'string' ? new Date(dateInput) : dateInput;
  const safe = isNaN(d.getTime()) ? new Date() : d;
  const y = safe.getUTCFullYear();
  const m = String(safe.getUTCMonth() + 1).padStart(2, '0');
  return {
    monthKey: `${y}-${m}`,
    yearKey: `${y}`
  };
}

export function normalizeContributionPolicy(raw: any): ContributionPolicyConfig {
  const bronzePct = Number(raw?.bronzeSupportAllocationPercent);
  const safeBronzePct =
    Number.isFinite(bronzePct) && bronzePct >= 0 && bronzePct <= 100
      ? bronzePct
      : DEFAULT_CONTRIBUTION_POLICY.bronzeSupportAllocationPercent;
  const safeLendingPct = roundMoney(Math.max(0, 100 - safeBronzePct));
  const rawThresholds = raw?.achievementThresholds || {};
  return {
    bronzeSupportAllocationPercent: safeBronzePct,
    lendingPoolAllocationPercent: safeLendingPct,
    lateBufferIncludedInContribution: Boolean(raw?.lateBufferIncludedInContribution),
    achievementThresholds: {
      first_contribution: Math.max(1, Number(rawThresholds.first_contribution) || 1),
      consistent_supporter: Math.max(1, Number(rawThresholds.consistent_supporter) || 3),
      silver_contributor: Math.max(1, Number(rawThresholds.silver_contributor) || 250),
      gold_contributor: Math.max(1, Number(rawThresholds.gold_contributor) || 600),
      lifetime_supporter: Math.max(1, Number(rawThresholds.lifetime_supporter) || 1500)
    },
    updatedAt: typeof raw?.updatedAt === 'string' ? raw.updatedAt : DEFAULT_CONTRIBUTION_POLICY.updatedAt,
    updatedBy: typeof raw?.updatedBy === 'string' ? raw.updatedBy : 'system_default'
  };
}

export function calculateAllocationSplit(
  grossVerifiedAmount: number,
  policy: ContributionPolicyConfig
): { bronzeSupportAmount: number; lendingReserveAmount: number; allocationPercent: number } {
  const safeAmount = Math.max(0, roundMoney(grossVerifiedAmount));
  const pct = Math.min(100, Math.max(0, Number(policy.bronzeSupportAllocationPercent) || 0));
  const bronzeSupportAmount = roundMoney((safeAmount * pct) / 100);
  const lendingReserveAmount = roundMoney(Math.max(0, safeAmount - bronzeSupportAmount));
  return {
    bronzeSupportAmount,
    lendingReserveAmount,
    allocationPercent: pct
  };
}

export function computeReserveBalance(r: Partial<BronzeSupportReserveSummary>): number {
  return roundMoney(
    Math.max(
      0,
      (Number(r.openingBalance) || 0) +
        (Number(r.totalAllocations) || 0) +
        (Number(r.historicalAllocations) || 0) -
        (Number(r.totalExpenditures) || 0) -
        (Number(r.totalRefundsReversed) || 0) +
        (Number(r.totalAdjustments) || 0)
    )
  );
}

export function evaluateAchievements(
  stats: {
    verifiedTxCount: number;
    consecutiveMonths: number;
    lifetimeVerifiedAmount: number;
  },
  policy: ContributionPolicyConfig
): AchievementId[] {
  const unlocked: AchievementId[] = [];
  const t = policy.achievementThresholds;
  if (stats.verifiedTxCount >= t.first_contribution) unlocked.push('first_contribution');
  if (stats.consecutiveMonths >= t.consistent_supporter) unlocked.push('consistent_supporter');
  if (stats.lifetimeVerifiedAmount >= t.silver_contributor) unlocked.push('silver_contributor');
  if (stats.lifetimeVerifiedAmount >= t.gold_contributor) unlocked.push('gold_contributor');
  if (stats.lifetimeVerifiedAmount >= t.lifetime_supporter) unlocked.push('lifetime_supporter');
  return unlocked;
}

export function computeCanonicalPackagePrice(
  tier: string,
  durationMonths: number,
  includeLateBuffer = true
): {
  tier: 'bronze' | 'silver' | 'gold';
  durationMonths: number;
  monthlyRate: number;
  baseRateTotal: number;
  discountPercent: number;
  discountAmount: number;
  lateBuffer: number;
  netSubscriptionFee: number;
  finalPayable: number;
} {
  const normTier: 'bronze' | 'silver' | 'gold' =
    tier === 'gold' ? 'gold' : tier === 'silver' ? 'silver' : 'bronze';
  const validDurations = [1, 3, 6, 12];
  const months = validDurations.includes(Number(durationMonths)) ? Number(durationMonths) : 1;

  if (normTier === 'bronze') {
    return {
      tier: 'bronze',
      durationMonths: months,
      monthlyRate: 0,
      baseRateTotal: 0,
      discountPercent: 0,
      discountAmount: 0,
      lateBuffer: 0,
      netSubscriptionFee: 0,
      finalPayable: 0
    };
  }

  const monthlyRate = normTier === 'gold' ? 100 : 50;
  const discountPercent = months === 12 ? 20 : months === 6 ? 15 : months === 3 ? 10 : 0;
  const baseRateTotal = monthlyRate * months;
  const discountAmount = Math.round(baseRateTotal * (discountPercent / 100));
  const netSubscriptionFee = Math.max(0, baseRateTotal - discountAmount);
  const lateBuffer = includeLateBuffer ? 10 : 0;
  const finalPayable = netSubscriptionFee + lateBuffer;

  return {
    tier: normTier,
    durationMonths: months,
    monthlyRate,
    baseRateTotal,
    discountPercent,
    discountAmount,
    lateBuffer,
    netSubscriptionFee,
    finalPayable
  };
}

export function getLeaderboardMetricValue(
  entry: Pick<
    ContributionPublicEntry,
    | 'lifetimeVerifiedAmount'
    | 'monthlyVerifiedAmount'
    | 'yearlyVerifiedAmount'
    | 'bronzeSupportAllocatedTotal'
    | 'recentGrowthAmount'
    | 'currentMonthKey'
    | 'currentYearKey'
  >,
  category: LeaderboardCategory,
  nowPeriod = getPeriodKeys()
): number {
  switch (category) {
    case 'since_joining':
      return Number(entry.lifetimeVerifiedAmount) || 0;
    case 'this_year':
      return entry.currentYearKey === nowPeriod.yearKey ? Number(entry.yearlyVerifiedAmount) || 0 : 0;
    case 'this_month':
      return entry.currentMonthKey === nowPeriod.monthKey ? Number(entry.monthlyVerifiedAmount) || 0 : 0;
    case 'support_impact':
      return Number(entry.bronzeSupportAllocatedTotal) || 0;
    case 'recent_growth':
      return Number(entry.recentGrowthAmount) || 0;
    default:
      return 0;
  }
}

/**
 * Ranks strictly non-opted-out verified contributors densely (1, 2, 3...)
 * ensuring zero ranking gaps and zero PII exposure.
 */
export function buildRankedAnonymousLeaderboard(
  entries: ContributionPublicEntry[],
  category: LeaderboardCategory,
  callerAliasDocId?: string | null,
  searchTerm?: string,
  nowPeriod = getPeriodKeys()
): {
  rows: AnonymousLeaderboardRow[];
  totalContributors: number;
  callerRank: number | null;
} {
  const active = entries
    .filter((e) => {
      const lifetime = Number(e.lifetimeVerifiedAmount) || 0;
      if (lifetime <= 0) return false;
      if (category === 'this_month' && getLeaderboardMetricValue(e, 'this_month', nowPeriod) <= 0) return false;
      if (category === 'this_year' && getLeaderboardMetricValue(e, 'this_year', nowPeriod) <= 0) return false;
      if (category === 'support_impact' && getLeaderboardMetricValue(e, 'support_impact', nowPeriod) <= 0) return false;
      if (category === 'recent_growth' && getLeaderboardMetricValue(e, 'recent_growth', nowPeriod) <= 0) return false;
      return true;
    })
    .sort((a, b) => {
      const diff = getLeaderboardMetricValue(b, category, nowPeriod) - getLeaderboardMetricValue(a, category, nowPeriod);
      if (diff !== 0) return diff;
      const lifeDiff = (Number(b.lifetimeVerifiedAmount) || 0) - (Number(a.lifetimeVerifiedAmount) || 0);
      if (lifeDiff !== 0) return lifeDiff;
      return (a.publicAlias || '').localeCompare(b.publicAlias || '');
    });

  let callerRank: number | null = null;
  const ranked: AnonymousLeaderboardRow[] = active.map((entry, idx) => {
    const rank = idx + 1;
    const isCurrentUser = Boolean(callerAliasDocId && entry.aliasDocId === callerAliasDocId);
    if (isCurrentUser) callerRank = rank;
    return {
      rank,
      publicAlias: entry.publicAlias,
      lifetimeVerifiedAmount: roundMoney(entry.lifetimeVerifiedAmount),
      monthlyVerifiedAmount:
        entry.currentMonthKey === nowPeriod.monthKey ? roundMoney(entry.monthlyVerifiedAmount) : 0,
      yearlyVerifiedAmount:
        entry.currentYearKey === nowPeriod.yearKey ? roundMoney(entry.yearlyVerifiedAmount) : 0,
      bronzeSupportAllocatedTotal: roundMoney(entry.bronzeSupportAllocatedTotal),
      recentGrowthAmount: roundMoney(entry.recentGrowthAmount),
      verifiedTxCount: Number(entry.verifiedTxCount) || 0,
      unlockedAchievements: Array.isArray(entry.unlockedAchievements) ? entry.unlockedAchievements : [],
      activeSinceMonth: entry.activeSinceMonth || nowPeriod.monthKey,
      isCurrentUser
    };
  });

  const cleanSearch = (searchTerm || '').trim().toLowerCase();
  const filtered = cleanSearch
    ? ranked.filter((r) => r.publicAlias.toLowerCase().includes(cleanSearch))
    : ranked;

  return {
    rows: filtered,
    totalContributors: ranked.length,
    callerRank
  };
}
