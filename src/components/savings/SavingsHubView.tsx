import React, { useMemo, useState } from 'react';
import {
  Award,
  ChevronRight,
  Clock,
  Eye,
  EyeOff,
  Flame,
  Plus,
  ShieldCheck,
  Wallet
} from 'lucide-react';
import type { Firestore } from 'firebase/firestore';
import type {
  SavingsEmergencyRequest,
  SavingsInstallment,
  SavingsPlan,
  SuggestedGoalTemplate
} from '../../types/savings';
import type { UserProfile } from '../../App';
import {
  calculateTotalSaved,
  evaluateSavingsPlanState,
  formatRewardClaimLabel,
  getSuggestedGoals,
  MAX_ACTIVE_SAVINGS_PLANS,
  WEEKDAY_NAMES
} from '../../utils/savingsEngine';
import { SavingsSproutIcon } from '../icons/SavingsSproutIcon';
import { SavingsWalletIcon } from '../icons/SavingsWalletIcon';
import { CreateSavingsPlanModal, renderGoalIcon } from './CreateSavingsPlanModal';
import { SavingsPlanDetailModal } from './SavingsPlanDetailModal';
import { PayInstallmentSheet } from './PayInstallmentSheet';
import { RewardChoiceModal } from './RewardChoiceModal';
import { EmergencyUnlockModal } from './EmergencyUnlockModal';
import { PlanCompletionCertificateModal } from './PlanCompletionCertificateModal';

interface SavingsHubViewProps {
  db: Firestore;
  user: UserProfile;
  plans: SavingsPlan[];
  installments: SavingsInstallment[];
  emergencyRequests: SavingsEmergencyRequest[];
  hasOverdueLoan: boolean;
  onOpenFlexibleDeposit: () => void;
  onOpenNotifications?: () => void;
  onOpenLoansTab?: () => void;
  unreadNotificationsCount?: number;
  addToast: (title: string, message: string, type?: 'success' | 'info' | 'warning') => void;
  dispatchSavingsEvent?: (eventType: string, payload: any) => Promise<void>;
  requestedPlanId?: string | null;
  requestedModalView?: 'detail' | 'emergency' | 'create' | null;
  onClearDeepLink?: () => void;
}

const GOAL_ROW_ACCENTS: Record<string, string> = {
  crescent: 'bg-emerald-500/15 border-emerald-400/30 text-emerald-300',
  sparkles: 'bg-pink-500/15 border-pink-400/30 text-pink-300',
  graduation: 'bg-sky-500/15 border-sky-400/30 text-sky-300',
  shield: 'bg-amber-500/15 border-amber-400/30 text-amber-300',
  book: 'bg-indigo-500/15 border-indigo-400/30 text-indigo-300',
  heart: 'bg-rose-500/15 border-rose-400/30 text-rose-300',
  target: 'bg-amber-500/15 border-amber-400/30 text-amber-300'
};

export const SavingsHubView: React.FC<SavingsHubViewProps> = ({
  db,
  user,
  plans,
  installments,
  emergencyRequests,
  hasOverdueLoan,
  onOpenFlexibleDeposit,
  onOpenLoansTab,
  addToast,
  dispatchSavingsEvent,
  requestedPlanId,
  requestedModalView,
  onClearDeepLink
}) => {
  const [hideBalances, setHideBalances] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [selectedTemplate, setSelectedTemplate] = useState<SuggestedGoalTemplate | null>(null);
  const [showAllPopular, setShowAllPopular] = useState(false);

  const [detailPlanId, setDetailPlanId] = useState<string | null>(null);
  const [paySheetState, setPaySheetState] = useState<{
    planId: string;
    mode: 'installment' | 'extra_deposit';
    weekIndex: number;
  } | null>(null);
  const [rewardPlanId, setRewardPlanId] = useState<string | null>(null);
  const [emergencyPlanId, setEmergencyPlanId] = useState<string | null>(null);
  const [certPlanId, setCertPlanId] = useState<string | null>(null);

  // Sync deep-link requests from notifications / deposit modal
  React.useEffect(() => {
    if (!requestedModalView && !requestedPlanId) return;
    if (requestedModalView === 'create') {
      setSelectedTemplate(null);
      setCreateOpen(true);
    } else if (requestedPlanId) {
      if (requestedModalView === 'emergency') {
        setEmergencyPlanId(requestedPlanId);
      } else {
        setDetailPlanId(requestedPlanId);
      }
    }
    onClearDeepLink?.();
  }, [requestedPlanId, requestedModalView, onClearDeepLink]);

  const totals = useMemo(
    () => calculateTotalSaved(user.totalDeposit || 0, plans),
    [user.totalDeposit, plans]
  );

  const activePlans = useMemo(
    () =>
      plans.filter(
        (p) =>
          p.status === 'active' ||
          p.status === 'paused' ||
          p.status === 'pending_first_deposit' ||
          (p.status === 'completed' && !p.fundsMovedToFlexible)
      ),
    [plans]
  );

  const archivedPlans = useMemo(
    () => plans.filter((p) => p.fundsMovedToFlexible || p.status === 'cancelled'),
    [plans]
  );

  const suggestedGoals = useMemo(() => getSuggestedGoals(), []);
  const visibleGoals = showAllPopular ? suggestedGoals : suggestedGoals.slice(0, 4);
  const runningPlansCount = useMemo(
    () =>
      plans.filter(
        (p) => p.status === 'active' || p.status === 'paused' || p.status === 'pending_first_deposit'
      ).length,
    [plans]
  );
  const maxPlansReached = runningPlansCount >= MAX_ACTIVE_SAVINGS_PLANS;

  const fmt = (n: number) => (hideBalances ? '•••••' : `৳${Math.round(n).toLocaleString()}`);

  const detailPlan = detailPlanId ? plans.find((p) => p.id === detailPlanId) || null : null;
  const payPlan = paySheetState ? plans.find((p) => p.id === paySheetState.planId) || null : null;
  const rewardPlan = rewardPlanId ? plans.find((p) => p.id === rewardPlanId) || null : null;
  const emergencyPlan = emergencyPlanId ? plans.find((p) => p.id === emergencyPlanId) || null : null;
  const certPlan = certPlanId ? plans.find((p) => p.id === certPlanId) || null : null;

  const activeEmergencyForPlan = (planId: string) =>
    emergencyRequests.find(
      (r) => r.planId === planId && !['cancelled', 'rejected', 'expired'].includes(r.status)
    ) || null;

  const openCreateWizard = (template: SuggestedGoalTemplate | null = null) => {
    if (maxPlansReached) {
      addToast(
        'Plan Limit Reached',
        `You already have ${MAX_ACTIVE_SAVINGS_PLANS} active plans. Complete or manage an existing plan first.`,
        'info'
      );
      return;
    }
    setSelectedTemplate(template);
    setCreateOpen(true);
  };

  return (
    <div className="space-y-4 pb-28 md:pb-16">
      {/* Compact Header — No duplicate Bell icon */}
      <div className="flex items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-white leading-tight">Savings</h1>
          <div className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-emerald-300 mt-0.5">
            <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
            <span>0% Interest · Shariah-Compliant</span>
          </div>
        </div>
        {user.savingsProfileBadge && (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-amber-400/15 border border-amber-300/35 text-[11px] font-bold text-amber-200 shrink-0">
            <Award className="w-3.5 h-3.5 text-amber-300" />
            <span>{user.savingsProfileBadge}</span>
          </span>
        )}
      </div>

      {/* 1. TOP BALANCE CARD: Total Saved */}
      <div className="relative rounded-[24px] px-5 py-4 bg-gradient-to-br from-[#102042] via-[#0B1530] to-[#071124] border border-amber-400/25 shadow-[0_20px_54px_rgba(0,0,0,0.5)] overflow-hidden">
        <div className="pointer-events-none absolute -top-16 -right-12 w-52 h-52 rounded-full bg-amber-400/15 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-20 left-8 w-44 h-44 rounded-full bg-emerald-400/12 blur-3xl" />

        <div className="relative space-y-3">
          <div className="flex items-start justify-between gap-3">
            <div>
              <div className="flex items-center gap-2 text-xs font-semibold text-slate-300">
                <span>Total Saved</span>
                <button
                  type="button"
                  onClick={() => setHideBalances((v) => !v)}
                  className="text-slate-400 hover:text-amber-300 transition-colors cursor-pointer"
                  aria-label={hideBalances ? 'Show savings balances' : 'Hide savings balances'}
                >
                  {hideBalances ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                </button>
              </div>
              <div className="mt-1 text-4xl font-extrabold tracking-tight text-white tabular-nums leading-none">
                {fmt(totals.totalSaved)}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 pt-3 border-t border-white/10">
            <div className="flex items-center gap-2 min-w-0">
              <div className="w-7 h-7 rounded-lg bg-emerald-500/15 border border-emerald-400/30 flex items-center justify-center text-emerald-300 shrink-0">
                <Wallet className="w-3.5 h-3.5" />
              </div>
              <div className="min-w-0">
                <div className="text-[11px] font-medium text-slate-400 leading-none">Flexible</div>
                <div className="text-sm font-extrabold text-emerald-300 tabular-nums mt-0.5">
                  {fmt(totals.flexibleBalance)}
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2 min-w-0">
              <div className="w-7 h-7 rounded-lg bg-amber-500/15 border border-amber-400/30 flex items-center justify-center text-amber-300 shrink-0">
                <SavingsWalletIcon className="w-3.5 h-3.5" />
              </div>
              <div className="min-w-0">
                <div className="text-[11px] font-medium text-slate-400 leading-none">Goal</div>
                <div className="text-sm font-extrabold text-amber-300 tabular-nums mt-0.5">
                  {fmt(totals.goalSavingsBalance)}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* 2. TWO BIG CARDS SIDE BY SIDE + ONE PRIMARY BUTTON */}
      <div className="space-y-3">
        <div className="grid grid-cols-2 gap-3">
          {/* Flexible Deposit Card */}
          <button
            type="button"
            onClick={onOpenFlexibleDeposit}
            className="text-center rounded-[22px] px-3 py-4 bg-gradient-to-br from-emerald-500/18 via-[#0A1B27] to-[#06111D] border border-emerald-400/35 hover:border-emerald-300/65 active:scale-[0.98] transition-all flex flex-col items-center justify-center gap-2 cursor-pointer"
          >
            <div className="w-13 h-13 rounded-2xl bg-emerald-500/20 border border-emerald-400/40 flex items-center justify-center text-emerald-300 shadow-[0_8px_24px_rgba(16,185,129,0.22)]">
              <Wallet className="w-7 h-7" />
            </div>
            <div>
              <div className="text-sm sm:text-base font-extrabold text-white leading-tight">
                Flexible Deposit
              </div>
              <div className="text-[11px] text-emerald-200/80 mt-0.5">withdraw anytime</div>
            </div>
          </button>

          {/* Amanah Goal Card — retains large sprout-and-coins artwork */}
          <button
            type="button"
            onClick={() => openCreateWizard(null)}
            className="text-center rounded-[22px] px-3 py-4 bg-gradient-to-br from-amber-500/18 via-[#191620] to-[#0A1123] border border-amber-400/35 hover:border-amber-300/65 active:scale-[0.98] transition-all flex flex-col items-center justify-center gap-2 cursor-pointer"
          >
            <div className="w-13 h-13 rounded-2xl bg-amber-500/20 border border-amber-400/40 flex items-center justify-center text-amber-300 shadow-[0_8px_24px_rgba(245,158,11,0.22)]">
              <SavingsSproutIcon className="w-8 h-8" strokeWidth={1.85} />
            </div>
            <div>
              <div className="text-sm sm:text-base font-extrabold text-white leading-tight">
                Amanah Goal
              </div>
              <div className="text-[11px] text-amber-200/80 mt-0.5">save weekly</div>
            </div>
          </button>
        </div>

        {/* Single Big Primary Action */}
        <button
          type="button"
          disabled={maxPlansReached}
          onClick={() => openCreateWizard(null)}
          className="w-full py-3.5 px-5 rounded-2xl bg-gradient-to-r from-emerald-500 to-emerald-400 hover:from-emerald-400 hover:to-emerald-300 disabled:opacity-45 disabled:cursor-not-allowed text-slate-950 font-extrabold text-base flex items-center justify-center gap-2 shadow-[0_12px_30px_rgba(16,185,129,0.28)] active:scale-[0.99] transition-all cursor-pointer"
        >
          <Plus className="w-5 h-5 stroke-[2.8]" />
          <span>{maxPlansReached ? `Max ${MAX_ACTIVE_SAVINGS_PLANS} Active Plans` : 'Start Saving'}</span>
        </button>
      </div>

      {/* Active Plans (shown only when member already has plans to manage/pay) */}
      {activePlans.length > 0 && (
        <div className="space-y-2.5">
          <h2 className="text-xs font-extrabold uppercase tracking-[0.14em] text-slate-400">
            Active Plans
          </h2>
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
            {activePlans.map((plan) => {
              const evalState = evaluateSavingsPlanState(plan, installments);
              const nextDateStr = evalState.nextDueDateIso
                ? WEEKDAY_NAMES[new Date(evalState.nextDueDateIso).getDay()]
                : WEEKDAY_NAMES[plan.installmentWeekday || 0];

              const badgeText =
                evalState.pendingAmount > 0 && evalState.savedAmount === 0
                  ? 'Pending'
                  : plan.status === 'paused'
                  ? 'Paused'
                  : evalState.isTargetReached
                  ? 'Completed'
                  : evalState.nextInstallmentStatus === 'due_today'
                  ? 'Due Today'
                  : evalState.nextInstallmentStatus === 'grace'
                  ? 'Grace Period'
                  : 'On Track';

              const badgeStyle =
                badgeText === 'On Track' || badgeText === 'Completed'
                  ? 'bg-emerald-500/20 border-emerald-400/40 text-emerald-300'
                  : badgeText === 'Grace Period'
                  ? 'bg-orange-500/20 border-orange-400/40 text-orange-300'
                  : 'bg-amber-500/20 border-amber-400/40 text-amber-300';

              return (
                <div
                  key={plan.id}
                  className="rounded-[22px] p-4 bg-gradient-to-b from-[#0E1938] to-[#080F23] border border-white/12 space-y-3"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-10 h-10 rounded-xl bg-amber-400/15 border border-amber-300/35 flex items-center justify-center text-amber-300 shrink-0">
                        {renderGoalIcon(plan.iconKey, 'w-5 h-5')}
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <h3 className="text-sm font-bold text-white leading-snug">{plan.title}</h3>
                          <span className={`px-1.5 py-0.5 rounded-md border text-[10px] font-extrabold ${badgeStyle}`}>
                            {badgeText}
                          </span>
                        </div>
                        <p className="text-xs text-slate-300 mt-0.5 tabular-nums">
                          <strong className="text-white">{fmt(evalState.savedAmount)}</strong> of {fmt(plan.targetAmount)}
                          {evalState.pendingAmount > 0 && (
                            <span className="text-amber-300 ml-1">(+{fmt(evalState.pendingAmount)} pending)</span>
                          )}
                        </p>
                      </div>
                    </div>
                    <span className="text-lg font-extrabold text-amber-300 tabular-nums shrink-0">
                      {evalState.progressPercent}%
                    </span>
                  </div>

                  <div className="w-full h-2 rounded-full bg-white/10 overflow-hidden">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-amber-400 to-emerald-400 transition-all duration-500"
                      style={{ width: `${Math.max(4, evalState.progressPercent)}%` }}
                    />
                  </div>

                  <div className="flex items-center justify-between text-xs text-slate-300">
                    <div className="flex items-center gap-1.5">
                      <Clock className="w-3.5 h-3.5 text-slate-400" />
                      {evalState.isTargetReached ? (
                        <span className="text-emerald-300 font-semibold">100% funded</span>
                      ) : (
                        <span>
                          Next: <strong className="text-white">{nextDateStr}</strong> · ৳{plan.weeklyAmount.toLocaleString()}
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-1 font-bold text-amber-300">
                      <Flame className="w-3.5 h-3.5 text-amber-400" />
                      {evalState.currentStreak}w streak
                    </div>
                  </div>

                  {(() => {
                    const rewardLabel = formatRewardClaimLabel({
                      rewardTier: plan.rewardTier,
                      rewardTierDays: plan.rewardTierDays,
                      discountPercent: plan.rewardDiscountPercent,
                      limitIncreaseAmount: plan.rewardLimitAmount,
                      choiceType: plan.rewardChoiceType,
                      profileBadge: plan.rewardProfileBadge
                    });

                    if (plan.rewardStatus === 'pending_verification') {
                      return (
                        <div className="rounded-xl px-3 py-2 bg-amber-400/10 border border-amber-400/25 flex items-center justify-between gap-2 text-[11px]">
                          <span className="font-bold text-amber-200">পুরস্কার যাচাই চলছে</span>
                          <span className="text-amber-300/90 font-semibold text-right">{rewardLabel}</span>
                        </div>
                      );
                    }
                    if (plan.rewardStatus === 'approved' || plan.rewardStatus === 'active' || plan.rewardStatus === 'claimed') {
                      return (
                        <div className="rounded-xl px-3 py-2 bg-emerald-500/10 border border-emerald-400/25 flex items-center justify-between gap-2 text-[11px]">
                          <span className="font-bold text-emerald-300">পুরস্কার অনুমোদিত হয়েছে</span>
                          <span className="text-emerald-200 font-semibold text-right">{rewardLabel}</span>
                        </div>
                      );
                    }
                    if (plan.rewardStatus === 'denied') {
                      return (
                        <div className="rounded-xl px-3 py-2 bg-rose-500/10 border border-rose-400/25 text-[11px] space-y-0.5">
                          <div className="font-bold text-rose-300">পুরস্কার অনুমোদিত হয়নি · {rewardLabel}</div>
                          {plan.rewardSuspendedReason && (
                            <div className="text-rose-200/80">{plan.rewardSuspendedReason}</div>
                          )}
                        </div>
                      );
                    }
                    return null;
                  })()}

                  <div className="grid grid-cols-2 gap-2.5">
                    {evalState.isTargetReached ? (
                      <button
                        type="button"
                        onClick={() => setCertPlanId(plan.id)}
                        className="py-2.5 px-3 rounded-xl bg-gradient-to-r from-amber-400 to-amber-500 text-slate-950 font-extrabold text-xs uppercase tracking-wide cursor-pointer"
                      >
                        Certificate
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() =>
                          setPaySheetState({
                            planId: plan.id,
                            mode: 'installment',
                            weekIndex: evalState.nextDueWeekIndex || 1
                          })
                        }
                        className="py-2.5 px-3 rounded-xl bg-gradient-to-r from-emerald-500 to-emerald-400 text-slate-950 font-extrabold text-xs uppercase tracking-wide cursor-pointer"
                      >
                        PAY ৳{plan.weeklyAmount.toLocaleString()}
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => setDetailPlanId(plan.id)}
                      className="py-2.5 px-3 rounded-xl bg-white/[0.05] hover:bg-white/[0.1] border border-white/15 text-white font-bold text-xs uppercase tracking-wide cursor-pointer"
                    >
                      MANAGE
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* 3. POPULAR GOALS — simple full-name rows */}
      <div className="space-y-2.5">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-bold text-white">Popular goals</h2>
          {suggestedGoals.length > 4 && (
            <button
              type="button"
              onClick={() => setShowAllPopular((v) => !v)}
              className="text-xs font-semibold text-amber-300 hover:text-amber-200 inline-flex items-center gap-0.5 cursor-pointer"
            >
              {showAllPopular ? 'Show less' : 'See all'}
              <ChevronRight className={`w-3.5 h-3.5 transition-transform ${showAllPopular ? 'rotate-90' : ''}`} />
            </button>
          )}
        </div>

        <div className="space-y-2">
          {visibleGoals.map((item) => {
            const accent = GOAL_ROW_ACCENTS[item.iconKey] || GOAL_ROW_ACCENTS.target;
            return (
              <button
                key={item.id}
                type="button"
                disabled={maxPlansReached}
                onClick={() => openCreateWizard(item)}
                className="w-full text-left rounded-2xl px-3.5 py-3 bg-[#0B152F]/90 hover:bg-[#101D3D] disabled:opacity-50 border border-white/[0.08] hover:border-amber-400/35 transition-all flex items-center justify-between gap-3 cursor-pointer"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className={`w-10 h-10 rounded-xl border flex items-center justify-center shrink-0 ${accent}`}>
                    {renderGoalIcon(item.iconKey, 'w-5 h-5')}
                  </div>
                  <div className="min-w-0">
                    <div className="text-sm font-bold text-white leading-snug break-words">
                      {item.title}
                    </div>
                    <div className="text-xs text-slate-400 mt-0.5 tabular-nums">
                      ৳{item.weeklyAmount.toLocaleString()}/week · {item.durationWeeks} weeks
                    </div>
                  </div>
                </div>
                <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
              </button>
            );
          })}
        </div>
      </div>

      {/* Completed & Archived Goals */}
      {archivedPlans.length > 0 && (
        <div className="space-y-2">
          <h2 className="text-xs font-extrabold uppercase tracking-[0.14em] text-slate-400">
            Completed & Archived
          </h2>
          <div className="space-y-2">
            {archivedPlans.map((plan) => (
              <button
                key={plan.id}
                type="button"
                onClick={() =>
                  plan.status === 'completed' ? setCertPlanId(plan.id) : setDetailPlanId(plan.id)
                }
                className="w-full text-left rounded-2xl p-3.5 bg-[#080F22] border border-white/10 hover:border-white/20 flex items-center justify-between gap-3 cursor-pointer"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-9 h-9 rounded-xl bg-white/[0.05] border border-white/10 flex items-center justify-center text-slate-300 shrink-0">
                    {renderGoalIcon(plan.iconKey, 'w-4 h-4')}
                  </div>
                  <div className="min-w-0">
                    <div className="text-sm font-bold text-white leading-snug break-words">{plan.title}</div>
                    <div className="text-[11px] text-slate-400">
                      {plan.status === 'completed'
                        ? `Completed · ৳${Math.round(plan.savedAmount).toLocaleString()} moved to Flexible`
                        : `Cancelled · Refunded ৳${Math.round(plan.releasedAmount || 0).toLocaleString()} to Flexible`}
                    </div>
                  </div>
                </div>
                <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
              </button>
            ))}
          </div>
        </div>
      )}

      {/* MODALS & SHEETS */}
      <CreateSavingsPlanModal
        isOpen={createOpen}
        onClose={() => setCreateOpen(false)}
        db={db}
        user={user}
        existingPlans={plans}
        hasOverdueLoan={hasOverdueLoan}
        initialTemplate={selectedTemplate}
        addToast={addToast}
        onPlanCreated={(planId) => setDetailPlanId(planId)}
        dispatchSavingsEvent={dispatchSavingsEvent}
      />

      {detailPlan && (
        <SavingsPlanDetailModal
          isOpen={true}
          onClose={() => setDetailPlanId(null)}
          db={db}
          plan={detailPlan}
          installments={installments}
          emergencyRequests={emergencyRequests}
          user={user}
          hasOverdueLoan={hasOverdueLoan}
          addToast={addToast}
          onOpenPaySheet={(mode, weekIndex) =>
            setPaySheetState({ planId: detailPlan.id, mode, weekIndex })
          }
          onOpenRewardChoice={() => setRewardPlanId(detailPlan.id)}
          onOpenEmergency={() => setEmergencyPlanId(detailPlan.id)}
          onOpenCertificate={() => setCertPlanId(detailPlan.id)}
          dispatchSavingsEvent={dispatchSavingsEvent}
        />
      )}

      {payPlan && paySheetState && (
        <PayInstallmentSheet
          isOpen={true}
          onClose={() => setPaySheetState(null)}
          db={db}
          plan={payPlan}
          user={user}
          weekIndex={paySheetState.weekIndex}
          mode={paySheetState.mode}
          hasOverdueLoan={hasOverdueLoan}
          addToast={addToast}
          onSuccess={(info) => {
            if (info.completedNow) {
              setCertPlanId(payPlan.id);
            }
          }}
          dispatchSavingsEvent={dispatchSavingsEvent}
        />
      )}

      {rewardPlan && (
        <RewardChoiceModal
          isOpen={true}
          onClose={() => setRewardPlanId(null)}
          db={db}
          plan={rewardPlan}
          user={user}
          hasOverdueLoan={hasOverdueLoan}
          addToast={addToast}
          dispatchSavingsEvent={dispatchSavingsEvent}
        />
      )}

      {emergencyPlan && (
        <EmergencyUnlockModal
          isOpen={true}
          onClose={() => setEmergencyPlanId(null)}
          db={db}
          plan={emergencyPlan}
          user={user}
          hasOverdueLoan={hasOverdueLoan}
          existingRequest={activeEmergencyForPlan(emergencyPlan.id)}
          onOpenLoansTab={onOpenLoansTab}
          addToast={addToast}
          dispatchSavingsEvent={dispatchSavingsEvent}
        />
      )}

      {certPlan && (
        <PlanCompletionCertificateModal
          isOpen={true}
          onClose={() => setCertPlanId(null)}
          db={db}
          plan={certPlan}
          user={user}
          addToast={addToast}
          onStartNewPlan={() => openCreateWizard(null)}
        />
      )}
    </div>
  );
};
