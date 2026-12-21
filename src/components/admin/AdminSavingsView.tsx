import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Award,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  ExternalLink,
  FileSearch,
  Flame,
  KeyRound,
  Loader2,
  Search,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  XCircle
} from 'lucide-react';
import { SavingsWalletIcon } from '../icons/SavingsWalletIcon';
import type { Firestore } from 'firebase/firestore';
import type {
  SavingsEmergencyRequest,
  SavingsInstallment,
  SavingsPlan,
  SavingsRewardGrant
} from '../../types/savings';
import type { Transaction, UserProfile } from '../../App';
import { NotificationService } from '../../services/NotificationService';
import {
  adminApproveEmergencyViaApi,
  adminApproveSavingsReward,
  adminDenySavingsReward,
  adminRejectEmergencyRequest,
  adminWaiveEmergencyWait
} from '../../services/savingsService';
import { formatRewardClaimLabel, resolveRewardBracket } from '../../utils/savingsEngine';
import { calculateComprehensiveCreditScore } from '../../utils/creditScoreEngine';

interface AdminSavingsViewProps {
  db: Firestore;
  adminEmail: string;
  adminName?: string;
  allUsers: UserProfile[];
  allTransactions: Transaction[];
  savingsPlans: SavingsPlan[];
  savingsInstallments: SavingsInstallment[];
  emergencyRequests: SavingsEmergencyRequest[];
  rewardGrants: SavingsRewardGrant[];
  notificationService: NotificationService;
  addToast: (title: string, message: string, type?: 'success' | 'info' | 'warning') => void;
  onVerifySavingsDeposit: (tx: Transaction, notes?: string) => Promise<void>;
  onRejectSavingsDeposit: (tx: Transaction, notes?: string) => Promise<void>;
  onViewMember?: (uid: string) => void;
}

export const AdminSavingsView: React.FC<AdminSavingsViewProps> = ({
  db,
  adminEmail,
  adminName = 'Administrator',
  allUsers,
  allTransactions,
  savingsPlans,
  savingsInstallments,
  emergencyRequests,
  rewardGrants,
  notificationService,
  addToast,
  onVerifySavingsDeposit,
  onRejectSavingsDeposit,
  onViewMember
}) => {
  const [activeTab, setActiveTab] = useState<'emergency' | 'deposits' | 'plans' | 'rewards'>('rewards');
  const [planFilter, setPlanFilter] = useState<'all' | 'pending_first_deposit' | 'active' | 'paused' | 'completed' | 'cancelled'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [rejectReasonMap, setRejectReasonMap] = useState<Record<string, string>>({});
  const [rewardDenyReasonMap, setRewardDenyReasonMap] = useState<Record<string, string>>({});
  const [rewardChoiceMap, setRewardChoiceMap] = useState<Record<string, 'limit_increase' | 'subscription_discount'>>({});
  const [auditedClaimId, setAuditedClaimId] = useState<string | null>(null);

  const pendingEmergencyReqs = useMemo(
    () =>
      emergencyRequests
        .filter((r) => r.status === 'verification' || r.status === 'approved_code_issued')
        .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt))),
    [emergencyRequests]
  );

  const historyEmergencyReqs = useMemo(
    () =>
      emergencyRequests
        .filter((r) => !['verification', 'approved_code_issued'].includes(r.status))
        .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))
        .slice(0, 30),
    [emergencyRequests]
  );

  const pendingSavingsDeposits = useMemo(
    () =>
      allTransactions.filter(
        (t) => t.type === 'savings_deposit' && t.status === 'pending'
      ),
    [allTransactions]
  );

  const pendingRewardClaims = useMemo(
    () =>
      rewardGrants
        .filter((r) => r.status === 'pending_verification')
        .sort((a, b) => String(b.createdAt || b.grantedAtIso).localeCompare(String(a.createdAt || a.grantedAtIso))),
    [rewardGrants]
  );

  const reviewedRewardClaims = useMemo(
    () =>
      rewardGrants
        .filter((r) => r.status !== 'pending_verification')
        .sort((a, b) => String(b.decidedAt || b.updatedAt || b.grantedAtIso).localeCompare(String(a.decidedAt || a.updatedAt || a.grantedAtIso))),
    [rewardGrants]
  );

  const totalGoalVaultHeld = useMemo(
    () =>
      savingsPlans
        .filter((p) => p.status !== 'cancelled' && !p.fundsMovedToFlexible)
        .reduce((sum, p) => sum + Math.max(0, (p.savedAmount || 0) - (p.releasedAmount || 0)), 0),
    [savingsPlans]
  );

  const filteredPlans = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return savingsPlans.filter((p) => {
      if (planFilter !== 'all' && p.status !== planFilter) return false;
      if (!q) return true;
      return (
        p.title.toLowerCase().includes(q) ||
        (p.userName || '').toLowerCase().includes(q) ||
        (p.memberId || '').toLowerCase().includes(q)
      );
    });
  }, [savingsPlans, planFilter, searchQuery]);

  const userOverdueMap = useMemo(() => {
    const m = new Map<string, boolean>();
    allUsers.forEach((u) => {
      try {
        const rep = calculateComprehensiveCreditScore(u, allTransactions, 0);
        m.set(u.uid, Boolean(rep.isOverdue));
      } catch {
        m.set(u.uid, false);
      }
    });
    return m;
  }, [allUsers, allTransactions]);

  const handleApproveEmergency = async (req: SavingsEmergencyRequest) => {
    setBusyId(req.id);
    try {
      const res = await adminApproveEmergencyViaApi({
        requestId: req.id,
        waiveWait24h: Boolean(req.waiveWait24h),
        adminNotes: `Approved & 6-digit OTP issued by ${adminEmail}`
      });

      // Dispatch URGENT push & email notification with OTP (bypasses quiet hours)
      await notificationService.dispatchEvent('savings_emergency_approved_code', {
        user: {
          uid: res.userId,
          name: res.userName,
          email: res.userEmail
        },
        loanId: res.planId,
        tx: {
          id: res.requestId,
          amount: res.requestedAmount,
          memoId: res.requestNumber,
          loanReason: res.planTitle
        },
        customNotes: `Unlock Code: ${res.otp} (valid 10 minutes, max 3 wrong attempts)`
      });

      addToast(
        'Emergency Approved & OTP Sent',
        `Issued 6-digit code ${res.otp} (valid 10m) for ${req.requestNumber} (${req.userName}).`,
        'success'
      );
    } catch (err: any) {
      addToast('Approval Blocked', err?.message || 'Unable to approve emergency request.', 'warning');
    } finally {
      setBusyId(null);
    }
  };

  const handleWaiveWait = async (req: SavingsEmergencyRequest) => {
    setBusyId(req.id);
    try {
      await adminWaiveEmergencyWait(db, req, adminEmail);
      addToast('24h Wait Waived', `${req.requestNumber} marked as priority review.`, 'info');
    } catch (err: any) {
      addToast('Action Failed', err?.message || 'Could not waive wait.', 'warning');
    } finally {
      setBusyId(null);
    }
  };

  const handleRejectEmergency = async (req: SavingsEmergencyRequest) => {
    const notes = rejectReasonMap[req.id]?.trim() || 'Declined after verification check.';
    setBusyId(req.id);
    try {
      await adminRejectEmergencyRequest(db, req, adminEmail, notes);
      await notificationService.dispatchEvent('savings_emergency_rejected', {
        user: {
          uid: req.userId,
          name: req.userName,
          email: req.userEmail
        },
        loanId: req.planId,
        tx: {
          id: req.id,
          amount: req.requestedAmount,
          memoId: req.requestNumber,
          loanReason: req.planTitle
        },
        customNotes: notes
      });
      addToast('Emergency Rejected', `${req.requestNumber} declined and member notified.`, 'info');
    } catch (err: any) {
      addToast('Rejection Failed', err?.message || 'Could not reject request.', 'warning');
    } finally {
      setBusyId(null);
    }
  };

  const handleApproveRewardClaim = async (claim: SavingsRewardGrant) => {
    if (busyId) return;
    setBusyId(claim.id);
    try {
      const hasOverdueLoan = userOverdueMap.get(claim.userId) || false;
      const selectedChoice = rewardChoiceMap[claim.id];
      const res = await adminApproveSavingsReward(db, {
        claim,
        adminEmail,
        adminName,
        hasOverdueLoan,
        selectedChoice
      });

      const expiryText = new Date(res.newExpiresAtIso).toLocaleDateString('en-GB', {
        day: '2-digit',
        month: 'short',
        year: 'numeric'
      });

      await notificationService.dispatchEvent('savings_reward_approved', {
        user: {
          uid: res.userId,
          name: res.userName,
          email: res.userEmail,
          memberId: res.memberId
        },
        loanId: claim.planId,
        tx: {
          id: claim.id,
          subscriptionTier: res.newTier,
          loanReason: res.planTitle,
          estimatedRepaymentDate: expiryText,
          memoId: claim.memoId || claim.id
        },
        customNotes: res.rewardLabel
      });

      addToast(
        'Reward Approved',
        `${res.rewardLabel} granted to ${res.userName} (valid until ${expiryText}). Member notified.`,
        'success'
      );
    } catch (err: any) {
      addToast('Approval Blocked', err?.message || 'Unable to approve reward claim.', 'warning');
    } finally {
      setBusyId(null);
    }
  };

  const handleDenyRewardClaim = async (claim: SavingsRewardGrant) => {
    if (busyId) return;
    const reason = (rewardDenyReasonMap[claim.id] || '').trim();
    if (!reason) {
      addToast('Denial Reason Required', 'Enter a short explanation before denying this reward.', 'warning');
      return;
    }

    setBusyId(claim.id);
    try {
      const res = await adminDenySavingsReward(db, {
        claim,
        adminEmail,
        adminName,
        reason
      });

      await notificationService.dispatchEvent('savings_reward_denied', {
        user: {
          uid: res.userId,
          name: res.userName,
          email: res.userEmail,
          memberId: res.memberId
        },
        loanId: claim.planId,
        tx: {
          id: claim.id,
          loanReason: res.planTitle,
          memoId: claim.memoId || claim.id
        },
        customNotes: res.cleanReason
      });

      addToast(
        'Reward Denied',
        `Reward claim denied for ${res.userName}. Their savings plan remains active and safe.`,
        'info'
      );
    } catch (err: any) {
      addToast('Denial Failed', err?.message || 'Could not deny reward claim.', 'warning');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-5 w-full max-w-7xl mx-auto">
      {/* Top KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="p-4 rounded-2xl bg-[#0D1730] border border-white/10">
          <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
            Goal Savings Held
          </div>
          <div className="text-2xl font-extrabold text-amber-300 tabular-nums mt-1">
            ৳{Math.round(totalGoalVaultHeld).toLocaleString()}
          </div>
          <div className="text-[11px] text-slate-400 mt-0.5">
            {savingsPlans.filter((p) => p.status === 'active' || p.status === 'paused').length} active plans
          </div>
        </div>

        <div className="p-4 rounded-2xl bg-[#0D1730] border border-amber-400/25">
          <div className="text-[11px] font-bold uppercase tracking-wider text-amber-300">
            Emergency Queue
          </div>
          <div className="text-2xl font-extrabold text-white tabular-nums mt-1">
            {pendingEmergencyReqs.length}
          </div>
          <div className="text-[11px] text-slate-400 mt-0.5">24h verification SLA</div>
        </div>

        <div className="p-4 rounded-2xl bg-[#0D1730] border border-emerald-400/25">
          <div className="text-[11px] font-bold uppercase tracking-wider text-emerald-300">
            Pending Deposits
          </div>
          <div className="text-2xl font-extrabold text-white tabular-nums mt-1">
            {pendingSavingsDeposits.length}
          </div>
          <div className="text-[11px] text-slate-400 mt-0.5">bKash / Nagad / Cash</div>
        </div>

        <div className="p-4 rounded-2xl bg-[#0D1730] border border-amber-400/25">
          <div className="text-[11px] font-bold uppercase tracking-wider text-amber-300">
            Reward Verification
          </div>
          <div className="text-2xl font-extrabold text-amber-200 tabular-nums mt-1">
            {pendingRewardClaims.length}
          </div>
          <div className="text-[11px] text-slate-400 mt-0.5">
            Pending · {reviewedRewardClaims.length} reviewed
          </div>
        </div>
      </div>

      {/* Sub-navigation Tabs */}
      <div className="flex flex-wrap gap-2">
        {[
          { id: 'rewards', label: 'Reward Verification', count: pendingRewardClaims.length },
          { id: 'deposits', label: 'Pending Installments', count: pendingSavingsDeposits.length },
          { id: 'emergency', label: 'Emergency Unlock Queue', count: pendingEmergencyReqs.length },
          { id: 'plans', label: 'All Member Plans', count: savingsPlans.length }
        ].map((tab) => {
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id as any)}
              className={`px-3.5 py-2 rounded-xl text-xs font-bold border inline-flex items-center gap-2 cursor-pointer transition-all ${
                active
                  ? 'bg-amber-400/20 border-amber-400/60 text-amber-200'
                  : 'bg-[#0C152C] border-white/10 text-slate-300 hover:border-white/25'
              }`}
            >
              <span>{tab.label}</span>
              <span
                className={`px-1.5 py-0.5 rounded-md text-[10px] font-mono ${
                  active ? 'bg-amber-400 text-slate-950 font-extrabold' : 'bg-white/10 text-slate-300'
                }`}
              >
                {tab.count}
              </span>
            </button>
          );
        })}
      </div>

      {/* TAB 1: EMERGENCY UNLOCK QUEUE */}
      {activeTab === 'emergency' && (
        <div className="space-y-4">
          {pendingEmergencyReqs.length === 0 ? (
            <div className="p-8 rounded-2xl bg-[#0B142B] border border-white/10 text-center text-sm text-slate-400">
              No pending emergency unlock verification requests right now.
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {pendingEmergencyReqs.map((req) => {
                const member = allUsers.find((u) => u.uid === req.userId);
                const isOverdue = userOverdueMap.get(req.userId) || false;
                const isBusy = busyId === req.id;

                return (
                  <div
                    key={req.id}
                    className="p-5 rounded-2xl bg-[#0D1732] border border-amber-400/30 space-y-3.5"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="px-2 py-0.5 rounded bg-amber-400/20 text-amber-200 text-xs font-mono font-extrabold">
                            {req.requestNumber}
                          </span>
                          <span
                            className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                              req.status === 'approved_code_issued'
                                ? 'bg-emerald-500/20 text-emerald-300'
                                : 'bg-sky-500/20 text-sky-300'
                            }`}
                          >
                            {req.status === 'approved_code_issued' ? 'OTP Issued (Active)' : 'Verification'}
                          </span>
                          {req.waiveWait24h && (
                            <span className="px-2 py-0.5 rounded bg-purple-500/20 text-purple-200 text-[10px] font-bold">
                              24h Wait Waived
                            </span>
                          )}
                        </div>
                        <h3 className="text-base font-bold text-white mt-1.5">
                          {req.userName}{' '}
                          <span className="text-xs font-normal text-slate-400">
                            ({req.memberId || 'Member'})
                          </span>
                        </h3>
                        <p className="text-xs text-slate-400">
                          Goal: <strong className="text-slate-200">{req.planTitle}</strong> · Reason:{' '}
                          <strong className="text-amber-200">{req.reasonLabel}</strong>
                        </p>
                      </div>

                      <div className="text-right shrink-0">
                        <div className="text-xl font-extrabold text-amber-300 tabular-nums">
                          ৳{req.requestedAmount.toLocaleString()}
                        </div>
                        <div className="text-[11px] text-slate-400">
                          of ৳{req.planSavedAtRequest.toLocaleString()} saved
                        </div>
                      </div>
                    </div>

                    {/* Member Debt & Overdue Check */}
                    <div
                      className={`p-3 rounded-xl border text-xs flex items-center justify-between gap-2 ${
                        isOverdue
                          ? 'bg-rose-500/15 border-rose-400/40 text-rose-200'
                          : 'bg-white/[0.03] border-white/10 text-slate-300'
                      }`}
                    >
                      <span className="flex items-center gap-2">
                        {isOverdue ? (
                          <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
                        ) : (
                          <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
                        )}
                        {isOverdue
                          ? `OVERDUE LOAN ALERT — Debt: ৳${(member?.remainingDebt || 0).toLocaleString()} (Blocked)`
                          : `Loan Status: Clean · Remaining Debt: ৳${(member?.remainingDebt || 0).toLocaleString()}`}
                      </span>
                      {onViewMember && (
                        <button
                          type="button"
                          onClick={() => onViewMember(req.userId)}
                          className="text-amber-300 hover:underline font-bold cursor-pointer shrink-0"
                        >
                          Dossier
                        </button>
                      )}
                    </div>

                    {(req.note || req.proofUrl) && (
                      <div className="p-3 rounded-xl bg-white/[0.03] border border-white/10 text-xs text-slate-300 space-y-1">
                        {req.note && <div>Note: {req.note}</div>}
                        {req.proofUrl && (
                          <a
                            href={req.proofUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-sky-300 hover:underline font-semibold"
                          >
                            Inspect Proof Link <ExternalLink className="w-3 h-3" />
                          </a>
                        )}
                      </div>
                    )}

                    {/* Actions */}
                    <div className="space-y-2 pt-1">
                      <input
                        type="text"
                        value={rejectReasonMap[req.id] || ''}
                        onChange={(e) =>
                          setRejectReasonMap((prev) => ({ ...prev, [req.id]: e.target.value }))
                        }
                        placeholder="Optional decision note / rejection reason..."
                        className="w-full px-3 py-2 rounded-xl bg-[#070E20] border border-white/10 text-xs text-white placeholder:text-slate-500"
                      />

                      <div className="flex flex-wrap items-center gap-2">
                        {req.status === 'verification' && (
                          <>
                            <button
                              type="button"
                              disabled={isBusy || isOverdue}
                              onClick={() => handleApproveEmergency(req)}
                              className="flex-1 min-w-[170px] py-2.5 px-3 rounded-xl bg-gradient-to-r from-emerald-500 to-emerald-400 hover:from-emerald-400 hover:to-emerald-300 disabled:opacity-40 text-slate-950 font-extrabold text-xs inline-flex items-center justify-center gap-1.5 cursor-pointer"
                            >
                              {isBusy ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              ) : (
                                <KeyRound className="w-3.5 h-3.5" />
                              )}
                              Approve & Issue 6-Digit OTP
                            </button>

                            {!req.waiveWait24h && (
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => handleWaiveWait(req)}
                                className="py-2.5 px-3 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] border border-white/15 text-xs font-bold text-slate-200 inline-flex items-center gap-1 cursor-pointer"
                              >
                                <Clock className="w-3.5 h-3.5 text-amber-300" /> Waive 24h Wait
                              </button>
                            )}
                          </>
                        )}

                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleRejectEmergency(req)}
                          className="py-2.5 px-3 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 border border-rose-400/35 text-rose-200 font-bold text-xs inline-flex items-center gap-1 cursor-pointer"
                        >
                          <XCircle className="w-3.5 h-3.5" /> Reject
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {historyEmergencyReqs.length > 0 && (
            <div className="rounded-2xl p-4 bg-[#0A1226] border border-white/10 space-y-2">
              <div className="text-xs font-bold uppercase tracking-wider text-slate-400">
                Recent Emergency History
              </div>
              <div className="divide-y divide-white/[0.06]">
                {historyEmergencyReqs.map((r) => (
                  <div key={r.id} className="py-2.5 flex items-center justify-between gap-3 text-xs">
                    <div>
                      <span className="font-mono font-bold text-amber-300 mr-2">{r.requestNumber}</span>
                      <span className="text-white font-semibold">{r.userName}</span>
                      <span className="text-slate-400 ml-2">({r.planTitle})</span>
                    </div>
                    <div className="flex items-center gap-3 shrink-0">
                      <span className="font-bold text-white tabular-nums">
                        ৳{r.requestedAmount.toLocaleString()}
                      </span>
                      <span className="px-2 py-0.5 rounded bg-white/[0.06] text-slate-300 text-[10px] uppercase font-bold">
                        {r.status}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 2: PENDING EXTERNAL INSTALLMENTS */}
      {activeTab === 'deposits' && (
        <div className="space-y-3">
          {pendingSavingsDeposits.length === 0 ? (
            <div className="p-8 rounded-2xl bg-[#0B142B] border border-white/10 text-center text-sm text-slate-400">
              No pending external Amanah Goal deposits awaiting verification.
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5">
              {pendingSavingsDeposits.map((tx) => (
                <div
                  key={tx.id}
                  className="p-4 rounded-2xl bg-[#0D1732] border border-emerald-400/25 space-y-3"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div className="text-xs font-bold text-emerald-300 uppercase tracking-wider">
                        {tx.method} · {tx.memoId || tx.id}
                      </div>
                      <h4 className="text-base font-bold text-white mt-0.5">{tx.userName}</h4>
                      <p className="text-xs text-slate-400 mt-0.5">{tx.reference || 'Goal Installment'}</p>
                    </div>
                    <div className="text-xl font-extrabold text-white tabular-nums">
                      ৳{Number(tx.amount || 0).toLocaleString()}
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2 p-2.5 rounded-xl bg-white/[0.03] border border-white/10 text-xs">
                    <div>
                      <span className="text-slate-400 block text-[10px]">Sender Number</span>
                      <span className="font-mono font-bold text-white">{tx.accountNumber || '—'}</span>
                    </div>
                    <div>
                      <span className="text-slate-400 block text-[10px]">TrxID / Reference</span>
                      <span className="font-mono font-bold text-amber-300">{tx.transactionId || '—'}</span>
                    </div>
                  </div>
                  {onViewMember && tx.userId && (
                    <div className="flex justify-end">
                      <button
                        type="button"
                        onClick={() => onViewMember(tx.userId)}
                        className="text-[11px] font-bold text-sky-300 hover:underline cursor-pointer"
                      >
                        View Member Dossier →
                      </button>
                    </div>
                  )}

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={busyId === tx.id}
                      onClick={async () => {
                        setBusyId(tx.id);
                        try {
                          await onVerifySavingsDeposit(tx, 'Verified in Admin Savings Desk');
                        } finally {
                          setBusyId(null);
                        }
                      }}
                      className="flex-1 py-2.5 px-3 rounded-xl bg-gradient-to-r from-emerald-500 to-emerald-400 text-slate-950 font-extrabold text-xs inline-flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <CheckCircle2 className="w-4 h-4" /> Verify & Credit Goal
                    </button>
                    <button
                      type="button"
                      disabled={busyId === tx.id}
                      onClick={async () => {
                        setBusyId(tx.id);
                        try {
                          await onRejectSavingsDeposit(tx, 'TrxID mismatch / rejected by Admin');
                        } finally {
                          setBusyId(null);
                        }
                      }}
                      className="py-2.5 px-3 rounded-xl bg-rose-500/15 border border-rose-400/35 text-rose-200 font-bold text-xs inline-flex items-center gap-1 cursor-pointer"
                    >
                      <XCircle className="w-4 h-4" /> Reject
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB 3: ALL MEMBER PLANS */}
      {activeTab === 'plans' && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap gap-1.5">
              {(['all', 'pending_first_deposit', 'active', 'paused', 'completed', 'cancelled'] as const).map((f) => (
                <button
                  key={f}
                  type="button"
                  onClick={() => setPlanFilter(f)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold capitalize cursor-pointer ${
                    planFilter === f
                      ? 'bg-amber-400 text-slate-950'
                      : 'bg-white/[0.05] text-slate-300 hover:text-white'
                  }`}
                >
                  {f === 'pending_first_deposit' ? 'Pending Deposit' : f}
                </button>
              ))}
            </div>

            <div className="relative w-full sm:w-64">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search member or goal..."
                className="w-full pl-8 pr-3 py-1.5 rounded-xl bg-[#091227] border border-white/10 text-xs text-white placeholder:text-slate-500"
              />
            </div>
          </div>

          <div className="rounded-2xl bg-[#0B142B] border border-white/10 overflow-hidden">
            {filteredPlans.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-400">
                No savings plans match this filter.
              </div>
            ) : (
              <div className="divide-y divide-white/[0.07]">
                {filteredPlans.map((p) => {
                  const pct = Math.min(100, Math.round(((p.savedAmount || 0) / Math.max(1, p.targetAmount)) * 100));
                  return (
                    <div
                      key={p.id}
                      className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                    >
                      <div className="space-y-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <SavingsWalletIcon className="w-4 h-4 text-amber-300" />
                          <span className="text-sm font-bold text-white">{p.title}</span>
                          <span className="px-2 py-0.5 rounded bg-white/[0.06] text-[10px] font-bold uppercase text-slate-300">
                            {p.status}
                          </span>
                          <span className="px-2 py-0.5 rounded bg-amber-400/15 text-amber-200 text-[10px] font-bold">
                            {p.withdrawalMode.replace('_', ' ')}
                          </span>
                        </div>
                        <div className="text-xs text-slate-400">
                          {p.userName} ({p.memberId || p.userId.slice(0, 8)}) · ৳{p.weeklyAmount}/wk × {p.durationWeeks}w ·{' '}
                          <span className="text-amber-300 inline-flex items-center gap-0.5 font-semibold">
                            <Flame className="w-3 h-3" /> {p.currentStreak}w streak
                          </span>
                        </div>
                      </div>

                      <div className="flex items-center gap-4 shrink-0">
                        <div className="text-right">
                          <div className="text-sm font-extrabold text-emerald-300 tabular-nums">
                            ৳{Math.round(p.savedAmount).toLocaleString()} / ৳{Math.round(p.targetAmount).toLocaleString()}
                          </div>
                          <div className="text-[11px] text-slate-400">
                            {pct}% · Reward: {p.rewardStatus}
                          </div>
                        </div>
                        {onViewMember && (
                          <button
                            type="button"
                            onClick={() => onViewMember(p.userId)}
                            className="px-3 py-1.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-xs font-bold text-amber-300 cursor-pointer"
                          >
                            Member
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 4: REWARD VERIFICATION QUEUE & AUDIT LOG */}
      {activeTab === 'rewards' && (
        <div className="space-y-4">
          {pendingRewardClaims.length === 0 ? (
            <div className="p-8 rounded-2xl bg-[#0B142B] border border-white/10 text-center text-sm text-slate-400">
              No savings reward claims pending verification right now.
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {pendingRewardClaims.map((claim) => {
                const member = allUsers.find((u) => u.uid === claim.userId);
                const linkedPlan = savingsPlans.find((p) => p.id === claim.planId);
                const linkedInst = savingsInstallments.find(
                  (i) => i.id === claim.linkedInstallmentId || (i.planId === claim.planId && i.weekIndex === 1)
                );
                const ledgerTx = allTransactions.find(
                  (t) =>
                    (claim.linkedTxId && t.id === claim.linkedTxId) ||
                    (t.savingsPlanId === claim.planId && (t.type === 'savings_transfer' || t.type === 'savings_deposit'))
                );
                const isBalancePayment =
                  (claim.firstInstallmentMethod || linkedInst?.method || ledgerTx?.method) === 'Account Balance';
                const paymentMethodLabel =
                  claim.firstInstallmentMethod || linkedInst?.method || ledgerTx?.method || 'Account Balance';
                const week1Amount = claim.firstInstallmentAmount ?? linkedPlan?.weeklyAmount ?? ledgerTx?.amount ?? 0;
                const weeklyAmt = claim.planWeeklyAmount ?? linkedPlan?.weeklyAmount ?? week1Amount;
                const durationWks = claim.planDurationWeeks ?? linkedPlan?.durationWeeks ?? claim.bracketWeeks;
                const isPaymentVerified =
                  linkedPlan?.status !== 'pending_first_deposit' &&
                  (claim.paymentVerified === true || isBalancePayment || ledgerTx?.status === 'confirmed');
                const isPlanStopped = linkedPlan?.status === 'cancelled' || linkedPlan?.emergencyUnlockUsed;
                const bracket = resolveRewardBracket(durationWks);
                const rewardLabel = formatRewardClaimLabel({
                  rewardTier: claim.rewardTier,
                  rewardTierDays: claim.rewardTierDays,
                  discountPercent: claim.discountPercent,
                  limitIncreaseAmount: claim.limitIncreaseAmount,
                  choiceType: linkedPlan?.rewardChoiceType || bracket.optionType,
                  profileBadge: claim.profileBadge
                });
                const isBusy = busyId === claim.id;
                const isAuditing = auditedClaimId === claim.id;
                const hasOverdueLoan = userOverdueMap.get(claim.userId) || false;
                const dateLabel = new Date(claim.createdAt || claim.grantedAtIso).toLocaleString('en-GB', {
                  day: '2-digit',
                  month: 'short',
                  year: 'numeric',
                  hour: '2-digit',
                  minute: '2-digit'
                });
                const choiceValue =
                  rewardChoiceMap[claim.id] ||
                  (linkedPlan?.rewardChoiceSelected === 'limit_increase' || linkedPlan?.rewardChoiceSelected === 'subscription_discount'
                    ? linkedPlan.rewardChoiceSelected
                    : claim.selectedOption === 'limit_increase'
                    ? 'limit_increase'
                    : 'subscription_discount');

                return (
                  <div
                    key={claim.id}
                    className="p-5 rounded-2xl bg-[#0D1732] border border-amber-400/30 space-y-3.5"
                  >
                    {/* Header */}
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="px-2 py-0.5 rounded bg-amber-400/20 text-amber-200 text-[10px] font-extrabold uppercase">
                            Pending Verification
                          </span>
                          <span className="px-2 py-0.5 rounded bg-white/[0.07] text-slate-200 text-[10px] font-bold">
                            {claim.isFirstPlan ? 'First Plan' : 'Follow-up Plan'}
                          </span>
                          <span
                            className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                              isPaymentVerified
                                ? 'bg-emerald-500/20 text-emerald-300'
                                : 'bg-amber-500/20 text-amber-300'
                            }`}
                          >
                            {isPaymentVerified ? 'Payment Verified' : 'Awaiting Week 1 Verification'}
                          </span>
                        </div>

                        <div className="mt-1.5 flex items-center gap-2 flex-wrap">
                          <h3 className="text-base font-bold text-white">
                            {claim.userName || member?.name || 'Member'}
                          </h3>
                          <span className="text-xs font-mono text-amber-300">
                            {claim.memberId || member?.memberId || claim.userId.slice(0, 8)}
                          </span>
                          {onViewMember && (
                            <button
                              type="button"
                              onClick={() => onViewMember(claim.userId)}
                              className="text-[11px] font-bold text-sky-300 hover:underline cursor-pointer"
                            >
                              View Member
                            </button>
                          )}
                        </div>

                        <p className="text-xs text-slate-300 mt-0.5">
                          Plan: <strong className="text-white">{claim.planTitle}</strong> · ৳
                          {Number(weeklyAmt).toLocaleString()}/wk × {durationWks}w
                        </p>
                      </div>

                      <div className="text-right shrink-0">
                        <div className="text-xs font-bold text-amber-300">{rewardLabel}</div>
                        <div className="text-[11px] text-slate-400 mt-0.5">{dateLabel}</div>
                      </div>
                    </div>

                    {/* Audit Details Grid */}
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 p-3 rounded-xl bg-white/[0.03] border border-white/10 text-xs">
                      <div>
                        <span className="text-slate-400 block text-[10px]">Payment Method</span>
                        <span className="font-bold text-white">{paymentMethodLabel}</span>
                      </div>
                      <div>
                        <span className="text-slate-400 block text-[10px]">Week 1 Amount</span>
                        <span className="font-extrabold text-emerald-300 tabular-nums">
                          ৳{Number(week1Amount).toLocaleString()}
                        </span>
                      </div>
                      {isBalancePayment ? (
                        <div>
                          <span className="text-slate-400 block text-[10px]">Flexible Before / After</span>
                          <span className="font-mono font-bold text-white tabular-nums">
                            {claim.balanceBefore !== undefined && claim.balanceAfter !== undefined
                              ? `৳${claim.balanceBefore.toLocaleString()} → ৳${claim.balanceAfter.toLocaleString()}`
                              : `Live: ৳${Number(member?.totalDeposit || 0).toLocaleString()}`}
                          </span>
                        </div>
                      ) : (
                        <div>
                          <span className="text-slate-400 block text-[10px]">External TrxID</span>
                          <span className="font-mono font-bold text-amber-300 break-all">
                            {claim.transactionId || ledgerTx?.transactionId || linkedInst?.transactionId || '—'}
                          </span>
                        </div>
                      )}
                    </div>

                    {/* Ledger Audit Drawer Toggle */}
                    <div className="space-y-2">
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <button
                          type="button"
                          onClick={() => setAuditedClaimId(isAuditing ? null : claim.id)}
                          className="text-xs font-bold text-sky-300 hover:text-sky-200 inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          <FileSearch className="w-3.5 h-3.5" />
                          {isAuditing ? 'Hide Ledger Audit' : 'Audit Ledger Entry'}
                          {isAuditing ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                        </button>

                        {!isPaymentVerified && (
                          <button
                            type="button"
                            onClick={() => setActiveTab('deposits')}
                            className="text-[11px] font-bold text-amber-300 hover:underline cursor-pointer"
                          >
                            Verify Week 1 in Pending Installments →
                          </button>
                        )}
                      </div>

                      {isAuditing && (
                        <div className="p-3 rounded-xl bg-[#070E20] border border-sky-400/25 text-[11px] text-slate-300 space-y-1 font-mono">
                          <div>
                            Tx Doc ID: <strong className="text-white">{ledgerTx?.id || claim.linkedTxId || 'Not found'}</strong>
                          </div>
                          <div>
                            Memo ID: <strong className="text-amber-300">{ledgerTx?.memoId || claim.memoId || '—'}</strong> · Status:{' '}
                            <strong className="text-emerald-300">{ledgerTx?.status || '—'}</strong> · Type:{' '}
                            <strong className="text-white">{ledgerTx?.type || '—'}</strong>
                          </div>
                          <div>
                            Amount: <strong className="text-white">৳{Number(ledgerTx?.amount || week1Amount).toLocaleString()}</strong>
                            {(claim.accountNumber || ledgerTx?.accountNumber) && (
                              <>
                                {' '}
                                · Sender: <strong className="text-white">{claim.accountNumber || ledgerTx?.accountNumber}</strong>
                              </>
                            )}
                          </div>
                          {ledgerTx?.reference && <div className="text-slate-400">Ref: {ledgerTx.reference}</div>}
                        </div>
                      )}
                    </div>

                    {/* Choice selector when bracket supports or_choice (8w / 15w / 24w) */}
                    {bracket.optionType === 'or_choice' && (
                      <div className="p-2.5 rounded-xl bg-white/[0.03] border border-white/10 space-y-1.5">
                        <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                          Bonus Perk to Grant ({bracket.bracketWeeks}w Choice)
                        </div>
                        <div className="grid grid-cols-2 gap-2">
                          <button
                            type="button"
                            onClick={() =>
                              setRewardChoiceMap((prev) => ({ ...prev, [claim.id]: 'subscription_discount' }))
                            }
                            className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold border cursor-pointer ${
                              choiceValue === 'subscription_discount'
                                ? 'bg-amber-400/20 border-amber-400/60 text-amber-200'
                                : 'bg-white/[0.03] border-white/10 text-slate-300'
                            }`}
                          >
                            {bracket.discountPercent}% Subscription Discount
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setRewardChoiceMap((prev) => ({ ...prev, [claim.id]: 'limit_increase' }))
                            }
                            className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold border cursor-pointer ${
                              choiceValue === 'limit_increase'
                                ? 'bg-emerald-500/20 border-emerald-400/60 text-emerald-200'
                                : 'bg-white/[0.03] border-white/10 text-slate-300'
                            }`}
                          >
                            +৳{bracket.limitIncreaseAmount} Limit Boost{hasOverdueLoan ? ' (Deferred: Overdue)' : ''}
                          </button>
                        </div>
                      </div>
                    )}

                    {/* Denial reason input & Decision Buttons */}
                    <div className="space-y-2 pt-1">
                      <input
                        type="text"
                        value={rewardDenyReasonMap[claim.id] || ''}
                        onChange={(e) =>
                          setRewardDenyReasonMap((prev) => ({ ...prev, [claim.id]: e.target.value }))
                        }
                        placeholder="Denial reason (required if clicking Deny)..."
                        className="w-full px-3 py-2 rounded-xl bg-[#070E20] border border-white/10 text-xs text-white placeholder:text-slate-500"
                      />

                      {(!isPaymentVerified || Boolean(isPlanStopped)) && (
                        <p className="text-[11px] text-amber-200/90">
                          {isPlanStopped
                            ? 'Plan is cancelled or emergency-unlocked — deny this reward claim.'
                            : 'Verify the Week 1 external deposit in Pending Installments before approving.'}
                        </p>
                      )}

                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          disabled={isBusy || !isPaymentVerified || Boolean(isPlanStopped)}
                          onClick={() => handleApproveRewardClaim(claim)}
                          className="flex-1 min-w-[160px] py-2.5 px-3 rounded-xl bg-gradient-to-r from-emerald-500 to-emerald-400 hover:from-emerald-400 hover:to-emerald-300 disabled:opacity-40 text-slate-950 font-extrabold text-xs inline-flex items-center justify-center gap-1.5 cursor-pointer"
                        >
                          {isBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
                          Approve Reward
                        </button>

                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleDenyRewardClaim(claim)}
                          className="py-2.5 px-3.5 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 disabled:opacity-40 border border-rose-400/35 text-rose-200 font-bold text-xs inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          <XCircle className="w-3.5 h-3.5" /> Deny
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Reviewed Reward Decisions Log */}
          <div className="rounded-2xl bg-[#0B142B] border border-white/10 overflow-hidden">
            <div className="px-4 py-3 border-b border-white/[0.07] text-xs font-bold uppercase tracking-wider text-slate-400">
              Reviewed Reward Decisions ({reviewedRewardClaims.length})
            </div>
            {reviewedRewardClaims.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-400">No reviewed reward decisions yet.</div>
            ) : (
              <div className="divide-y divide-white/[0.07]">
                {reviewedRewardClaims.map((rg) => {
                  const isDenied = rg.status === 'denied';
                  const isApproved = rg.status === 'approved' || rg.status === 'active' || rg.status === 'claimed';
                  const decisionDate = rg.decidedAt || rg.updatedAt || rg.grantedAtIso;
                  return (
                    <div key={rg.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="flex items-start gap-3">
                        <div
                          className={`w-9 h-9 rounded-xl border flex items-center justify-center shrink-0 ${
                            isDenied
                              ? 'bg-rose-500/15 border-rose-400/30 text-rose-300'
                              : isApproved
                              ? 'bg-emerald-500/15 border-emerald-400/30 text-emerald-300'
                              : 'bg-amber-400/15 border-amber-300/30 text-amber-300'
                          }`}
                        >
                          <Award className="w-4 h-4" />
                        </div>
                        <div>
                          <div className="text-sm font-bold text-white flex items-center gap-2 flex-wrap">
                            {rg.userName || rg.userId} — {rg.planTitle}
                            {rg.isFirstPlan && (
                              <span className="px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 text-[9px] font-extrabold uppercase">
                                First Plan
                              </span>
                            )}
                          </div>
                          <div className="text-xs text-slate-300 mt-0.5">
                            {rg.rewardTier.toUpperCase()} ({rg.rewardTierDays}d)
                            {rg.limitIncreaseAmount > 0 ? ` · +৳${rg.limitIncreaseAmount} Limit (${rg.limitIncreaseStatus})` : ''}
                            {rg.discountPercent > 0 ? ` · ${rg.discountPercent}% Discount (${rg.discountStatus})` : ''}
                            {rg.profileBadge ? ` · Badge: ${rg.profileBadge}` : ''}
                          </div>
                          {rg.decidedBy && (
                            <div className="text-[11px] text-slate-400 mt-0.5">
                              By {rg.decidedByName || rg.decidedBy} ·{' '}
                              {decisionDate ? new Date(decisionDate).toLocaleString('en-GB') : ''}
                              {rg.subscriptionGrantedUntilIso &&
                                ` · Tier valid until ${new Date(rg.subscriptionGrantedUntilIso).toLocaleDateString('en-GB')}`}
                            </div>
                          )}
                          {rg.denialReason && (
                            <div className="text-[11px] text-rose-300 mt-0.5">Denial reason: {rg.denialReason}</div>
                          )}
                        </div>
                      </div>
                      <span
                        className={`px-2.5 py-1 rounded-lg border text-xs font-bold uppercase self-start sm:self-center ${
                          isDenied
                            ? 'bg-rose-500/15 border-rose-400/30 text-rose-200'
                            : isApproved
                            ? 'bg-emerald-500/15 border-emerald-400/30 text-emerald-200'
                            : 'bg-amber-400/15 border-amber-300/30 text-amber-200'
                        }`}
                      >
                        {rg.status}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
