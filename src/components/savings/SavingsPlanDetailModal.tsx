import React, { useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Award,
  Check,
  CheckCircle2,
  Clock,
  CreditCard,
  Flame,
  Gift,
  Lock,
  PauseCircle,
  PlayCircle,
  Plus,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Unlock,
  Wallet,
  X
} from 'lucide-react';
import type { Firestore } from 'firebase/firestore';
import type {
  SavingsEmergencyRequest,
  SavingsInstallment,
  SavingsPlan,
  WithdrawalMode
} from '../../types/savings';
import type { UserProfile } from '../../App';
import {
  evaluateSavingsPlanState,
  formatRewardClaimLabel,
  getAllowedStricterModes,
  getWithdrawalModeMeta,
  MAX_PAUSE_WEEKS_PER_PLAN,
  resolveRewardBracket,
  SHARIAH_REWARD_DISCLAIMER
} from '../../utils/savingsEngine';
import {
  cancelSavingsPlan,
  moveCompletedPlanToFlexible,
  pauseSavingsPlan,
  resumeSavingsPlan,
  strengthenSavingsWithdrawalMode
} from '../../services/savingsService';

interface SavingsPlanDetailModalProps {
  isOpen: boolean;
  onClose: () => void;
  db: Firestore;
  plan: SavingsPlan;
  installments: SavingsInstallment[];
  emergencyRequests: SavingsEmergencyRequest[];
  user: UserProfile;
  hasOverdueLoan: boolean;
  addToast: (title: string, message: string, type?: 'success' | 'info' | 'warning') => void;
  onOpenPaySheet: (mode: 'installment' | 'extra_deposit', weekIndex: number) => void;
  onOpenRewardChoice: () => void;
  onOpenEmergency: () => void;
  onOpenCertificate: () => void;
  dispatchSavingsEvent?: (eventType: string, payload: any) => Promise<void>;
}

export const SavingsPlanDetailModal: React.FC<SavingsPlanDetailModalProps> = ({
  isOpen,
  onClose,
  db,
  plan,
  installments,
  emergencyRequests,
  user,
  addToast,
  onOpenPaySheet,
  onOpenRewardChoice,
  onOpenEmergency,
  onOpenCertificate,
  dispatchSavingsEvent
}) => {
  const [pauseOpen, setPauseOpen] = useState(false);
  const [pauseWeeks, setPauseWeeks] = useState(1);
  const [upgradeOpen, setUpgradeOpen] = useState(false);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [busyAction, setBusyAction] = useState(false);

  if (!isOpen) return null;

  const evalState = evaluateSavingsPlanState(plan, installments);
  const bracket = resolveRewardBracket(plan.durationWeeks);
  const modeMeta = getWithdrawalModeMeta(plan.withdrawalMode);
  const stricterModes = getAllowedStricterModes(plan.withdrawalMode);
  const remainingPauseAllowance = Math.max(0, MAX_PAUSE_WEEKS_PER_PLAN - (plan.pauseWeeksUsed || 0));

  const planEmergencyReq = emergencyRequests
    .filter((r) => r.planId === plan.id && !['cancelled', 'rejected', 'expired'].includes(r.status))
    .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))[0];

  const rejectedFirstDeposit =
    plan.status === 'pending_first_deposit' && evalState.pendingAmount === 0 && evalState.savedAmount === 0
      ? installments
          .filter((i) => i.planId === plan.id && i.status === 'rejected')
          .sort((a, b) => String(b.decidedAt || b.updatedAt || b.createdAt).localeCompare(String(a.decidedAt || a.updatedAt || a.createdAt)))[0] || null
      : null;

  const ringRadius = 46;
  const ringCirc = 2 * Math.PI * ringRadius;
  const ringDashOffset = ringCirc - (evalState.progressPercent / 100) * ringCirc;

  const daysAgo = Math.max(
    0,
    Math.floor((Date.now() - new Date(plan.createdAt || Date.now()).getTime()) / 86400000)
  );
  const startedLabel =
    daysAgo === 0 ? 'Started today' : daysAgo < 7 ? `Started ${daysAgo}d ago` : `Started ${Math.floor(daysAgo / 7)} weeks ago`;

  const handlePauseSubmit = async () => {
    setBusyAction(true);
    try {
      await pauseSavingsPlan(db, plan, pauseWeeks);
      await dispatchSavingsEvent?.('savings_plan_paused', {
        user: { uid: user.uid, name: user.name, email: user.email, memberId: user.memberId },
        loanId: plan.id,
        tx: { loanReason: plan.title },
        customNotes: `${pauseWeeks} week(s)`
      });
      addToast('Plan Paused', `"${plan.title}" paused for ${pauseWeeks} week(s). Due dates shifted smoothly.`, 'info');
      setPauseOpen(false);
    } catch (err: any) {
      addToast('Pause Unavailable', err?.message || 'Could not pause plan.', 'warning');
    } finally {
      setBusyAction(false);
    }
  };

  const handleResume = async () => {
    setBusyAction(true);
    try {
      await resumeSavingsPlan(db, plan);
      await dispatchSavingsEvent?.('savings_plan_resumed', {
        user: { uid: user.uid, name: user.name, email: user.email, memberId: user.memberId },
        loanId: plan.id,
        tx: { loanReason: plan.title }
      });
      addToast('Plan Resumed', `"${plan.title}" is active again.`, 'success');
    } catch (err: any) {
      addToast('Resume Failed', err?.message || 'Could not resume plan.', 'warning');
    } finally {
      setBusyAction(false);
    }
  };

  const handleStrengthenMode = async (nextMode: WithdrawalMode) => {
    setBusyAction(true);
    try {
      await strengthenSavingsWithdrawalMode(db, plan, nextMode);
      addToast(
        'Discipline Tightened',
        `Withdrawal mode strengthened to ${getWithdrawalModeMeta(nextMode).label}.`,
        'success'
      );
      setUpgradeOpen(false);
    } catch (err: any) {
      addToast('Mode Error', err?.message || 'Could not update withdrawal mode.', 'warning');
    } finally {
      setBusyAction(false);
    }
  };

  const handleMoveToFlexible = async () => {
    setBusyAction(true);
    try {
      const res = await moveCompletedPlanToFlexible(db, plan, user, false);
      addToast(
        'Moved to Flexible Balance',
        `৳${res.movedAmount.toLocaleString()} added to your Flexible Balance.`,
        'success'
      );
    } catch (err: any) {
      addToast('Move Unavailable', err?.message || 'Cannot release funds yet.', 'warning');
    } finally {
      setBusyAction(false);
    }
  };

  const handleCancelPlan = async () => {
    setBusyAction(true);
    try {
      const res = await cancelSavingsPlan(db, plan, user);
      await dispatchSavingsEvent?.('savings_plan_cancelled', {
        user: { uid: user.uid, name: user.name, email: user.email, memberId: user.memberId },
        loanId: plan.id,
        tx: { amount: res.refundedAmount, loanReason: plan.title }
      });
      addToast(
        'Plan Cancelled (0 Fees)',
        `৳${res.refundedAmount.toLocaleString()} returned to your Flexible Balance. Loyalty rewards were revoked.`,
        'info'
      );
      setCancelOpen(false);
      onClose();
    } catch (err: any) {
      addToast('Cancel Failed', err?.message || 'Could not cancel plan.', 'warning');
    } finally {
      setBusyAction(false);
    }
  };

  const formatTimelineDate = (iso: string) =>
    new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });

  return (
    <div
      className="fixed inset-0 z-[125] flex items-end sm:items-center justify-center p-0 sm:p-4 bg-[#020612]/88 backdrop-blur-md animate-in fade-in duration-200"
      role="dialog"
      aria-modal="true"
      aria-label={plan.title}
    >
      <div className="w-full max-w-lg rounded-t-[28px] sm:rounded-[28px] bg-gradient-to-b from-[#0C1631] via-[#060E21] to-[#040915] border border-amber-400/25 shadow-[0_32px_90px_rgba(0,0,0,0.9)] overflow-hidden max-h-[94vh] flex flex-col">
        {/* Header */}
        <div className="px-5 pt-5 pb-3.5 border-b border-white/[0.08] flex items-center justify-between gap-3 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="w-9 h-9 rounded-full bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 flex items-center justify-center text-slate-200 cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <div className="text-center min-w-0">
            <h2 className="text-base sm:text-lg font-bold text-white truncate">{plan.title}</h2>
            <p className="text-[11px] text-slate-400">
              {startedLabel} · {plan.durationWeeks}w × ৳{plan.weeklyAmount.toLocaleString()}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-9 h-9 rounded-full bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 flex items-center justify-center text-slate-300 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="p-5 sm:p-6 overflow-y-auto space-y-5 flex-1">
          {/* Progress Ring Summary Card */}
          <div className="rounded-2xl p-5 bg-gradient-to-br from-[#111D3D] via-[#0A132B] to-[#070E21] border border-white/12 flex items-center justify-between gap-4">
            <div className="relative w-28 h-28 flex items-center justify-center shrink-0">
              <svg className="w-28 h-28 -rotate-90" viewBox="0 0 110 110">
                <circle
                  cx="55"
                  cy="55"
                  r={ringRadius}
                  fill="none"
                  stroke="rgba(255,255,255,0.08)"
                  strokeWidth="8"
                />
                <circle
                  cx="55"
                  cy="55"
                  r={ringRadius}
                  fill="none"
                  stroke="url(#detailRingGrad)"
                  strokeWidth="8"
                  strokeLinecap="round"
                  strokeDasharray={ringCirc}
                  strokeDashoffset={ringDashOffset}
                />
                <defs>
                  <linearGradient id="detailRingGrad" x1="0" y1="0" x2="1" y2="1">
                    <stop offset="0%" stopColor="#FBBF24" />
                    <stop offset="100%" stopColor="#34D399" />
                  </linearGradient>
                </defs>
              </svg>
              <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
                <span className="text-2xl font-extrabold text-white tabular-nums">
                  {evalState.progressPercent}%
                </span>
                <span className="text-[10px] font-semibold text-slate-400">Complete</span>
              </div>
            </div>

            <div className="flex-1 space-y-3">
              <div>
                <div className="text-[11px] text-slate-400">Saved</div>
                <div className="text-2xl font-extrabold text-white tabular-nums">
                  ৳{evalState.savedAmount.toLocaleString()}
                </div>
              </div>
              <div>
                <div className="flex items-center justify-between text-[11px]">
                  <span className="text-slate-400">Remaining</span>
                  <span className="font-bold text-amber-300 tabular-nums">
                    ৳{evalState.remainingAmount.toLocaleString()}
                  </span>
                </div>
                <div className="w-full h-1.5 rounded-full bg-white/10 mt-1 overflow-hidden">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-amber-400 to-emerald-400 transition-all duration-500"
                    style={{ width: `${Math.max(4, evalState.progressPercent)}%` }}
                  />
                </div>
              </div>
              <div className="flex items-center gap-2 text-xs font-bold text-amber-300">
                <Flame className="w-4 h-4 text-amber-400" />
                {evalState.currentStreak} week streak
              </div>
            </div>
          </div>

          {/* Pending External Verification Notice */}
          {evalState.pendingAmount > 0 && (
            <div className="p-3.5 rounded-2xl bg-amber-500/12 border border-amber-400/35 flex items-start gap-2.5 text-xs text-amber-100">
              <Clock className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
              <span>
                <strong>৳{evalState.pendingAmount.toLocaleString()} Pending Verification:</strong> Submitted external payment will unlock goal progress as soon as Admin confirms it.
              </span>
            </div>
          )}

          {/* Rejected Week 1 Deposit Notice + Resubmit CTA */}
          {rejectedFirstDeposit && (
            <div className="p-3.5 rounded-2xl bg-rose-500/12 border border-rose-400/40 space-y-2.5 text-xs text-rose-100">
              <div className="flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                <span>
                  <strong>Week 1 Payment Rejected:</strong>{' '}
                  {rejectedFirstDeposit.adminNotes || 'Verification mismatch.'} Please resubmit your Week 1 payment to activate this goal.
                </span>
              </div>
              <button
                type="button"
                onClick={() => onOpenPaySheet('installment', 1)}
                className="w-full py-2 px-3 rounded-xl bg-rose-500 hover:bg-rose-400 text-white font-bold text-xs cursor-pointer"
              >
                Resubmit Week 1 Payment (৳{plan.weeklyAmount.toLocaleString()})
              </button>
            </div>
          )}

          {/* Installment Timeline */}
          <div className="rounded-2xl p-4 bg-[#081024] border border-white/10 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-white">Installment timeline</h3>
              <span className="text-[11px] text-slate-400">
                {evalState.weeksCovered} / {plan.durationWeeks} weeks covered
              </span>
            </div>

            <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
              {evalState.timeline.map((item) => {
                const isPaid = item.status === 'paid';
                const isPending = item.status === 'pending_verification';
                const isDue = item.status === 'due_today' || item.status === 'grace';
                const isShifted = item.status === 'shifted';
                return (
                  <div
                    key={item.weekIndex}
                    className={`flex items-center justify-between px-3 py-2 rounded-xl border text-xs ${
                      isPaid
                        ? 'bg-emerald-500/8 border-emerald-400/20'
                        : isPending
                        ? 'bg-amber-500/10 border-amber-400/35'
                        : isDue
                        ? 'bg-amber-400/12 border-amber-400/45'
                        : 'bg-white/[0.02] border-white/[0.06]'
                    }`}
                  >
                    <div className="flex items-center gap-2.5">
                      <div
                        className={`w-6 h-6 rounded-full flex items-center justify-center text-[10px] font-extrabold ${
                          isPaid
                            ? 'bg-emerald-400/20 border border-emerald-400 text-emerald-300'
                            : isPending
                            ? 'bg-amber-400/20 border border-amber-300 text-amber-300'
                            : isDue
                            ? 'bg-amber-400 text-slate-950'
                            : 'bg-white/[0.06] border border-white/15 text-slate-400'
                        }`}
                      >
                        {isPaid ? <Check className="w-3.5 h-3.5" /> : item.weekIndex}
                      </div>
                      <div>
                        <div className="font-bold text-white">
                          Week {item.weekIndex}{' '}
                          <span className="text-slate-400 font-semibold tabular-nums">
                            · ৳{item.amount.toLocaleString()}
                          </span>
                        </div>
                        <div className="text-[10px] text-slate-400">
                          Due {formatTimelineDate(item.dueDateIso)}
                          {isShifted ? ' · Shifted +1w (0 fees)' : ''}
                        </div>
                      </div>
                    </div>
                    <span
                      className={`text-[11px] font-bold ${
                        isPaid
                          ? 'text-emerald-300'
                          : isPending
                          ? 'text-amber-300'
                          : item.status === 'due_today'
                          ? 'text-amber-200'
                          : item.status === 'grace'
                          ? 'text-orange-300'
                          : isShifted
                          ? 'text-sky-300'
                          : 'text-slate-400'
                      }`}
                    >
                      {isPaid
                        ? 'Paid'
                        : isPending
                        ? 'Pending Verification'
                        : item.status === 'due_today'
                        ? 'Due Today'
                        : item.status === 'grace'
                        ? 'Grace (+2d)'
                        : isShifted
                        ? 'Shifted'
                        : 'Upcoming'}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Withdrawal Mode Card */}
          <div className="rounded-2xl p-4 bg-[#081024] border border-white/10 space-y-2.5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-amber-400/15 border border-amber-300/30 flex items-center justify-center text-amber-300">
                  {plan.withdrawalMode === 'flexible_goal' ? (
                    <Unlock className="w-4 h-4 text-emerald-300" />
                  ) : (
                    <Lock className="w-4 h-4" />
                  )}
                </div>
                <div>
                  <div className="text-xs font-bold text-white">{modeMeta.label}</div>
                  <div className="text-[11px] text-slate-400">{modeMeta.shortDesc}</div>
                </div>
              </div>
              {stricterModes.length > 0 && plan.status !== 'cancelled' && !plan.fundsMovedToFlexible && (
                <button
                  type="button"
                  onClick={() => setUpgradeOpen((v) => !v)}
                  className="px-2.5 py-1 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] border border-white/15 text-[11px] font-bold text-amber-300 cursor-pointer shrink-0"
                >
                  Tighten
                </button>
              )}
            </div>

            {upgradeOpen && stricterModes.length > 0 && (
              <div className="pt-2.5 border-t border-white/10 space-y-2">
                <div className="text-[11px] text-slate-300">
                  You can only tighten commitment mid-plan (cannot be loosened):
                </div>
                <div className="flex flex-wrap gap-2">
                  {stricterModes.map((m) => (
                    <button
                      key={m}
                      type="button"
                      disabled={busyAction}
                      onClick={() => handleStrengthenMode(m)}
                      className="px-3 py-1.5 rounded-xl bg-amber-400/15 hover:bg-amber-400/25 border border-amber-300/40 text-xs font-bold text-amber-200 cursor-pointer"
                    >
                      Switch to {getWithdrawalModeMeta(m).label}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Loyalty Reward Status Card */}
          {(() => {
            const rewardLabel = formatRewardClaimLabel({
              rewardTier: plan.rewardTier,
              rewardTierDays: plan.rewardTierDays,
              discountPercent: plan.rewardDiscountPercent,
              limitIncreaseAmount: plan.rewardLimitAmount,
              choiceType: plan.rewardChoiceType,
              profileBadge: plan.rewardProfileBadge
            });
            const isPendingVerify = plan.rewardStatus === 'pending_verification';
            const isApproved =
              plan.rewardStatus === 'approved' ||
              plan.rewardStatus === 'active' ||
              plan.rewardStatus === 'claimed';
            const isDenied = plan.rewardStatus === 'denied';

            return (
              <div
                className={`rounded-2xl p-4 border space-y-2 ${
                  isDenied
                    ? 'bg-rose-500/10 border-rose-400/30'
                    : isApproved
                    ? 'bg-gradient-to-r from-emerald-500/15 via-[#111C33] to-amber-500/10 border-emerald-400/35'
                    : 'bg-gradient-to-r from-amber-500/15 via-[#181B2C] to-emerald-500/10 border-amber-400/35'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <div
                      className={`w-9 h-9 rounded-xl border flex items-center justify-center shrink-0 ${
                        isDenied
                          ? 'bg-rose-500/20 border-rose-400/35 text-rose-300'
                          : isApproved
                          ? 'bg-emerald-500/20 border-emerald-400/35 text-emerald-300'
                          : 'bg-amber-400/20 border-amber-300/35 text-amber-300'
                      }`}
                    >
                      <Gift className="w-4 h-4" />
                    </div>
                    <div>
                      <div
                        className={`text-[10px] font-bold uppercase tracking-wider ${
                          isDenied
                            ? 'text-rose-300'
                            : isApproved
                            ? 'text-emerald-300'
                            : 'text-amber-300'
                        }`}
                      >
                        {isPendingVerify
                          ? 'পুরস্কার যাচাই চলছে'
                          : isApproved
                          ? 'পুরস্কার অনুমোদিত হয়েছে'
                          : isDenied
                          ? 'পুরস্কার অনুমোদিত হয়নি'
                          : `${bracket.label} Reward · ${plan.rewardStatus.replace('_', ' ')}`}
                      </div>
                      <div className="text-xs font-bold text-white">{rewardLabel}</div>
                    </div>
                  </div>

                  {((plan.rewardStatus === 'awaiting_choice' || plan.rewardStatus === 'pending_verification') &&
                    plan.rewardChoiceType === 'or_choice') && (
                    <button
                      type="button"
                      onClick={onOpenRewardChoice}
                      className="px-3 py-1.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs font-extrabold cursor-pointer shrink-0"
                    >
                      {plan.rewardChoiceSelected && plan.rewardChoiceSelected !== 'none' ? 'Change Pick' : 'Choose Perk'}
                    </button>
                  )}
                </div>

                {isPendingVerify && (
                  <p className="text-[11px] text-amber-200/90">
                    Not granted yet · No tier change until Admin verification completes.
                  </p>
                )}

                {isDenied && (
                  <p className="text-[11px] text-rose-200/90">
                    {plan.rewardSuspendedReason || 'Denied after Admin verification.'} Your savings plan and balance remain active and safe.
                  </p>
                )}

                <p className="text-[10px] text-slate-400">{SHARIAH_REWARD_DISCLAIMER}</p>
              </div>
            );
          })()}

          {/* Pause Controls */}
          {plan.status !== 'cancelled' && plan.status !== 'pending_first_deposit' && !evalState.isTargetReached && !plan.fundsMovedToFlexible && (
            <div className="rounded-2xl p-4 bg-[#081024] border border-white/10 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <div className="text-xs font-bold text-white">Need a breather? (Pause Plan)</div>
                  <div className="text-[11px] text-slate-400">
                    {remainingPauseAllowance} of {MAX_PAUSE_WEEKS_PER_PLAN} pause weeks remaining · 0 fees
                  </div>
                </div>
                {plan.status === 'paused' ? (
                  <button
                    type="button"
                    disabled={busyAction}
                    onClick={handleResume}
                    className="px-3 py-1.5 rounded-xl bg-emerald-400/20 hover:bg-emerald-400/30 border border-emerald-400/40 text-xs font-bold text-emerald-200 inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <PlayCircle className="w-3.5 h-3.5" /> Resume
                  </button>
                ) : (
                  remainingPauseAllowance > 0 && (
                    <button
                      type="button"
                      onClick={() => setPauseOpen((v) => !v)}
                      className="px-3 py-1.5 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] border border-white/15 text-xs font-bold text-slate-200 inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <PauseCircle className="w-3.5 h-3.5" /> Pause
                    </button>
                  )
                )}
              </div>

              {pauseOpen && (
                <div className="pt-2.5 border-t border-white/10 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2">
                    <span className="text-xs text-slate-300">Weeks:</span>
                    {[1, 2, 3, 4]
                      .filter((w) => w <= remainingPauseAllowance)
                      .map((w) => (
                        <button
                          key={w}
                          type="button"
                          onClick={() => setPauseWeeks(w)}
                          className={`w-7 h-7 rounded-lg text-xs font-bold cursor-pointer ${
                            pauseWeeks === w
                              ? 'bg-amber-400 text-slate-950'
                              : 'bg-white/[0.06] text-slate-300'
                          }`}
                        >
                          {w}
                        </button>
                      ))}
                  </div>
                  <button
                    type="button"
                    disabled={busyAction}
                    onClick={handlePauseSubmit}
                    className="px-3 py-1.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs font-extrabold cursor-pointer"
                  >
                    Confirm Pause
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Action Buttons Stack */}
          <div className="space-y-2.5">
            {evalState.isTargetReached && (
              <>
                <button
                  type="button"
                  onClick={onOpenCertificate}
                  className="w-full py-3.5 px-4 rounded-2xl bg-gradient-to-r from-amber-400 to-amber-500 hover:from-amber-300 hover:to-amber-400 text-slate-950 font-extrabold text-sm flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Award className="w-4 h-4" /> View Completion Certificate
                </button>
                {evalState.canReleaseFunds && !plan.fundsMovedToFlexible && (
                  <button
                    type="button"
                    disabled={busyAction}
                    onClick={handleMoveToFlexible}
                    className="w-full py-3.5 px-4 rounded-2xl bg-gradient-to-r from-emerald-500 to-emerald-400 text-slate-950 font-extrabold text-sm flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <Wallet className="w-4 h-4" /> Move ৳{evalState.savedAmount.toLocaleString()} to Flexible Balance
                  </button>
                )}
              </>
            )}

            {!evalState.isTargetReached && plan.status !== 'cancelled' && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => onOpenPaySheet('installment', evalState.nextDueWeekIndex || 1)}
                  className="py-3.5 px-4 rounded-2xl bg-gradient-to-r from-emerald-500 to-emerald-400 hover:from-emerald-400 hover:to-emerald-300 text-slate-950 font-extrabold text-sm flex items-center justify-center gap-2 shadow-[0_8px_24px_rgba(16,185,129,0.28)] cursor-pointer"
                >
                  <CreditCard className="w-4 h-4" /> Pay Installment
                </button>
                <button
                  type="button"
                  onClick={() => onOpenPaySheet('extra_deposit', 0)}
                  className="py-3.5 px-4 rounded-2xl bg-white/[0.06] hover:bg-white/[0.12] border border-white/15 text-white font-bold text-sm flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Plus className="w-4 h-4 text-amber-300" /> Add Extra Deposit
                </button>
              </div>
            )}

            {/* Release Under Flexible Goal OR Emergency Unlock */}
            {!evalState.isTargetReached &&
              plan.withdrawalMode === 'flexible_goal' &&
              evalState.savedAmount > 0 &&
              !plan.fundsMovedToFlexible && (
                <button
                  type="button"
                  disabled={busyAction}
                  onClick={handleMoveToFlexible}
                  className="w-full py-3 px-4 rounded-2xl bg-white/[0.05] hover:bg-white/[0.1] border border-emerald-400/35 text-emerald-200 font-bold text-xs flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Wallet className="w-4 h-4" /> Withdraw Flexible Goal Early (Cancels Loyalty Reward)
                </button>
              )}

            {plan.status !== 'cancelled' && !plan.fundsMovedToFlexible && evalState.savedAmount > 0 && (
              <button
                type="button"
                onClick={onOpenEmergency}
                className="w-full py-3.5 px-4 rounded-2xl bg-[#0A1328] hover:bg-[#101D3D] border border-amber-400/30 text-amber-200 font-bold text-sm flex items-center justify-center gap-2 cursor-pointer"
              >
                <ShieldAlert className="w-4 h-4 text-amber-400" />
                {planEmergencyReq
                  ? `Emergency Unlock (${planEmergencyReq.requestNumber} · ${planEmergencyReq.status.replace('_', ' ')})`
                  : 'Emergency Unlock'}
              </button>
            )}

            {plan.status !== 'cancelled' && !plan.fundsMovedToFlexible && (
              <div className="pt-2">
                {!cancelOpen ? (
                  <button
                    type="button"
                    onClick={() => setCancelOpen(true)}
                    className="w-full py-2.5 text-xs font-semibold text-rose-300/80 hover:text-rose-200 flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" /> Cancel Plan (0% fee, refunds to Flexible Balance)
                  </button>
                ) : (
                  <div className="p-3.5 rounded-2xl bg-rose-500/12 border border-rose-400/35 space-y-2.5">
                    <div className="flex items-start gap-2 text-xs text-rose-200">
                      <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                      <span>
                        Cancel "{plan.title}"? All saved funds (৳{evalState.savedAmount.toLocaleString()}) return to Flexible Balance with <strong>0 fees</strong>, but plan loyalty rewards will be revoked.
                        {evalState.pendingAmount > 0 && (
                          <> Note: you also have ৳{evalState.pendingAmount.toLocaleString()} in pending external verification — Admin will reject it once cancelled.</>
                        )}
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setCancelOpen(false)}
                        className="flex-1 py-2 rounded-xl bg-white/[0.08] text-xs font-bold text-white cursor-pointer"
                      >
                        Keep Plan
                      </button>
                      <button
                        type="button"
                        disabled={busyAction}
                        onClick={handleCancelPlan}
                        className="flex-1 py-2 rounded-xl bg-rose-500 hover:bg-rose-400 text-white text-xs font-bold cursor-pointer"
                      >
                        Confirm Cancel
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

          <div className="flex items-center justify-center gap-2 text-[11px] text-slate-500 pt-1">
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
            <span>100% interest-free · Protected inside T.U.T. Member Ledger</span>
          </div>
        </div>
      </div>
    </div>
  );
};
