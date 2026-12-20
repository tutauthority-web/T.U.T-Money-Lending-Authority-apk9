import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArchiveRestore,
  Award,
  CheckCircle2,
  DatabaseBackup,
  Eye,
  EyeOff,
  FileCheck2,
  HeartHandshake,
  History,
  Landmark,
  Layers,
  Play,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Settings2,
  ShieldCheck,
  Sliders,
  Trophy,
  Undo2
} from 'lucide-react';
import { format } from 'date-fns';
import {
  adjustBronzeReserveViaApi,
  createBronzeSupportExpenditureViaApi,
  createMigrationBackupViaApi,
  executeHistoricalMigrationViaApi,
  fetchAdminContributionsDashboard,
  previewHistoricalMigrationViaApi,
  refundSubscriptionContributionViaApi,
  rollbackHistoricalMigrationViaApi,
  setAdminMemberVisibilityViaApi,
  updateContributionPolicyViaApi,
  verifySubscriptionTransactionViaApi,
  type AdminContributionsDashboardResponse
} from '../../utils/contributionApi';
import type {
  AchievementId,
  ContributionMigrationReport,
  ContributionRecord
} from '../../utils/contributionTypes';
import { resolveExpectedPayableFromSnapshot } from '../../utils/subscriptionPricing';

interface AdminContributionsViewProps {
  addToast: (title: string, body: string, type?: 'info' | 'success' | 'warning') => void;
  onViewMember?: (uid: string) => void;
  onOpenReservePool?: () => void;
}

type AdminContribSubTab =
  | 'overview'
  | 'bronze_reserve'
  | 'contribution_mgmt'
  | 'bronze_support'
  | 'historical_migration';

export const AdminContributionsView: React.FC<AdminContributionsViewProps> = ({
  addToast,
  onViewMember,
  onOpenReservePool
}) => {
  const [subTab, setSubTab] = useState<AdminContribSubTab>('overview');
  const [dashboard, setDashboard] = useState<AdminContributionsDashboardResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState<string | null>(null);

  // Overview search & refund modal
  const [recordSearch, setRecordSearch] = useState<string>('');
  const [refundTarget, setRefundTarget] = useState<ContributionRecord | null>(null);
  const [refundAmountInput, setRefundAmountInput] = useState<string>('');
  const [refundReasonInput, setRefundReasonInput] = useState<string>('');
  const [refundCreditWallet, setRefundCreditWallet] = useState<boolean>(true);

  // Bronze Reserve Adjustment form
  const [adjMode, setAdjMode] = useState<'credit' | 'debit' | 'set_opening'>('credit');
  const [adjAmount, setAdjAmount] = useState<string>('');
  const [adjReason, setAdjReason] = useState<string>('');

  // Policy & Achievements editor
  const [bronzePctInput, setBronzePctInput] = useState<string>('25');
  const [lateBufferIncluded, setLateBufferIncluded] = useState<boolean>(false);
  const [thresholdInputs, setThresholdInputs] = useState<Record<AchievementId, string>>({
    first_contribution: '1',
    consistent_supporter: '3',
    silver_contributor: '250',
    gold_contributor: '600',
    lifetime_supporter: '1500'
  });
  const [adminBoardTab, setAdminBoardTab] = useState<'since_joining' | 'this_month' | 'this_year'>('since_joining');
  const [memberSearch, setMemberSearch] = useState<string>('');

  // Bronze Support Grant form
  const [grantAmount, setGrantAmount] = useState<string>('');
  const [grantCategory, setGrantCategory] = useState<
    'membership_subsidy' | 'emergency_waiver' | 'fee_relief' | 'onboarding_support'
  >('membership_subsidy');
  const [grantBeneficiaryUid, setGrantBeneficiaryUid] = useState<string>('');
  const [grantDescription, setGrantDescription] = useState<string>('');

  // Historical Migration states
  const [reconciledBudgetInput, setReconciledBudgetInput] = useState<string>('0');
  const [migrationPreview, setMigrationPreview] = useState<ContributionMigrationReport | null>(null);
  const [migFilter, setMigFilter] = useState<'all' | 'importable' | 'skipped' | 'duplicated' | 'unresolved'>('all');

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await fetchAdminContributionsDashboard();
      setDashboard(data);
      setBronzePctInput(String(data.policy.bronzeSupportAllocationPercent));
      setLateBufferIncluded(Boolean(data.policy.lateBufferIncludedInContribution));
      setThresholdInputs({
        first_contribution: String(data.policy.achievementThresholds.first_contribution ?? 1),
        consistent_supporter: String(data.policy.achievementThresholds.consistent_supporter ?? 3),
        silver_contributor: String(data.policy.achievementThresholds.silver_contributor ?? 250),
        gold_contributor: String(data.policy.achievementThresholds.gold_contributor ?? 600),
        lifetime_supporter: String(data.policy.achievementThresholds.lifetime_supporter ?? 1500)
      });
    } catch (err: any) {
      setError(err?.message || 'Failed to load Contribution & Reserve Administration.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadDashboard();
  }, [loadDashboard]);

  const handleVerifyPendingTx = async (txId: string, memberName: string, amount: number) => {
    setBusyAction(`verify_${txId}`);
    try {
      const res = await verifySubscriptionTransactionViaApi(txId, 'Verified from Subscriptions & Contributions Admin Desk');
      addToast(
        'Subscription Verified',
        `Verified ৳${amount.toLocaleString()} for ${memberName}. Bronze Reserve +৳${res.bronzeReserveAdded.toLocaleString()}.`,
        'success'
      );
      await loadDashboard();
    } catch (err: any) {
      addToast('Verification Failed', err?.message || 'Could not verify payment.', 'warning');
    } finally {
      setBusyAction(null);
    }
  };

  const handleRefundSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!refundTarget) return;
    const amt = Number(refundAmountInput);
    if (!Number.isFinite(amt) || amt <= 0) {
      addToast('Invalid Amount', 'Enter a positive refund amount.', 'warning');
      return;
    }
    setBusyAction('refund');
    try {
      const res = await refundSubscriptionContributionViaApi({
        recordId: refundTarget.recordId,
        refundAmount: amt,
        reason: refundReasonInput.trim(),
        creditWalletBalance: refundCreditWallet
      });
      addToast(
        'Refund Processed',
        `Refunded ৳${amt.toLocaleString()} (Bronze Reserve reversed: ৳${res.bronzeReversal.toLocaleString()}).`,
        'success'
      );
      setRefundTarget(null);
      setRefundAmountInput('');
      setRefundReasonInput('');
      await loadDashboard();
    } catch (err: any) {
      addToast('Refund Failed', err?.message || 'Could not execute refund.', 'warning');
    } finally {
      setBusyAction(null);
    }
  };

  const handleReserveAdjustment = async (e: React.FormEvent) => {
    e.preventDefault();
    const amt = Number(adjAmount);
    if (!Number.isFinite(amt) || amt <= 0 || adjReason.trim().length < 5) {
      addToast('Validation Error', 'Enter a positive amount and audit reason (min 5 chars).', 'warning');
      return;
    }
    setBusyAction('adjust_reserve');
    try {
      await adjustBronzeReserveViaApi({
        mode: adjMode,
        amount: amt,
        reason: adjReason.trim()
      });
      addToast('Bronze Reserve Updated', 'Reserve ledger updated with immutable audit trail.', 'success');
      setAdjAmount('');
      setAdjReason('');
      await loadDashboard();
    } catch (err: any) {
      addToast('Adjustment Rejected', err?.message || 'Adjustment failed.', 'warning');
    } finally {
      setBusyAction(null);
    }
  };

  const handleSavePolicy = async (e: React.FormEvent) => {
    e.preventDefault();
    const bronzePct = Number(bronzePctInput);
    if (!Number.isFinite(bronzePct) || bronzePct < 0 || bronzePct > 100) {
      addToast('Invalid Split', 'Bronze Support Reserve percentage must be between 0 and 100.', 'warning');
      return;
    }
    setBusyAction('policy');
    try {
      await updateContributionPolicyViaApi({
        bronzeSupportAllocationPercent: bronzePct,
        lendingPoolAllocationPercent: Math.round((100 - bronzePct) * 100) / 100,
        lateBufferIncludedInContribution: lateBufferIncluded,
        achievementThresholds: {
          first_contribution: Math.max(1, Number(thresholdInputs.first_contribution) || 1),
          consistent_supporter: Math.max(1, Number(thresholdInputs.consistent_supporter) || 3),
          silver_contributor: Math.max(1, Number(thresholdInputs.silver_contributor) || 250),
          gold_contributor: Math.max(1, Number(thresholdInputs.gold_contributor) || 600),
          lifetime_supporter: Math.max(1, Number(thresholdInputs.lifetime_supporter) || 1500)
        }
      });
      addToast('Policy Saved', 'Allocation split and achievement thresholds updated.', 'success');
      await loadDashboard();
    } catch (err: any) {
      addToast('Save Failed', err?.message || 'Could not update policy.', 'warning');
    } finally {
      setBusyAction(null);
    }
  };

  const handleToggleMemberVisibility = async (uid: string, currentOptedOut: boolean, alias: string) => {
    setBusyAction(`vis_${uid}`);
    try {
      await setAdminMemberVisibilityViaApi(uid, !currentOptedOut);
      addToast(
        'Visibility Updated',
        `${alias} is now ${!currentOptedOut ? 'opted out (hidden)' : 'visible'} on public leaderboards.`,
        'info'
      );
      await loadDashboard();
    } catch (err: any) {
      addToast('Update Failed', err?.message || 'Could not toggle visibility.', 'warning');
    } finally {
      setBusyAction(null);
    }
  };

  const handleCreateGrant = async (e: React.FormEvent) => {
    e.preventDefault();
    const amt = Number(grantAmount);
    if (!Number.isFinite(amt) || amt <= 0 || grantDescription.trim().length < 4) {
      addToast('Validation Error', 'Enter a positive support expenditure amount and clear description.', 'warning');
      return;
    }
    setBusyAction('grant');
    try {
      const res = await createBronzeSupportExpenditureViaApi({
        amount: amt,
        category: grantCategory,
        description: grantDescription.trim(),
        beneficiaryUid: grantBeneficiaryUid || undefined
      });
      addToast(
        'Support Disbursed',
        `Recorded ৳${amt.toLocaleString()} Bronze support expenditure. Remaining Reserve: ৳${res.reserve.availableBalance.toLocaleString()}.`,
        'success'
      );
      setGrantAmount('');
      setGrantDescription('');
      setGrantBeneficiaryUid('');
      await loadDashboard();
    } catch (err: any) {
      addToast('Disbursement Rejected', err?.message || 'Expenditure failed.', 'warning');
    } finally {
      setBusyAction(null);
    }
  };

  const handleBackupSnapshot = async () => {
    setBusyAction('backup');
    try {
      const res = await createMigrationBackupViaApi();
      addToast('Backup Snapshot Saved', `Saved pre-migration backup ${res.backup.backupId}.`, 'success');
    } catch (err: any) {
      addToast('Backup Failed', err?.message || 'Could not save snapshot.', 'warning');
    } finally {
      setBusyAction(null);
    }
  };

  const handlePreviewMigration = async () => {
    setBusyAction('mig_preview');
    try {
      const budget = Math.max(0, Number(reconciledBudgetInput) || 0);
      const res = await previewHistoricalMigrationViaApi(budget);
      setMigrationPreview(res.report);
      addToast(
        'Dry-Run Preview Ready',
        `Found ${res.report.importedCount} importable, ${res.report.skippedCount} skipped, ${res.report.duplicatedCount} duplicated, ${res.report.unresolvedCount} unresolved.`,
        'info'
      );
    } catch (err: any) {
      addToast('Preview Failed', err?.message || 'Could not inspect historical records.', 'warning');
    } finally {
      setBusyAction(null);
    }
  };

  const handleExecuteMigration = async () => {
    setBusyAction('mig_exec');
    try {
      const budget = Math.max(0, Number(reconciledBudgetInput) || 0);
      const res = await executeHistoricalMigrationViaApi(budget);
      setMigrationPreview(res.report);
      addToast(
        'Migration Completed',
        `Imported ${res.report.importedCount} verified historical records. Reconciled reserve added: ৳${res.report.reconciledReserveTotal.toLocaleString()}.`,
        'success'
      );
      await loadDashboard();
    } catch (err: any) {
      addToast('Migration Failed', err?.message || 'Migration execution failed.', 'warning');
    } finally {
      setBusyAction(null);
    }
  };

  const handleRollbackMigration = async (runId: string) => {
    setBusyAction(`rb_${runId}`);
    try {
      const res = await rollbackHistoricalMigrationViaApi(runId);
      addToast(
        'Migration Rolled Back',
        `Reversed run ${runId} (${res.removedRecords} imported contribution records removed).`,
        'info'
      );
      await loadDashboard();
    } catch (err: any) {
      addToast('Rollback Failed', err?.message || 'Rollback rejected.', 'warning');
    } finally {
      setBusyAction(null);
    }
  };

  const filteredRecords = useMemo(() => {
    if (!dashboard?.contributionRecords) return [];
    const q = recordSearch.trim().toLowerCase();
    if (!q) return dashboard.contributionRecords;
    return dashboard.contributionRecords.filter(
      (r) =>
        r.publicAlias.toLowerCase().includes(q) ||
        r.paymentRef.toLowerCase().includes(q) ||
        r.plan.toLowerCase().includes(q) ||
        r.status.toLowerCase().includes(q)
    );
  }, [dashboard?.contributionRecords, recordSearch]);

  const filteredMembers = useMemo(() => {
    if (!dashboard?.members) return [];
    const q = memberSearch.trim().toLowerCase();
    if (!q) return dashboard.members;
    return dashboard.members.filter(
      (m) =>
        m.memberName.toLowerCase().includes(q) ||
        m.publicAlias.toLowerCase().includes(q) ||
        m.memberEmail.toLowerCase().includes(q) ||
        m.memberId.toLowerCase().includes(q)
    );
  }, [dashboard?.members, memberSearch]);

  const filteredPreviewItems = useMemo(() => {
    if (!migrationPreview) return [];
    if (migFilter === 'all') return migrationPreview.items;
    return migrationPreview.items.filter((i) => i.classification === migFilter);
  }, [migrationPreview, migFilter]);

  if (loading && !dashboard) {
    return (
      <div className="space-y-4 w-full max-w-7xl mx-auto">
        <div className="h-14 rounded-xl bg-[#0C152E] border border-[#16274E] animate-pulse" />
        <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-24 rounded-xl bg-[#0C152E] border border-[#16274E] animate-pulse" />
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-5 w-full max-w-7xl mx-auto animate-fadeIn">
      {/* Header & Sub-Navigation */}
      <div className="bg-[#0C152E]/95 border border-[#16274E]/90 rounded-2xl p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-amber-500/10 border border-amber-500/30 flex items-center justify-center text-amber-400 shrink-0">
            <Trophy className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-base font-bold text-white">Subscriptions, Contributions &amp; Bronze Support Reserve</h2>
            <p className="text-xs text-slate-400">
              Segregated contribution accounting, payment verification &amp; refunds, anonymous alias governance, and historical migration
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {onOpenReservePool && (
            <button
              type="button"
              onClick={onOpenReservePool}
              className="px-3 py-2 rounded-xl bg-[#090F24] border border-[#16274E] text-xs font-semibold text-slate-300 hover:text-white cursor-pointer flex items-center gap-1.5"
            >
              <Landmark className="w-3.5 h-3.5 text-amber-400" />
              <span>Primary Lending Pool</span>
            </button>
          )}
          <button
            type="button"
            onClick={loadDashboard}
            className="px-3 py-2 rounded-xl bg-[#132247] border border-amber-500/30 text-xs font-semibold text-amber-300 hover:bg-[#1A2F63] cursor-pointer flex items-center gap-1.5"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {error && (
        <div className="p-4 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-200 flex items-center justify-between">
          <span>{error}</span>
          <button type="button" onClick={loadDashboard} className="px-3 py-1 rounded bg-rose-500/20 font-bold cursor-pointer">
            Retry
          </button>
        </div>
      )}

      {/* Sub-Tabs */}
      <div className="flex flex-wrap gap-2">
        {[
          { id: 'overview', label: 'Subscription Overview', icon: Award },
          { id: 'bronze_reserve', label: 'Bronze Support Reserve', icon: Landmark },
          { id: 'contribution_mgmt', label: 'Contribution & Policy', icon: Sliders },
          { id: 'bronze_support', label: 'Bronze Support Grants', icon: HeartHandshake },
          { id: 'historical_migration', label: 'Historical Migration', icon: History }
        ].map((tab) => {
          const Icon = tab.icon;
          const active = subTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setSubTab(tab.id as AdminContribSubTab)}
              className={`px-3.5 py-2 rounded-xl text-xs font-semibold border flex items-center gap-1.5 transition cursor-pointer ${
                active
                  ? 'bg-amber-400 text-slate-950 border-amber-400'
                  : 'bg-[#0C152E] text-slate-300 border-[#16274E] hover:border-amber-500/30 hover:text-white'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {dashboard && (
        <>
          {/* =============================================================== */}
          {/* SUB-TAB 1: SUBSCRIPTION OVERVIEW + PENDING VERIFICATION + REFUNDS*/}
          {/* =============================================================== */}
          {subTab === 'overview' && (
            <div className="space-y-5">
              {/* 5 Overview Metrics */}
              <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
                <div className="p-4 rounded-xl bg-[#0C152E] border border-[#16274E]">
                  <div className="text-[11px] text-slate-400">Verified Revenue</div>
                  <div className="text-xl font-black font-mono text-white tabular-nums mt-1">
                    ৳{dashboard.subscriptionOverview.totalVerifiedRevenue.toLocaleString()}
                  </div>
                  <div className="text-[10.5px] font-mono text-emerald-400 mt-0.5 tabular-nums">
                    {dashboard.subscriptionOverview.verifiedPaymentsCount} verified tx
                  </div>
                </div>

                <div className="p-4 rounded-xl bg-[#0C152E] border border-[#16274E]">
                  <div className="text-[11px] text-slate-400">Monthly Revenue</div>
                  <div className="text-xl font-black font-mono text-white tabular-nums mt-1">
                    ৳{dashboard.subscriptionOverview.monthlyRevenue.toLocaleString()}
                  </div>
                </div>

                <div className="p-4 rounded-xl bg-[#0C152E] border border-[#16274E]">
                  <div className="text-[11px] text-slate-400">Yearly Revenue</div>
                  <div className="text-xl font-black font-mono text-white tabular-nums mt-1">
                    ৳{dashboard.subscriptionOverview.yearlyRevenue.toLocaleString()}
                  </div>
                </div>

                <div className="p-4 rounded-xl bg-[#0C152E] border border-[#16274E]">
                  <div className="text-[11px] text-slate-400">Refunds Issued</div>
                  <div className="text-xl font-black font-mono text-rose-400 tabular-nums mt-1">
                    ৳{dashboard.subscriptionOverview.totalRefunds.toLocaleString()}
                  </div>
                </div>

                <div className="p-4 rounded-xl bg-[#0C152E] border border-amber-500/30">
                  <div className="text-[11px] text-amber-300">Bronze Reserve Balance</div>
                  <div className="text-xl font-black font-mono text-amber-300 tabular-nums mt-1">
                    ৳{dashboard.bronzeSupportReserve.availableBalance.toLocaleString()}
                  </div>
                  <div className="text-[10.5px] font-mono text-slate-400 mt-0.5">Segregated Fund</div>
                </div>
              </div>

              {/* Plan Breakdown */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                {(['bronze', 'silver', 'gold'] as const).map((tier) => {
                  const row = dashboard.subscriptionOverview.planBreakdown[tier] || {
                    count: 0,
                    grossAmount: 0,
                    netAmount: 0
                  };
                  return (
                    <div key={tier} className="p-4 rounded-xl bg-[#091022] border border-[#16274E] flex items-center justify-between">
                      <div>
                        <div className="text-xs font-bold uppercase text-amber-300">{tier} Tier</div>
                        <div className="text-[11px] text-slate-400 font-mono mt-0.5 tabular-nums">
                          {row.count} verified records
                        </div>
                      </div>
                      <div className="text-right font-mono">
                        <div className="text-base font-black text-white tabular-nums">
                          ৳{row.netAmount.toLocaleString()}
                        </div>
                        <div className="text-[10px] text-slate-400 tabular-nums">
                          Gross: ৳{row.grossAmount.toLocaleString()}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Pending Subscription Slips Awaiting Verification */}
              {dashboard.pendingSubscriptionTransactions.length > 0 && (
                <div className="bg-[#0C152E] border border-amber-500/35 rounded-2xl p-4 sm:p-5 space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-bold text-amber-300 flex items-center gap-2">
                      <FileCheck2 className="w-4 h-4" />
                      <span>Pending Subscription Slips ({dashboard.pendingSubscriptionTransactions.length})</span>
                    </h3>
                    <span className="text-[11px] text-slate-400">
                      Not counted in contributions or reserves until verified
                    </span>
                  </div>

                  <div className="space-y-2">
                    {dashboard.pendingSubscriptionTransactions.map((tx) => {
                      const ver = resolveExpectedPayableFromSnapshot(tx);
                      return (
                      <div
                        key={tx.id}
                        className="p-3 rounded-xl bg-[#090F24] border border-[#16274E] flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
                      >
                        <div>
                          <div className="font-bold text-white">
                            {tx.userName} · <span className="uppercase text-amber-300">{tx.subscriptionTier || 'silver'}</span> ({tx.subscriptionMonths || 1}mo)
                          </div>
                          <div className="text-[11px] font-mono text-slate-400 mt-0.5 tabular-nums">
                            ৳{(Number(tx.amount) || 0).toLocaleString()} via {tx.method} · Trx: {tx.transactionId} · Memo: {tx.memoId || '—'}
                          </div>
                          {ver.honoredSnapshot && (
                            <div className="text-[10.5px] text-slate-300 mt-0.5 tabular-nums">
                              Base ৳{ver.basePrice.toLocaleString()}
                              {ver.discountPercent > 0 && (
                                <span className="text-emerald-300 font-semibold">
                                  {' '}· −{ver.discountPercent}% ({ver.offerTitle || 'Offer'})
                                </span>
                              )}
                              {' '}· Expected <strong className="text-emerald-300">৳{ver.expectedPayable.toLocaleString()}</strong>
                              {ver.isUnderpaid ? (
                                <span className="text-rose-400 font-semibold ml-1.5">Underpaid</span>
                              ) : (
                                <span className="text-emerald-400 font-semibold ml-1.5">✓ Exact</span>
                              )}
                              {ver.offerExpiredSinceSubmit && (
                                <span className="text-amber-300 ml-1.5">(Expired after submit — honored)</span>
                              )}
                            </div>
                          )}
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          {onViewMember && tx.userId && (
                            <button
                              type="button"
                              onClick={() => onViewMember(tx.userId)}
                              className="px-3 py-1.5 rounded-lg bg-slate-800 text-slate-300 hover:text-white text-xs font-semibold cursor-pointer"
                            >
                              Member
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={busyAction === `verify_${tx.id}`}
                            onClick={() => handleVerifyPendingTx(tx.id, tx.userName || 'Member', Number(tx.amount) || 0)}
                            className="px-3.5 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-xs cursor-pointer disabled:opacity-50"
                          >
                            {busyAction === `verify_${tx.id}` ? 'Verifying...' : 'Verify & Allocate'}
                          </button>
                        </div>
                      </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Contribution Records Table with Partial/Full Refund Support */}
              <div className="bg-[#0C152E] border border-[#16274E] rounded-2xl p-4 sm:p-5 space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <h3 className="text-sm font-bold text-white">Verified Contribution Records &amp; Refunds</h3>
                  <div className="relative w-full sm:w-64">
                    <Search className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={recordSearch}
                      onChange={(e) => setRecordSearch(e.target.value)}
                      placeholder="Filter alias, ref, plan..."
                      className="w-full h-9 pl-8 pr-3 rounded-xl bg-[#090F24] border border-[#16274E] text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-amber-400/50"
                    />
                  </div>
                </div>

                <div className="overflow-x-auto rounded-xl border border-[#16274E]">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="bg-[#090F24] border-b border-[#16274E] text-[10.5px] font-mono uppercase text-slate-400">
                        <th className="py-2.5 px-3">Date / Ref</th>
                        <th className="py-2.5 px-3">Member / Alias</th>
                        <th className="py-2.5 px-3">Plan</th>
                        <th className="py-2.5 px-3">Gross / Net</th>
                        <th className="py-2.5 px-3">Bronze Share</th>
                        <th className="py-2.5 px-3">Status</th>
                        <th className="py-2.5 px-3 text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#16274E]/60">
                      {filteredRecords.slice(0, 60).map((rec) => {
                        const memberMatch = dashboard.members.find((m) => m.uid === rec.userId);
                        return (
                          <tr key={rec.recordId} className="hover:bg-white/[0.02]">
                            <td className="py-2.5 px-3 font-mono text-slate-300">
                              <div>{String(rec.verifiedAt || '').slice(0, 10)}</div>
                              <div className="text-[10px] text-slate-500">{rec.paymentRef}</div>
                            </td>
                            <td className="py-2.5 px-3">
                              <div className="font-semibold text-white">{memberMatch?.memberName || rec.userId}</div>
                              <div className="text-[10.5px] font-mono text-amber-300">{rec.publicAlias}</div>
                            </td>
                            <td className="py-2.5 px-3 uppercase font-mono text-slate-200">
                              {rec.plan} {rec.isHistorical && <span className="text-[9.5px] text-blue-300">(HIST)</span>}
                            </td>
                            <td className="py-2.5 px-3 font-mono tabular-nums">
                              <div className="text-white font-bold">৳{rec.netVerifiedAmount.toLocaleString()}</div>
                              {rec.refundedAmount > 0 && (
                                <div className="text-[10px] text-rose-400">Refunded: ৳{rec.refundedAmount.toLocaleString()}</div>
                              )}
                            </td>
                            <td className="py-2.5 px-3 font-mono text-amber-300 tabular-nums">
                              ৳{rec.bronzeSupportAmount.toLocaleString()}
                            </td>
                            <td className="py-2.5 px-3 font-mono uppercase text-[10px]">
                              <span
                                className={`px-2 py-0.5 rounded border ${
                                  rec.status === 'verified'
                                    ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                                    : rec.status === 'partially_refunded'
                                    ? 'bg-amber-500/15 text-amber-300 border-amber-500/30'
                                    : 'bg-rose-500/15 text-rose-300 border-rose-500/30'
                                }`}
                              >
                                {rec.status}
                              </span>
                            </td>
                            <td className="py-2.5 px-3 text-right">
                              {rec.netVerifiedAmount > 0 && rec.status !== 'refunded' && rec.status !== 'reversed' ? (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setRefundTarget(rec);
                                    setRefundAmountInput(String(rec.netVerifiedAmount));
                                    setRefundReasonInput('');
                                  }}
                                  className="px-2.5 py-1 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 border border-rose-500/30 font-semibold text-[11px] cursor-pointer"
                                >
                                  Refund
                                </button>
                              ) : (
                                <span className="text-slate-500 text-[10.5px]">Settled</span>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                      {filteredRecords.length === 0 && (
                        <tr>
                          <td colSpan={7} className="py-6 text-center text-slate-400">
                            No contribution records recorded yet.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* =============================================================== */}
          {/* SUB-TAB 2: BRONZE SUPPORT RESERVE LEDGER & ADJUSTMENTS          */}
          {/* =============================================================== */}
          {subTab === 'bronze_reserve' && (
            <div className="space-y-5">
              {/* Accounting Equation Breakdown */}
              <div className="bg-[#0C152E] border border-amber-500/30 rounded-2xl p-4 sm:p-5 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-[#16274E]">
                  <div>
                    <h3 className="text-sm font-bold text-white flex items-center gap-2">
                      <ShieldCheck className="w-4 h-4 text-amber-400" />
                      <span>Segregated Bronze Support Reserve</span>
                    </h3>
                    <p className="text-[11px] text-slate-400 mt-0.5">
                      Strictly isolated from member wallet deposits, primary lending reserve, loan balances, and repayments.
                    </p>
                  </div>
                  <div className="text-right font-mono">
                    <div className="text-[10px] uppercase text-amber-300">Available Reserve Balance</div>
                    <div className="text-2xl font-black text-amber-300 tabular-nums">
                      ৳{dashboard.bronzeSupportReserve.availableBalance.toLocaleString()}
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-2 md:grid-cols-6 gap-3">
                  {[
                    { label: 'Opening Balance', val: dashboard.bronzeSupportReserve.openingBalance, cls: 'text-white' },
                    { label: 'Verified Allocations', val: dashboard.bronzeSupportReserve.totalAllocations, cls: 'text-emerald-400' },
                    { label: 'Historical Allocations', val: dashboard.bronzeSupportReserve.historicalAllocations, cls: 'text-blue-400' },
                    { label: 'Expenditures', val: -dashboard.bronzeSupportReserve.totalExpenditures, cls: 'text-amber-300' },
                    { label: 'Refunds Reversed', val: -dashboard.bronzeSupportReserve.totalRefundsReversed, cls: 'text-rose-400' },
                    { label: 'Net Adjustments', val: dashboard.bronzeSupportReserve.totalAdjustments, cls: 'text-slate-200' }
                  ].map((cell) => (
                    <div key={cell.label} className="p-3 rounded-xl bg-[#090F24] border border-[#16274E]">
                      <div className="text-[10.5px] text-slate-400">{cell.label}</div>
                      <div className={`text-base font-black font-mono tabular-nums mt-1 ${cell.cls}`}>
                        {cell.val < 0 ? `-৳${Math.abs(cell.val).toLocaleString()}` : `৳${cell.val.toLocaleString()}`}
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Authorized Reserve Adjustment Form */}
              <form
                onSubmit={handleReserveAdjustment}
                className="bg-[#0C152E] border border-[#16274E] rounded-2xl p-4 sm:p-5 space-y-3"
              >
                <h3 className="text-sm font-bold text-white flex items-center gap-2">
                  <Settings2 className="w-4 h-4 text-amber-400" />
                  <span>Admin-Approved Reserve Adjustment (Audit Logged)</span>
                </h3>

                <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
                  <div>
                    <label className="text-[10.5px] font-mono uppercase text-slate-400 block mb-1">Mode</label>
                    <select
                      value={adjMode}
                      onChange={(e) => setAdjMode(e.target.value as any)}
                      className="w-full h-10 px-3 rounded-xl bg-[#090F24] border border-[#16274E] text-xs text-white"
                    >
                      <option value="credit">Credit (+)</option>
                      <option value="debit">Debit (-)</option>
                      <option value="set_opening">Set Opening Balance</option>
                    </select>
                  </div>

                  <div>
                    <label className="text-[10.5px] font-mono uppercase text-slate-400 block mb-1">Amount (৳ BDT)</label>
                    <input
                      type="number"
                      min="1"
                      step="0.01"
                      value={adjAmount}
                      onChange={(e) => setAdjAmount(e.target.value)}
                      placeholder="e.g. 500"
                      className="w-full h-10 px-3 rounded-xl bg-[#090F24] border border-[#16274E] text-xs font-mono text-white"
                    />
                  </div>

                  <div className="md:col-span-2">
                    <label className="text-[10.5px] font-mono uppercase text-slate-400 block mb-1">Mandatory Audit Reason</label>
                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={adjReason}
                        onChange={(e) => setAdjReason(e.target.value)}
                        placeholder="State governance authorization reason..."
                        className="flex-1 h-10 px-3 rounded-xl bg-[#090F24] border border-[#16274E] text-xs text-white"
                      />
                      <button
                        type="submit"
                        disabled={busyAction === 'adjust_reserve'}
                        className="px-4 h-10 rounded-xl bg-amber-400 text-slate-950 font-bold text-xs cursor-pointer disabled:opacity-50"
                      >
                        {busyAction === 'adjust_reserve' ? 'Applying...' : 'Apply'}
                      </button>
                    </div>
                  </div>
                </div>
              </form>

              {/* Reserve Transaction Ledger */}
              <div className="bg-[#0C152E] border border-[#16274E] rounded-2xl p-4 sm:p-5 space-y-3">
                <h3 className="text-sm font-bold text-white">Bronze Support Reserve Transaction Journal</h3>
                <div className="overflow-x-auto rounded-xl border border-[#16274E]">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="bg-[#090F24] border-b border-[#16274E] text-[10.5px] font-mono uppercase text-slate-400">
                        <th className="py-2.5 px-3">Timestamp</th>
                        <th className="py-2.5 px-3">Type</th>
                        <th className="py-2.5 px-3">Reason / Reference</th>
                        <th className="py-2.5 px-3">Delta</th>
                        <th className="py-2.5 px-3">Balance After</th>
                        <th className="py-2.5 px-3 text-right">Actor</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#16274E]/60">
                      {dashboard.ledgerEntries.map((entry) => (
                        <tr key={entry.entryId} className="hover:bg-white/[0.02]">
                          <td className="py-2.5 px-3 font-mono text-slate-300 whitespace-nowrap">
                            {String(entry.timestamp || '').slice(0, 16).replace('T', ' ')}
                          </td>
                          <td className="py-2.5 px-3 font-mono uppercase text-[10.5px] text-amber-300">
                            {entry.type.replace('_', ' ')}
                          </td>
                          <td className="py-2.5 px-3 text-slate-200">
                            <div>{entry.reason}</div>
                            <div className="text-[10px] font-mono text-slate-500">Ref: {entry.referenceId}</div>
                          </td>
                          <td
                            className={`py-2.5 px-3 font-mono font-bold tabular-nums ${
                              entry.signedDelta >= 0 ? 'text-emerald-400' : 'text-rose-400'
                            }`}
                          >
                            {entry.signedDelta >= 0 ? `+৳${entry.signedDelta.toLocaleString()}` : `-৳${Math.abs(entry.signedDelta).toLocaleString()}`}
                          </td>
                          <td className="py-2.5 px-3 font-mono font-bold text-white tabular-nums">
                            ৳{entry.balanceAfter.toLocaleString()}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono text-slate-400 text-[11px]">
                            {entry.actorEmail || entry.actorUid || 'System'}
                          </td>
                        </tr>
                      ))}
                      {dashboard.ledgerEntries.length === 0 && (
                        <tr>
                          <td colSpan={6} className="py-6 text-center text-slate-400">
                            No Bronze Support Reserve ledger movements yet.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* =============================================================== */}
          {/* SUB-TAB 3: CONTRIBUTION MANAGEMENT, POLICY & LEADERBOARDS       */}
          {/* =============================================================== */}
          {subTab === 'contribution_mgmt' && (
            <div className="space-y-5">
              {/* Allocation Policy & Achievement Threshold Configurator */}
              <form
                onSubmit={handleSavePolicy}
                className="bg-[#0C152E] border border-[#16274E] rounded-2xl p-4 sm:p-5 space-y-4"
              >
                <div className="flex items-center justify-between pb-3 border-b border-[#16274E]">
                  <div>
                    <h3 className="text-sm font-bold text-white">Allocation Split &amp; Achievement Thresholds</h3>
                    <p className="text-[11px] text-slate-400">
                      Configure exact split disclosed to members before purchase and milestone thresholds.
                    </p>
                  </div>
                  <button
                    type="submit"
                    disabled={busyAction === 'policy'}
                    className="px-4 py-2 rounded-xl bg-amber-400 text-slate-950 font-bold text-xs flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    <Save className="w-3.5 h-3.5" />
                    <span>{busyAction === 'policy' ? 'Saving...' : 'Save Policy'}</span>
                  </button>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <div>
                    <label className="text-[10.5px] font-mono uppercase text-slate-400 block mb-1">
                      Bronze Support Reserve Share (%)
                    </label>
                    <input
                      type="number"
                      min="0"
                      max="100"
                      step="0.5"
                      value={bronzePctInput}
                      onChange={(e) => setBronzePctInput(e.target.value)}
                      className="w-full h-10 px-3 rounded-xl bg-[#090F24] border border-[#16274E] text-xs font-mono text-white"
                    />
                  </div>
                  <div>
                    <label className="text-[10.5px] font-mono uppercase text-slate-400 block mb-1">
                      Zero-Usury Lending Pool Share (%)
                    </label>
                    <div className="h-10 px-3 rounded-xl bg-[#090F24]/70 border border-[#16274E] text-xs font-mono text-emerald-400 flex items-center">
                      {Math.max(0, Math.round((100 - (Number(bronzePctInput) || 0)) * 100) / 100)}%
                    </div>
                  </div>
                  <div className="flex items-center gap-2.5 pt-4">
                    <input
                      id="lateBufferCheck"
                      type="checkbox"
                      checked={lateBufferIncluded}
                      onChange={(e) => setLateBufferIncluded(e.target.checked)}
                      className="w-4 h-4 accent-amber-400"
                    />
                    <label htmlFor="lateBufferCheck" className="text-xs text-slate-200 cursor-pointer">
                      Include ৳10 refundable late buffer in contribution total
                    </label>
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 pt-2">
                  {dashboard.achievementCatalog.map((item) => (
                    <div key={item.id} className="p-3 rounded-xl bg-[#090F24] border border-[#16274E]">
                      <label className="text-[10px] font-bold text-slate-300 block mb-1">{item.title}</label>
                      <input
                        type="number"
                        min="1"
                        value={thresholdInputs[item.id]}
                        onChange={(e) =>
                          setThresholdInputs((prev) => ({ ...prev, [item.id]: e.target.value }))
                        }
                        className="w-full h-8 px-2.5 rounded-lg bg-[#0C152E] border border-[#16274E] text-xs font-mono text-amber-300"
                      />
                      <span className="text-[9.5px] font-mono text-slate-500 mt-1 block">{item.metric}</span>
                    </div>
                  ))}
                </div>
              </form>

              {/* Admin Leaderboards Preview */}
              <div className="bg-[#0C152E] border border-[#16274E] rounded-2xl p-4 sm:p-5 space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <h3 className="text-sm font-bold text-white">Public Leaderboard Standings (Anonymous Aliases)</h3>
                  <div className="flex gap-1.5">
                    {(['since_joining', 'this_month', 'this_year'] as const).map((k) => (
                      <button
                        key={k}
                        type="button"
                        onClick={() => setAdminBoardTab(k)}
                        className={`px-3 py-1 rounded-lg text-xs font-semibold cursor-pointer ${
                          adminBoardTab === k ? 'bg-amber-400 text-slate-950' : 'bg-[#090F24] text-slate-300'
                        }`}
                      >
                        {k === 'since_joining' ? 'Lifetime' : k === 'this_month' ? 'Monthly' : 'Yearly'}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="overflow-x-auto rounded-xl border border-[#16274E]">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="bg-[#090F24] border-b border-[#16274E] text-[10.5px] font-mono uppercase text-slate-400">
                        <th className="py-2 px-3">Rank</th>
                        <th className="py-2 px-3">Public Alias</th>
                        <th className="py-2 px-3">Lifetime</th>
                        <th className="py-2 px-3">Monthly</th>
                        <th className="py-2 px-3">Yearly</th>
                        <th className="py-2 px-3 text-right">Bronze Reserve</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#16274E]/60">
                      {(dashboard.leaderboards[adminBoardTab] || []).slice(0, 25).map((row) => (
                        <tr key={`${row.rank}-${row.publicAlias}`}>
                          <td className="py-2 px-3 font-mono font-bold text-amber-300">#{row.rank}</td>
                          <td className="py-2 px-3 font-mono text-white">{row.publicAlias}</td>
                          <td className="py-2 px-3 font-mono tabular-nums text-white">৳{row.lifetimeVerifiedAmount.toLocaleString()}</td>
                          <td className="py-2 px-3 font-mono tabular-nums text-slate-300">৳{row.monthlyVerifiedAmount.toLocaleString()}</td>
                          <td className="py-2 px-3 font-mono tabular-nums text-slate-300">৳{row.yearlyVerifiedAmount.toLocaleString()}</td>
                          <td className="py-2 px-3 text-right font-mono tabular-nums text-emerald-400">৳{row.bronzeSupportAllocatedTotal.toLocaleString()}</td>
                        </tr>
                      ))}
                      {(dashboard.leaderboards[adminBoardTab] || []).length === 0 && (
                        <tr>
                          <td colSpan={6} className="py-5 text-center text-slate-400">No opted-in public contributors in this category.</td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Member Contribution Directory & Opt-Out Governance */}
              <div className="bg-[#0C152E] border border-[#16274E] rounded-2xl p-4 sm:p-5 space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-bold text-white">Member Contribution Roster &amp; Privacy Opt-Out</h3>
                    <p className="text-[11px] text-slate-400">Authorized admin lookup linking private members to anonymous aliases</p>
                  </div>
                  <input
                    type="text"
                    value={memberSearch}
                    onChange={(e) => setMemberSearch(e.target.value)}
                    placeholder="Search member or alias..."
                    className="h-9 px-3 rounded-xl bg-[#090F24] border border-[#16274E] text-xs text-white sm:w-64"
                  />
                </div>

                <div className="overflow-x-auto rounded-xl border border-[#16274E]">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="bg-[#090F24] border-b border-[#16274E] text-[10.5px] font-mono uppercase text-slate-400">
                        <th className="py-2.5 px-3">Member</th>
                        <th className="py-2.5 px-3">Public Alias</th>
                        <th className="py-2.5 px-3">Lifetime</th>
                        <th className="py-2.5 px-3">Monthly / Yearly</th>
                        <th className="py-2.5 px-3">Visibility</th>
                        <th className="py-2.5 px-3 text-right">Manage</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#16274E]/60">
                      {filteredMembers.map((m) => (
                        <tr key={m.uid}>
                          <td className="py-2.5 px-3">
                            <div className="font-bold text-white">{m.memberName}</div>
                            <div className="text-[10.5px] text-slate-400 font-mono">{m.memberEmail}</div>
                          </td>
                          <td className="py-2.5 px-3 font-mono font-bold text-amber-300">{m.publicAlias}</td>
                          <td className="py-2.5 px-3 font-mono font-bold text-white tabular-nums">
                            ৳{m.lifetimeVerifiedAmount.toLocaleString()}
                          </td>
                          <td className="py-2.5 px-3 font-mono text-slate-300 tabular-nums">
                            ৳{m.monthlyVerifiedAmount.toLocaleString()} / ৳{m.yearlyVerifiedAmount.toLocaleString()}
                          </td>
                          <td className="py-2.5 px-3">
                            <span
                              className={`px-2 py-0.5 rounded text-[10px] font-mono border ${
                                m.optedOut
                                  ? 'bg-amber-500/15 text-amber-300 border-amber-500/30'
                                  : 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                              }`}
                            >
                              {m.optedOut ? 'Opted Out' : 'Public Alias'}
                            </span>
                          </td>
                          <td className="py-2.5 px-3 text-right space-x-2">
                            <button
                              type="button"
                              disabled={busyAction === `vis_${m.uid}`}
                              onClick={() => handleToggleMemberVisibility(m.uid, m.optedOut, m.publicAlias)}
                              className="px-2.5 py-1 rounded-lg bg-[#090F24] border border-[#16274E] text-slate-200 hover:text-white text-[11px] font-semibold cursor-pointer"
                            >
                              {m.optedOut ? 'Restore Public' : 'Set Private'}
                            </button>
                            {onViewMember && (
                              <button
                                type="button"
                                onClick={() => onViewMember(m.uid)}
                                className="px-2.5 py-1 rounded-lg bg-slate-800 text-slate-300 hover:text-white text-[11px] font-semibold cursor-pointer"
                              >
                                Profile
                              </button>
                            )}
                          </td>
                        </tr>
                      ))}
                      {filteredMembers.length === 0 && (
                        <tr>
                          <td colSpan={6} className="py-5 text-center text-slate-400">No member contribution records found.</td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* =============================================================== */}
          {/* SUB-TAB 4: BRONZE SUPPORT MANAGEMENT (GRANTS / EXPENDITURES)    */}
          {/* =============================================================== */}
          {subTab === 'bronze_support' && (
            <div className="space-y-5">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="p-4 rounded-xl bg-[#0C152E] border border-[#16274E]">
                  <div className="text-[11px] text-slate-400">Eligible Approved Bronze Members</div>
                  <div className="text-2xl font-black font-mono text-white tabular-nums mt-1">
                    {dashboard.eligibleBronzeMembersCount}
                  </div>
                </div>
                <div className="p-4 rounded-xl bg-[#0C152E] border border-[#16274E]">
                  <div className="text-[11px] text-slate-400">Total Bronze Support Disbursed</div>
                  <div className="text-2xl font-black font-mono text-amber-300 tabular-nums mt-1">
                    ৳{dashboard.bronzeSupportReserve.totalExpenditures.toLocaleString()}
                  </div>
                </div>
                <div className="p-4 rounded-xl bg-[#0C152E] border border-emerald-500/30">
                  <div className="text-[11px] text-emerald-300">Available Bronze Support Balance</div>
                  <div className="text-2xl font-black font-mono text-emerald-400 tabular-nums mt-1">
                    ৳{dashboard.bronzeSupportReserve.availableBalance.toLocaleString()}
                  </div>
                </div>
              </div>

              <form
                onSubmit={handleCreateGrant}
                className="bg-[#0C152E] border border-[#16274E] rounded-2xl p-4 sm:p-5 space-y-3"
              >
                <h3 className="text-sm font-bold text-white">Record Bronze Support Expenditure / Subsidy</h3>
                <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
                  <div>
                    <label className="text-[10.5px] font-mono uppercase text-slate-400 block mb-1">Category</label>
                    <select
                      value={grantCategory}
                      onChange={(e) => setGrantCategory(e.target.value as any)}
                      className="w-full h-10 px-3 rounded-xl bg-[#090F24] border border-[#16274E] text-xs text-white"
                    >
                      <option value="membership_subsidy">Membership Subsidy</option>
                      <option value="emergency_waiver">Emergency Waiver</option>
                      <option value="fee_relief">Fee Relief</option>
                      <option value="onboarding_support">Onboarding Support</option>
                    </select>
                  </div>
                  <div>
                    <label className="text-[10.5px] font-mono uppercase text-slate-400 block mb-1">Amount (৳)</label>
                    <input
                      type="number"
                      min="1"
                      step="0.01"
                      value={grantAmount}
                      onChange={(e) => setGrantAmount(e.target.value)}
                      placeholder="e.g. 200"
                      className="w-full h-10 px-3 rounded-xl bg-[#090F24] border border-[#16274E] text-xs font-mono text-white"
                    />
                  </div>
                  <div>
                    <label className="text-[10.5px] font-mono uppercase text-slate-400 block mb-1">Beneficiary UID (Optional)</label>
                    <input
                      type="text"
                      value={grantBeneficiaryUid}
                      onChange={(e) => setGrantBeneficiaryUid(e.target.value)}
                      placeholder="Leave blank for general pool"
                      className="w-full h-10 px-3 rounded-xl bg-[#090F24] border border-[#16274E] text-xs font-mono text-white"
                    />
                  </div>
                  <div>
                    <label className="text-[10.5px] font-mono uppercase text-slate-400 block mb-1">Description</label>
                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={grantDescription}
                        onChange={(e) => setGrantDescription(e.target.value)}
                        placeholder="Reason for grant..."
                        className="flex-1 h-10 px-3 rounded-xl bg-[#090F24] border border-[#16274E] text-xs text-white"
                      />
                      <button
                        type="submit"
                        disabled={busyAction === 'grant'}
                        className="px-4 h-10 rounded-xl bg-amber-400 text-slate-950 font-bold text-xs cursor-pointer disabled:opacity-50"
                      >
                        {busyAction === 'grant' ? 'Saving...' : 'Disburse'}
                      </button>
                    </div>
                  </div>
                </div>
              </form>

              <div className="bg-[#0C152E] border border-[#16274E] rounded-2xl p-4 sm:p-5 space-y-3">
                <h3 className="text-sm font-bold text-white">Bronze Support Expenditure Log</h3>
                <div className="overflow-x-auto rounded-xl border border-[#16274E]">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="bg-[#090F24] border-b border-[#16274E] text-[10.5px] font-mono uppercase text-slate-400">
                        <th className="py-2.5 px-3">Date</th>
                        <th className="py-2.5 px-3">Category</th>
                        <th className="py-2.5 px-3">Beneficiary</th>
                        <th className="py-2.5 px-3">Description</th>
                        <th className="py-2.5 px-3 text-right">Amount</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#16274E]/60">
                      {dashboard.grants.map((g) => (
                        <tr key={g.grantId}>
                          <td className="py-2.5 px-3 font-mono text-slate-300">{String(g.createdAt).slice(0, 10)}</td>
                          <td className="py-2.5 px-3 font-mono uppercase text-[10.5px] text-amber-300">{g.category.replace('_', ' ')}</td>
                          <td className="py-2.5 px-3 font-mono text-slate-300">{g.beneficiaryAlias || 'General Bronze Pool'}</td>
                          <td className="py-2.5 px-3 text-slate-200">{g.description}</td>
                          <td className="py-2.5 px-3 text-right font-mono font-bold text-rose-400 tabular-nums">
                            -৳{g.amount.toLocaleString()}
                          </td>
                        </tr>
                      ))}
                      {dashboard.grants.length === 0 && (
                        <tr>
                          <td colSpan={5} className="py-5 text-center text-slate-400">
                            No Bronze Support Reserve expenditures recorded yet.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* =============================================================== */}
          {/* SUB-TAB 5: HISTORICAL DATA INSPECTION, BACKUP & MIGRATION       */}
          {/* =============================================================== */}
          {subTab === 'historical_migration' && (
            <div className="space-y-5">
              <div className="bg-[#0C152E] border border-[#16274E] rounded-2xl p-4 sm:p-5 space-y-4">
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 pb-3 border-b border-[#16274E]">
                  <div>
                    <h3 className="text-sm font-bold text-white">Historical Subscription Inspection &amp; Safe Migration</h3>
                    <p className="text-xs text-slate-400 mt-0.5">
                      Legacy transactions found: <strong className="text-white">{dashboard.legacyStats.legacyTransactionsCount}</strong> · Legacy subscription_funds: <strong className="text-white">{dashboard.legacyStats.legacySubscriptionFundsCount}</strong>. Original records are never modified or deleted.
                    </p>
                  </div>

                  <div className="flex items-center gap-2 flex-wrap">
                    <button
                      type="button"
                      disabled={busyAction === 'backup'}
                      onClick={handleBackupSnapshot}
                      className="px-3.5 py-2 rounded-xl bg-[#090F24] border border-[#16274E] text-xs font-semibold text-slate-200 hover:text-white flex items-center gap-1.5 cursor-pointer"
                    >
                      <DatabaseBackup className="w-3.5 h-3.5 text-blue-400" />
                      <span>{busyAction === 'backup' ? 'Saving...' : 'Save Backup Snapshot'}</span>
                    </button>

                    <button
                      type="button"
                      disabled={busyAction === 'mig_preview'}
                      onClick={handlePreviewMigration}
                      className="px-3.5 py-2 rounded-xl bg-[#132247] border border-amber-500/35 text-xs font-bold text-amber-300 flex items-center gap-1.5 cursor-pointer"
                    >
                      <Play className="w-3.5 h-3.5" />
                      <span>{busyAction === 'mig_preview' ? 'Inspecting...' : 'Run Dry-Run Preview'}</span>
                    </button>
                  </div>
                </div>

                {/* Conservative Reconciled Reserve Budget Input */}
                <div className="p-4 rounded-xl bg-amber-500/[0.06] border border-amber-500/25 grid grid-cols-1 md:grid-cols-12 gap-4 items-center">
                  <div className="md:col-span-8 space-y-1">
                    <div className="text-xs font-bold text-amber-300 flex items-center gap-1.5">
                      <AlertTriangle className="w-4 h-4 shrink-0" />
                      <span>Reconciled Historical Cash Available for Bronze Support Reserve (BDT)</span>
                    </div>
                    <p className="text-[11px] text-slate-300 leading-relaxed">
                      <strong>Accounting Integrity Rule:</strong> Importing historical subscription records restores verified member contribution credit &amp; recognition, but creates <strong>৳0</strong> reserve cash unless you explicitly confirm the reconciled available amount below.
                    </p>
                  </div>
                  <div className="md:col-span-4 flex gap-2">
                    <input
                      type="number"
                      min="0"
                      step="1"
                      value={reconciledBudgetInput}
                      onChange={(e) => setReconciledBudgetInput(e.target.value)}
                      className="flex-1 h-10 px-3 rounded-xl bg-[#090F24] border border-amber-500/35 text-xs font-mono text-white"
                      placeholder="0"
                    />
                    <button
                      type="button"
                      disabled={busyAction === 'mig_exec'}
                      onClick={handleExecuteMigration}
                      className="px-4 h-10 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-xs cursor-pointer disabled:opacity-50"
                    >
                      {busyAction === 'mig_exec' ? 'Migrating...' : 'Execute'}
                    </button>
                  </div>
                </div>

                {/* Migration Preview / Report Results */}
                {migrationPreview && (
                  <div className="space-y-3 pt-2">
                    <div className="grid grid-cols-2 sm:grid-cols-6 gap-2.5 text-xs">
                      <div className="p-3 rounded-xl bg-[#090F24] border border-[#16274E]">
                        <div className="text-[10px] text-slate-400">Importable / Imported</div>
                        <div className="text-lg font-black font-mono text-emerald-400">{migrationPreview.importedCount}</div>
                      </div>
                      <div className="p-3 rounded-xl bg-[#090F24] border border-[#16274E]">
                        <div className="text-[10px] text-slate-400">Skipped</div>
                        <div className="text-lg font-black font-mono text-slate-300">{migrationPreview.skippedCount}</div>
                      </div>
                      <div className="p-3 rounded-xl bg-[#090F24] border border-[#16274E]">
                        <div className="text-[10px] text-slate-400">Duplicated</div>
                        <div className="text-lg font-black font-mono text-amber-300">{migrationPreview.duplicatedCount}</div>
                      </div>
                      <div className="p-3 rounded-xl bg-[#090F24] border border-[#16274E]">
                        <div className="text-[10px] text-slate-400">Unresolved</div>
                        <div className="text-lg font-black font-mono text-rose-400">{migrationPreview.unresolvedCount}</div>
                      </div>
                      <div className="p-3 rounded-xl bg-[#090F24] border border-[#16274E]">
                        <div className="text-[10px] text-slate-400">(A) Historical Credit</div>
                        <div className="text-lg font-black font-mono text-white">৳{migrationPreview.historicalCreditTotal.toLocaleString()}</div>
                      </div>
                      <div className="p-3 rounded-xl bg-[#090F24] border border-amber-500/30">
                        <div className="text-[10px] text-amber-300">(B) Reserve Allocated</div>
                        <div className="text-lg font-black font-mono text-amber-300">৳{migrationPreview.reconciledReserveTotal.toLocaleString()}</div>
                      </div>
                    </div>

                    <div className="flex gap-1.5 flex-wrap">
                      {(['all', 'importable', 'skipped', 'duplicated', 'unresolved'] as const).map((f) => (
                        <button
                          key={f}
                          type="button"
                          onClick={() => setMigFilter(f)}
                          className={`px-3 py-1 rounded-lg text-[11px] font-mono uppercase cursor-pointer ${
                            migFilter === f ? 'bg-amber-400 text-slate-950 font-bold' : 'bg-[#090F24] text-slate-300'
                          }`}
                        >
                          {f}
                        </button>
                      ))}
                    </div>

                    <div className="overflow-x-auto rounded-xl border border-[#16274E] max-h-80 overflow-y-auto">
                      <table className="w-full text-left border-collapse text-xs">
                        <thead>
                          <tr className="bg-[#090F24] border-b border-[#16274E] text-[10px] font-mono uppercase text-slate-400 sticky top-0">
                            <th className="py-2 px-3">Source</th>
                            <th className="py-2 px-3">User / Ref</th>
                            <th className="py-2 px-3">Amount</th>
                            <th className="py-2 px-3">Classification</th>
                            <th className="py-2 px-3">Reason</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#16274E]/60">
                          {filteredPreviewItems.slice(0, 120).map((item, idx) => (
                            <tr key={`${item.sourceCollection}-${item.sourceDocId}-${idx}`}>
                              <td className="py-2 px-3 font-mono text-slate-400">
                                {item.sourceCollection}/{item.sourceDocId.slice(0, 10)}
                              </td>
                              <td className="py-2 px-3 font-mono text-slate-200">
                                <div>{item.userId.slice(0, 14)}</div>
                                <div className="text-[10px] text-slate-500">{item.paymentRef}</div>
                              </td>
                              <td className="py-2 px-3 font-mono font-bold text-white tabular-nums">
                                ৳{item.amount.toLocaleString()}
                              </td>
                              <td className="py-2 px-3 font-mono uppercase text-[10px]">
                                <span
                                  className={`px-2 py-0.5 rounded border ${
                                    item.classification === 'importable'
                                      ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                                      : item.classification === 'duplicated'
                                      ? 'bg-amber-500/15 text-amber-300 border-amber-500/30'
                                      : item.classification === 'unresolved'
                                      ? 'bg-rose-500/15 text-rose-300 border-rose-500/30'
                                      : 'bg-slate-800 text-slate-300 border-slate-700'
                                  }`}
                                >
                                  {item.classification}
                                </span>
                              </td>
                              <td className="py-2 px-3 text-slate-300">{item.reason}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}
              </div>

              {/* Historical Migration Run Ledger + Rollback */}
              <div className="bg-[#0C152E] border border-[#16274E] rounded-2xl p-4 sm:p-5 space-y-3">
                <h3 className="text-sm font-bold text-white">Executed Migration Runs</h3>
                <div className="space-y-2">
                  {dashboard.migrations.map((mig) => (
                    <div
                      key={mig.runId}
                      className="p-3.5 rounded-xl bg-[#090F24] border border-[#16274E] flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
                    >
                      <div>
                        <div className="font-mono font-bold text-white flex items-center gap-2">
                          <span>{mig.runId}</span>
                          <span
                            className={`px-2 py-0.5 rounded text-[10px] uppercase border ${
                              mig.status === 'completed'
                                ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                                : 'bg-slate-800 text-slate-400 border-slate-700'
                            }`}
                          >
                            {mig.status}
                          </span>
                        </div>
                        <div className="text-[11px] font-mono text-slate-400 mt-1">
                          Imported: {mig.importedCount} · Skipped: {mig.skippedCount} · Duplicated: {mig.duplicatedCount} · Unresolved: {mig.unresolvedCount} · Credit: ৳{mig.historicalCreditTotal.toLocaleString()} · Reserve Added: ৳{mig.reconciledReserveTotal.toLocaleString()}
                        </div>
                      </div>

                      {mig.status === 'completed' && (
                        <button
                          type="button"
                          disabled={busyAction === `rb_${mig.runId}`}
                          onClick={() => handleRollbackMigration(mig.runId)}
                          className="px-3 py-1.5 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 border border-rose-500/30 font-semibold text-xs flex items-center gap-1.5 cursor-pointer shrink-0"
                        >
                          <Undo2 className="w-3.5 h-3.5" />
                          <span>{busyAction === `rb_${mig.runId}` ? 'Rolling back...' : 'Rollback Run'}</span>
                        </button>
                      )}
                    </div>
                  ))}
                  {dashboard.migrations.length === 0 && (
                    <div className="p-5 text-center text-xs text-slate-400 bg-[#090F24] rounded-xl border border-[#16274E]">
                      No historical migration runs executed yet. Run a dry-run preview above to inspect legacy data safely.
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}
        </>
      )}

      {/* Refund Confirmation Modal */}
      {refundTarget && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <form
            onSubmit={handleRefundSubmit}
            className="bg-[#0B132B] border border-[#16274E] rounded-2xl max-w-md w-full p-5 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between pb-2 border-b border-[#16274E]">
              <h3 className="text-sm font-bold text-white">Issue Subscription Refund</h3>
              <button
                type="button"
                onClick={() => setRefundTarget(null)}
                className="text-xs text-slate-400 hover:text-white cursor-pointer"
              >
                Close
              </button>
            </div>

            <div className="p-3 rounded-xl bg-[#090F24] border border-[#16274E] text-xs space-y-1 font-mono">
              <div className="text-white font-bold">Alias: {refundTarget.publicAlias}</div>
              <div className="text-slate-400">Remaining Net Verified: ৳{refundTarget.netVerifiedAmount.toLocaleString()}</div>
              <div className="text-amber-300">Allocated Bronze Reserve: ৳{refundTarget.bronzeSupportAmount.toLocaleString()}</div>
            </div>

            <div>
              <label className="text-[10.5px] font-mono uppercase text-slate-400 block mb-1">
                Refund Amount (BDT — Full or Partial)
              </label>
              <input
                type="number"
                min="1"
                max={refundTarget.netVerifiedAmount}
                step="0.01"
                value={refundAmountInput}
                onChange={(e) => setRefundAmountInput(e.target.value)}
                className="w-full h-10 px-3 rounded-xl bg-[#090F24] border border-[#16274E] text-xs font-mono text-white"
              />
            </div>

            <div>
              <label className="text-[10.5px] font-mono uppercase text-slate-400 block mb-1">
                Audit Reason (Mandatory)
              </label>
              <input
                type="text"
                value={refundReasonInput}
                onChange={(e) => setRefundReasonInput(e.target.value)}
                placeholder="e.g. Duplicate charge reversal"
                className="w-full h-10 px-3 rounded-xl bg-[#090F24] border border-[#16274E] text-xs text-white"
              />
            </div>

            <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={refundCreditWallet}
                onChange={(e) => setRefundCreditWallet(e.target.checked)}
                className="w-4 h-4 accent-amber-400"
              />
              <span>Credit refunded amount back to member&apos;s wallet deposit</span>
            </label>

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setRefundTarget(null)}
                className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-400 hover:text-white cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busyAction === 'refund'}
                className="px-4 py-2 rounded-xl bg-rose-500 hover:bg-rose-400 text-white font-bold text-xs cursor-pointer disabled:opacity-50"
              >
                {busyAction === 'refund' ? 'Processing...' : 'Confirm Refund & Reverse Reserve'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
