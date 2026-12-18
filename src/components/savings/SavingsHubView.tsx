import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  Award,
  Bell,
  ChevronRight,
  Clock,
  Eye,
  EyeOff,
  Flame,
  Plus,
  ShieldCheck,
  Sparkles,
  Target,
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
  getSuggestedGoals,
  MAX_ACTIVE_SAVINGS_PLANS,
  WEEKDAY_NAMES
} from '../../utils/savingsEngine';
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

export const SavingsHubView: React.FC<SavingsHubViewProps> = ({
  db,
  user,
  plans,
  installments,
  emergencyRequests,
  hasOverdueLoan,
  onOpenFlexibleDeposit,
  onOpenNotifications,
  onOpenLoansTab,
  unreadNotificationsCount = 0,
  addToast,
  dispatchSavingsEvent,
  requestedPlanId,
  requestedModalView,
  onClearDeepLink
}) => {
  const [hideBalances, setHideBalances] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [selectedTemplate, setSelectedTemplate] = useState<SuggestedGoalTemplate | null>(null);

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

  return (
    <div className="space-y-4 pb-6">
      {/* Screen Header */}
      <div className="flex items-start justify-between gap-4">
        <div>
          <div className="inline-flex items-center gap-1.5 text-[10px] font-extrabold uppercase tracking-[0.18em] text-emerald-300 mb-1">
            <ShieldCheck className="w-3.5 h-3.5" /> 0% Interest · Shariah-Compliant
          </div>
          <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-white">Savings</h1>
          <p className="text-xs sm:text-sm text-slate-400 mt-0.5">
            Manage your deposits and goals
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {user.savingsProfileBadge && (
            <span className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-400/15 border border-amber-300/35 text-xs font-bold text-amber-200">
              <Award className="w-3.5 h-3.5 text-amber-300" />
              {user.savingsProfileBadge}
            </span>
          )}
          {onOpenNotifications && (
            <button
              type="button"
              onClick={onOpenNotifications}
              aria-label="Open notifications"
              className="relative w-10 h-10 rounded-full bg-white/[0.06] hover:bg-white/[0.12] border border-white/15 flex items-center justify-center text-slate-200 cursor-pointer"
            >
              <Bell className="w-4 h-4" />
              {unreadNotificationsCount > 0 && (
                <span className="absolute top-1.5 right-1.5 w-2.5 h-2.5 rounded-full bg-emerald-400 ring-2 ring-[#050A17]" />
              )}
            </button>
          )}
        </div>
      </div>

      {/* TOTAL SAVED Hero Card */}
      <div className="relative rounded-[26px] px-4 py-3.5 sm:px-5 sm:py-4 bg-gradient-to-br from-[#102042] via-[#0A142D] to-[#06151B] border border-emerald-400/30 shadow-[0_24px_64px_rgba(0,0,0,0.55)] overflow-hidden">
        <div className="pointer-events-none absolute -top-20 -right-16 w-64 h-64 rounded-full bg-emerald-400/15 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-24 left-12 w-56 h-56 rounded-full bg-amber-400/12 blur-3xl" />

        <div className="relative space-y-3">
          <div className="flex items-start justify-between gap-3">
            <div>
              <div className="flex items-center gap-2 text-[11px] font-extrabold uppercase tracking-[0.18em] text-slate-400">
                <span>TOTAL SAVED</span>
                <button
                  type="button"
                  onClick={() => setHideBalances((v) => !v)}
                  className="text-slate-400 hover:text-amber-300 transition-colors cursor-pointer"
                  aria-label={hideBalances ? 'Show savings balances' : 'Hide savings balances'}
                >
                  {hideBalances ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                </button>
              </div>
              <div className="mt-0.5 text-4xl sm:text-[42px] font-extrabold tracking-tight text-white tabular-nums leading-tight">
                {fmt(totals.totalSaved)}
              </div>
            </div>
            <div className="px-3 py-1 rounded-xl bg-white/[0.06] border border-white/10 text-[11px] font-semibold text-emerald-300 shrink-0">
              0% Interest
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 pt-3 border-t border-white/10">
            {/* Flexible Deposit summary */}
            <div className="flex items-start gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-emerald-500/15 border border-emerald-400/35 flex items-center justify-center text-emerald-300 shrink-0">
                <Wallet className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <div className="text-xs font-semibold text-slate-200 truncate">Flexible Deposit</div>
                <div className="text-lg font-extrabold text-emerald-300 tabular-nums">
                  {fmt(totals.flexibleBalance)}
                </div>
                <div className="text-[11px] text-slate-400">• Withdraw anytime</div>
              </div>
            </div>

            {/* Goal Savings summary */}
            <div className="flex items-start gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-amber-500/15 border border-amber-400/35 flex items-center justify-center text-amber-300 shrink-0">
                <Target className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <div className="text-xs font-semibold text-slate-200 truncate">Goal Savings</div>
                <div className="text-lg font-extrabold text-amber-300 tabular-nums">
                  {fmt(totals.goalSavingsBalance)}
                </div>
                <div className="text-[11px] text-slate-400">
                  • {activePlans.length} active {activePlans.length === 1 ? 'plan' : 'plans'}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* MY SAVINGS PLANS */}
      <div className="space-y-2.5">
        <div className="flex items-center justify-between">
          <h2 className="text-xs font-extrabold uppercase tracking-[0.16em] text-slate-400">
            MY SAVINGS PLANS
          </h2>
          {activePlans.length < MAX_ACTIVE_SAVINGS_PLANS && (
            <button
              type="button"
              onClick={() => {
                setSelectedTemplate(null);
                setCreateOpen(true);
              }}
              className="inline-flex items-center gap-1 text-xs font-bold text-amber-300 hover:text-amber-200 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" /> New Plan
            </button>
          )}
        </div>

        {activePlans.length === 0 ? (
          /* Empty State Hero */
          <div className="rounded-[24px] px-5 py-4 bg-gradient-to-br from-[#0E1938] to-[#081024] border border-amber-400/25 text-center space-y-2.5">
            <div className="w-12 h-12 mx-auto rounded-2xl bg-amber-400/15 border border-amber-300/35 flex items-center justify-center text-amber-300">
              <Sparkles className="w-6 h-6" />
            </div>
            <div>
              <h3 className="text-lg font-bold text-white">Start Your First Amanah Goal</h3>
              <p className="text-xs text-slate-400 max-w-sm mx-auto mt-1 leading-relaxed">
                Save weekly from any amount (৳1+) with 0% interest. Unlock Silver or Gold membership rewards right after your first verified deposit.
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setSelectedTemplate(null);
                setCreateOpen(true);
              }}
              className="inline-flex items-center gap-2 px-6 py-2.5 rounded-2xl bg-gradient-to-r from-amber-400 to-emerald-400 text-slate-950 font-extrabold text-sm cursor-pointer shadow-[0_10px_28px_rgba(251,191,36,0.25)]"
            >
              <Plus className="w-4 h-4" /> Create Your Plan
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {activePlans.map((plan) => {
              const evalState = evaluateSavingsPlanState(plan, installments);
              const nextDateStr = evalState.nextDueDateIso
                ? WEEKDAY_NAMES[new Date(evalState.nextDueDateIso).getDay()]
                : WEEKDAY_NAMES[plan.installmentWeekday || 0];

              const badgeText =
                evalState.pendingAmount > 0 && evalState.savedAmount === 0
                  ? 'Pending Verification'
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
                  className="rounded-[24px] p-5 bg-gradient-to-b from-[#0E1938] to-[#080F23] border border-white/12 shadow-[0_16px_42px_rgba(0,0,0,0.45)] space-y-4"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-11 h-11 rounded-2xl bg-amber-400/15 border border-amber-300/35 flex items-center justify-center text-amber-300 shrink-0 shadow-[0_0_20px_rgba(245,158,11,0.16)]">
                        {renderGoalIcon(plan.iconKey, 'w-5 h-5')}
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <h3 className="text-base font-bold text-white truncate">{plan.title}</h3>
                          <span
                            className={`px-2 py-0.5 rounded-md border text-[10px] font-extrabold ${badgeStyle}`}
                          >
                            • {badgeText}
                          </span>
                        </div>
                        <p className="text-xs text-slate-300 mt-0.5 tabular-nums">
                          <strong className="text-white">{fmt(evalState.savedAmount)}</strong> of{' '}
                          {fmt(plan.targetAmount)}
                          {evalState.pendingAmount > 0 && (
                            <span className="text-amber-300 ml-1.5">
                              (+{fmt(evalState.pendingAmount)} pending)
                            </span>
                          )}
                        </p>
                      </div>
                    </div>
                    <div className="text-xl font-extrabold text-amber-300 tabular-nums shrink-0">
                      {evalState.progressPercent}%
                    </div>
                  </div>

                  {/* Gradient Progress Bar */}
                  <div className="w-full h-2.5 rounded-full bg-white/10 overflow-hidden">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-amber-400 via-amber-300 to-emerald-400 transition-all duration-500"
                      style={{ width: `${Math.max(4, evalState.progressPercent)}%` }}
                    />
                  </div>

                  {/* Next Date & Streak */}
                  <div className="flex items-center justify-between text-xs text-slate-300">
                    <div className="flex items-center gap-1.5">
                      <Clock className="w-3.5 h-3.5 text-slate-400" />
                      {evalState.isTargetReached ? (
                        <span className="text-emerald-300 font-semibold">Goal 100% funded!</span>
                      ) : (
                        <span>
                          Next: <strong className="text-white">{nextDateStr}</strong> · ৳
                          {plan.weeklyAmount.toLocaleString()}
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-1 font-bold text-amber-300">
                      <Flame className="w-3.5 h-3.5 text-amber-400" />
                      {evalState.currentStreak} week streak
                    </div>
                  </div>

                  {/* PAY & MANAGE buttons */}
                  <div className="grid grid-cols-2 gap-3 pt-1">
                    {evalState.isTargetReached ? (
                      <button
                        type="button"
                        onClick={() => setCertPlanId(plan.id)}
                        className="py-2.5 px-3 rounded-xl bg-gradient-to-r from-amber-400 to-amber-500 hover:from-amber-300 hover:to-amber-400 text-slate-950 font-extrabold text-xs uppercase tracking-wide cursor-pointer"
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
                        className="py-2.5 px-3 rounded-xl bg-gradient-to-r from-emerald-500 to-emerald-400 hover:from-emerald-400 hover:to-emerald-300 text-slate-950 font-extrabold text-xs uppercase tracking-wide shadow-[0_8px_20px_rgba(16,185,129,0.28)] cursor-pointer"
                      >
                        PAY ৳{plan.weeklyAmount.toLocaleString()}
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => setDetailPlanId(plan.id)}
                      className="py-2.5 px-3 rounded-xl bg-white/[0.04] hover:bg-white/[0.1] border border-white/15 text-white font-bold text-xs uppercase tracking-wide cursor-pointer"
                    >
                      MANAGE
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* Dashed Start a new goal slot when under max 2 */}
        {activePlans.length > 0 && activePlans.length < MAX_ACTIVE_SAVINGS_PLANS && (
          <button
            type="button"
            onClick={() => {
              setSelectedTemplate(null);
              setCreateOpen(true);
            }}
            className="w-full p-5 rounded-[22px] border border-dashed border-white/20 hover:border-amber-400/50 bg-white/[0.02] hover:bg-white/[0.04] transition-all text-center space-y-1.5 cursor-pointer group"
          >
            <div className="w-9 h-9 mx-auto rounded-full border border-dashed border-amber-300/60 flex items-center justify-center text-amber-300 group-hover:scale-105 transition-transform">
              <Plus className="w-4 h-4" />
            </div>
            <div className="text-sm font-bold text-white">Start a new goal</div>
            <div className="text-xs text-slate-400">Eid, tuition, emergency fund and more</div>
          </button>
        )}
      </div>

      {/* SAVINGS OPTIONS */}
      <div className="space-y-2.5">
        <h2 className="text-xs font-extrabold uppercase tracking-[0.16em] text-slate-400">
          SAVINGS OPTIONS
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {/* Flexible Deposit Card */}
          <div className="rounded-[22px] px-4 py-3.5 bg-gradient-to-br from-emerald-500/15 via-[#091826] to-[#06101F] border border-emerald-400/35 flex flex-col justify-between gap-2.5">
            <div className="text-center space-y-1.5">
              <div className="w-10 h-10 mx-auto rounded-xl bg-emerald-500/20 border border-emerald-400/35 flex items-center justify-center text-emerald-300">
                <Wallet className="w-5 h-5" />
              </div>
              <h3 className="text-base font-bold text-white leading-tight">Flexible Deposit</h3>
              <p className="text-xs text-slate-400">Add or withdraw anytime</p>
            </div>
            <button
              type="button"
              onClick={onOpenFlexibleDeposit}
              className="mx-auto inline-flex items-center gap-1.5 px-5 py-1.5 rounded-full bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/45 text-emerald-200 font-extrabold text-xs uppercase tracking-wider cursor-pointer"
            >
              OPEN <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* Amanah Goal Card */}
          <div className="rounded-[22px] px-4 py-3.5 bg-gradient-to-br from-amber-500/15 via-[#18161F] to-[#081022] border border-amber-400/35 flex flex-col justify-between gap-2.5">
            <div className="text-center space-y-1.5">
              <div className="w-10 h-10 mx-auto rounded-xl bg-amber-500/20 border border-amber-400/35 flex items-center justify-center text-amber-300">
                <Target className="w-5 h-5" />
              </div>
              <h3 className="text-base font-bold text-white leading-tight">Amanah Goal</h3>
              <p className="text-xs text-slate-400">Save with a target and discipline</p>
            </div>
            <button
              type="button"
              disabled={activePlans.length >= MAX_ACTIVE_SAVINGS_PLANS}
              onClick={() => {
                setSelectedTemplate(null);
                setCreateOpen(true);
              }}
              className="mx-auto inline-flex items-center gap-1.5 px-5 py-1.5 rounded-full bg-amber-500/20 hover:bg-amber-500/30 disabled:opacity-40 border border-amber-400/45 text-amber-200 font-extrabold text-xs uppercase tracking-wider cursor-pointer"
            >
              CREATE <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* SUGGESTED FOR YOU */}
      <div className="space-y-2.5">
        <div className="flex items-center justify-between">
          <h2 className="text-xs font-extrabold uppercase tracking-[0.16em] text-slate-400">
            SUGGESTED FOR YOU
          </h2>
          <span className="text-[11px] text-amber-300 font-semibold">Seasonal Picks</span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {suggestedGoals.map((item) => (
            <div
              key={item.id}
              className="rounded-2xl p-4 bg-gradient-to-r from-[#0E1835] to-[#081024] border border-white/10 hover:border-amber-400/40 transition-all flex items-center justify-between gap-3"
            >
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-11 h-11 rounded-2xl bg-amber-400/15 border border-amber-300/30 flex items-center justify-center text-amber-300 shrink-0">
                  {renderGoalIcon(item.iconKey, 'w-5 h-5')}
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <h4 className="text-sm font-bold text-white truncate">{item.title}</h4>
                    {item.seasonalTag && (
                      <span className="px-1.5 py-0.5 rounded bg-amber-400/15 text-amber-200 text-[9px] font-bold shrink-0">
                        {item.seasonalTag}
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-slate-400 truncate mt-0.5">{item.subtitle}</p>
                </div>
              </div>
              <button
                type="button"
                disabled={activePlans.length >= MAX_ACTIVE_SAVINGS_PLANS}
                onClick={() => {
                  setSelectedTemplate(item);
                  setCreateOpen(true);
                }}
                className="px-4 py-2 rounded-xl bg-amber-400 hover:bg-amber-300 disabled:opacity-40 text-slate-950 font-extrabold text-xs uppercase shrink-0 cursor-pointer"
              >
                START
              </button>
            </div>
          ))}
        </div>
      </div>

      {/* COMPLETED GOALS & CERTIFICATES ARCHIVE */}
      {archivedPlans.length > 0 && (
        <div className="space-y-3">
          <h2 className="text-xs font-extrabold uppercase tracking-[0.16em] text-slate-400">
            COMPLETED & ARCHIVED GOALS
          </h2>
          <div className="space-y-2.5">
            {archivedPlans.map((plan) => (
              <div
                key={plan.id}
                onClick={() =>
                  plan.status === 'completed' ? setCertPlanId(plan.id) : setDetailPlanId(plan.id)
                }
                className="rounded-2xl p-4 bg-[#080F22] border border-white/10 hover:border-white/20 flex items-center justify-between gap-3 cursor-pointer"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-10 h-10 rounded-xl bg-white/[0.05] border border-white/10 flex items-center justify-center text-slate-300 shrink-0">
                    {renderGoalIcon(plan.iconKey, 'w-4 h-4')}
                  </div>
                  <div className="min-w-0">
                    <div className="text-sm font-bold text-white truncate">{plan.title}</div>
                    <div className="text-[11px] text-slate-400">
                      {plan.status === 'completed'
                        ? `Completed · ৳${Math.round(plan.savedAmount).toLocaleString()} moved to Flexible`
                        : `Cancelled · Refunded ৳${Math.round(plan.releasedAmount || 0).toLocaleString()} to Flexible`}
                    </div>
                  </div>
                </div>
                <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
              </div>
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
          onStartNewPlan={() => {
            setSelectedTemplate(null);
            setCreateOpen(true);
          }}
        />
      )}
    </div>
  );
};
