import { auth } from '../firebase';
import type {
  AchievementThresholdConfig,
  AnonymousLeaderboardRow,
  BronzeSupportGrant,
  BronzeSupportLedgerEntry,
  BronzeSupportReserveSummary,
  ContributionMemberPrivate,
  ContributionMigrationReport,
  ContributionPolicyConfig,
  ContributionRecord,
  LeaderboardCategory
} from './contributionTypes';

export interface MemberContributionOverviewResponse {
  success: boolean;
  policy: ContributionPolicyConfig;
  achievementCatalog: AchievementThresholdConfig[];
  bronzeSupportReserveSummary: {
    availableBalance: number;
    totalAllocations: number;
    historicalAllocations: number;
    totalExpenditures: number;
    updatedAt: string;
  };
  member: ContributionMemberPrivate & {
    ranks: Record<LeaderboardCategory, number | null>;
    totalPublicContributors: number;
  };
  history: ContributionRecord[];
}

export interface LeaderboardResponse {
  success: boolean;
  category: LeaderboardCategory;
  page: number;
  limit: number;
  totalItems: number;
  totalPages: number;
  totalContributors: number;
  callerOptedOut: boolean;
  callerPublicAlias: string;
  callerRank: number | null;
  entries: AnonymousLeaderboardRow[];
}

export interface AdminContributionsDashboardResponse {
  success: boolean;
  policy: ContributionPolicyConfig;
  achievementCatalog: AchievementThresholdConfig[];
  subscriptionOverview: {
    totalVerifiedRevenue: number;
    verifiedPaymentsCount: number;
    monthlyRevenue: number;
    yearlyRevenue: number;
    totalRefunds: number;
    pendingApprovalsCount: number;
    planBreakdown: Record<string, { count: number; grossAmount: number; netAmount: number }>;
  };
  pendingSubscriptionTransactions: any[];
  bronzeSupportReserve: BronzeSupportReserveSummary;
  ledgerEntries: BronzeSupportLedgerEntry[];
  grants: BronzeSupportGrant[];
  eligibleBronzeMembersCount: number;
  contributionRecords: ContributionRecord[];
  members: Array<
    ContributionMemberPrivate & {
      memberName: string;
      memberEmail: string;
      memberId: string;
    }
  >;
  leaderboards: {
    since_joining: AnonymousLeaderboardRow[];
    this_month: AnonymousLeaderboardRow[];
    this_year: AnonymousLeaderboardRow[];
  };
  migrations: ContributionMigrationReport[];
  legacyStats: {
    legacyTransactionsCount: number;
    legacySubscriptionFundsCount: number;
  };
}

async function getAuthHeaders(): Promise<HeadersInit> {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('Authentication required. Please sign in first.');
  }
  const idToken = await user.getIdToken();
  return {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${idToken}`
  };
}

async function apiRequest<T = any>(path: string, init?: RequestInit): Promise<T> {
  const headers = await getAuthHeaders();
  const resp = await fetch(path, {
    ...init,
    headers: {
      ...headers,
      ...(init?.headers || {})
    }
  });
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok || data?.success === false) {
    throw new Error(data?.error || data?.message || `Request failed (${resp.status})`);
  }
  return data as T;
}

export async function fetchContributionPolicy(): Promise<{
  success: boolean;
  policy: ContributionPolicyConfig;
  achievementCatalog: AchievementThresholdConfig[];
}> {
  return apiRequest('/api/contributions/policy');
}

export async function fetchMemberContributionOverview(): Promise<MemberContributionOverviewResponse> {
  return apiRequest('/api/contributions/overview');
}

export async function fetchAnonymousLeaderboard(params: {
  category: LeaderboardCategory;
  page?: number;
  limit?: number;
  search?: string;
}): Promise<LeaderboardResponse> {
  const qs = new URLSearchParams();
  qs.set('category', params.category);
  if (params.page) qs.set('page', String(params.page));
  if (params.limit) qs.set('limit', String(params.limit));
  if (params.search) qs.set('search', params.search);
  return apiRequest(`/api/contributions/leaderboard?${qs.toString()}`);
}

export async function toggleLeaderboardOptOut(optedOut: boolean): Promise<{
  success: boolean;
  optedOut: boolean;
  publicAlias: string;
}> {
  return apiRequest('/api/contributions/opt-out', {
    method: 'POST',
    body: JSON.stringify({ optedOut })
  });
}

export async function purchaseSubscriptionWithBalanceViaApi(params: {
  tier: string;
  durationMonths: number;
  idempotencyKey?: string;
  expectedAmount?: number;
}): Promise<{
  success: boolean;
  idempotentReplay?: boolean;
  txId: string;
  memoId: string;
  transactionRef: string;
  newDeposit: number;
  newBorrowLimit: number;
  pricingSnapshot?: {
    offerId: string | null;
    offerTitle: string | null;
    basePrice: number;
    discountPercent: number;
    discountAmount: number;
    payableAmount: number;
    offerEndAt: string | null;
    pricingSnapshotAt: string;
  };
  record: ContributionRecord;
  member: ContributionMemberPrivate;
  bronzeReserveAvailable: number;
}> {
  return apiRequest('/api/contributions/purchase-with-balance', {
    method: 'POST',
    body: JSON.stringify(params)
  });
}

export async function submitExternalSubscriptionSlipViaApi(params: {
  tier: string;
  durationMonths: number;
  paymentMethod: 'bkash' | 'nagad' | 'desk' | 'Bkash' | 'Nagad' | 'Cash';
  accountNumber: string;
  transactionId?: string;
  expectedAmount?: number;
}): Promise<{
  success: boolean;
  txId: string;
  memoId: string;
  transactionId: string;
  status: 'pending';
  amount: number;
  pricingSnapshot?: {
    offerId: string | null;
    offerTitle: string | null;
    basePrice: number;
    discountPercent: number;
    discountAmount: number;
    payableAmount: number;
    offerEndAt: string | null;
    pricingSnapshotAt: string;
  };
  message: string;
}> {
  return apiRequest('/api/contributions/submit-external-slip', {
    method: 'POST',
    body: JSON.stringify(params)
  });
}

export async function fetchAdminContributionsDashboard(): Promise<AdminContributionsDashboardResponse> {
  return apiRequest('/api/admin/contributions/dashboard');
}

export async function verifySubscriptionTransactionViaApi(txId: string, notes?: string): Promise<{
  success: boolean;
  txId: string;
  memoId: string;
  verifiedContribution: number;
  bronzeReserveAdded: number;
  pricingVerification?: {
    expectedPayable: number;
    basePrice: number;
    discountPercent: number;
    discountAmount: number;
    offerId: string | null;
    offerTitle: string | null;
    offerEndAt: string | null;
    paidAmount: number;
    delta: number;
    isUnderpaid: boolean;
    honoredSnapshot: boolean;
    offerExpiredSinceSubmit: boolean;
  };
}> {
  return apiRequest('/api/admin/contributions/verify-transaction', {
    method: 'POST',
    body: JSON.stringify({ txId, notes })
  });
}

export async function refundSubscriptionContributionViaApi(params: {
  recordId: string;
  refundAmount: number;
  reason: string;
  creditWalletBalance: boolean;
}): Promise<{
  success: boolean;
  record: ContributionRecord;
  bronzeReversal: number;
  availableReserveBalance: number;
}> {
  return apiRequest('/api/admin/contributions/refund', {
    method: 'POST',
    body: JSON.stringify(params)
  });
}

export async function createBronzeSupportExpenditureViaApi(params: {
  amount: number;
  category: 'membership_subsidy' | 'emergency_waiver' | 'fee_relief' | 'onboarding_support';
  description: string;
  beneficiaryUid?: string;
}): Promise<{
  success: boolean;
  grant: BronzeSupportGrant;
  reserve: BronzeSupportReserveSummary;
}> {
  return apiRequest('/api/admin/contributions/bronze-reserve/expenditure', {
    method: 'POST',
    body: JSON.stringify(params)
  });
}

export async function adjustBronzeReserveViaApi(params: {
  mode: 'credit' | 'debit' | 'set_opening';
  amount: number;
  reason: string;
}): Promise<{
  success: boolean;
  reserve: BronzeSupportReserveSummary;
}> {
  return apiRequest('/api/admin/contributions/bronze-reserve/adjust', {
    method: 'POST',
    body: JSON.stringify(params)
  });
}

export async function updateContributionPolicyViaApi(
  policy: Partial<ContributionPolicyConfig>
): Promise<{
  success: boolean;
  policy: ContributionPolicyConfig;
}> {
  return apiRequest('/api/admin/contributions/policy', {
    method: 'POST',
    body: JSON.stringify(policy)
  });
}

export async function setAdminMemberVisibilityViaApi(uid: string, optedOut: boolean): Promise<{
  success: boolean;
  member: ContributionMemberPrivate;
}> {
  return apiRequest('/api/admin/contributions/member-visibility', {
    method: 'POST',
    body: JSON.stringify({ uid, optedOut })
  });
}

export async function createMigrationBackupViaApi(): Promise<{
  success: boolean;
  backup: any;
}> {
  return apiRequest('/api/admin/contributions/migration/backup', {
    method: 'POST',
    body: JSON.stringify({})
  });
}

export async function previewHistoricalMigrationViaApi(reconciledReserveBudget: number): Promise<{
  success: boolean;
  report: ContributionMigrationReport;
}> {
  return apiRequest('/api/admin/contributions/migration/preview', {
    method: 'POST',
    body: JSON.stringify({ reconciledReserveBudget })
  });
}

export async function executeHistoricalMigrationViaApi(reconciledReserveBudget: number): Promise<{
  success: boolean;
  report: ContributionMigrationReport;
}> {
  return apiRequest('/api/admin/contributions/migration/execute', {
    method: 'POST',
    body: JSON.stringify({ reconciledReserveBudget })
  });
}

export async function rollbackHistoricalMigrationViaApi(runId: string): Promise<{
  success: boolean;
  runId: string;
  removedRecords: number;
}> {
  return apiRequest('/api/admin/contributions/migration/rollback', {
    method: 'POST',
    body: JSON.stringify({ runId })
  });
}
