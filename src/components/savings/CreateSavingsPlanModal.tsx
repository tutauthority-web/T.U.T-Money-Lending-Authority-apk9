import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Award,
  Banknote,
  BookOpen,
  Calendar,
  Check,
  CheckCircle2,
  Copy,
  Gift,
  GraduationCap,
  Heart,
  Moon,
  Pencil,
  Shield,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Target,
  Wallet,
  X
} from 'lucide-react';
import type { Firestore } from 'firebase/firestore';
import type {
  SavingsInstallmentMethod,
  SavingsPlan,
  SuggestedGoalTemplate,
  WithdrawalMode
} from '../../types/savings';
import type { UserProfile } from '../../App';
import {
  addDaysIso,
  alignToWeekdayIso,
  getMinWeeklyAmountForPlan,
  isEligibleForFirstSavingsPlan,
  MAX_ACTIVE_SAVINGS_PLANS,
  MIN_SAVINGS_DURATION_WEEKS,
  QUICK_WEEKLY_AMOUNTS,
  resolveRewardBracket,
  SHARIAH_REWARD_DISCLAIMER,
  WEEKDAY_NAMES
} from '../../utils/savingsEngine';
import { createSavingsPlan, formatSavingsError } from '../../services/savingsService';
import { SavingsSproutIcon } from '../icons/SavingsSproutIcon';
import { BkashMarkSVG, NagadMarkSVG } from '../PaymentBrandLogos';

interface CreateSavingsPlanModalProps {
  isOpen: boolean;
  onClose: () => void;
  db: Firestore;
  user: UserProfile;
  existingPlans: SavingsPlan[];
  hasOverdueLoan: boolean;
  initialTemplate?: SuggestedGoalTemplate | null;
  addToast: (title: string, message: string, type?: 'success' | 'info' | 'warning') => void;
  onPlanCreated: (planId: string) => void;
  dispatchSavingsEvent?: (eventType: string, payload: any) => Promise<void>;
}

const PRIMARY_DURATIONS = [4, 6, 8, 12] as const;
const MORE_DURATIONS = [10, 15, 20, 24] as const;

const GOAL_ICON_OPTIONS = [
  { goalType: 'eid', iconKey: 'sparkles', label: 'Eid' },
  { goalType: 'ramadan', iconKey: 'crescent', label: 'Ramadan' },
  { goalType: 'tuition', iconKey: 'graduation', label: 'Study' },
  { goalType: 'emergency', iconKey: 'shield', label: 'Safety' },
  { goalType: 'exam_fee', iconKey: 'book', label: 'Exam' },
  { goalType: 'custom', iconKey: 'heart', label: 'Personal' }
] as const;

const BKASH_MERCHANT = '01713710607';
const NAGAD_MERCHANT = '01921801100';

export function renderGoalIcon(iconKey: string, className = 'w-5 h-5') {
  switch (iconKey) {
    case 'crescent':
      return <Moon className={className} />;
    case 'graduation':
      return <GraduationCap className={className} />;
    case 'shield':
      return <Shield className={className} />;
    case 'book':
      return <BookOpen className={className} />;
    case 'sparkles':
      return <Sparkles className={className} />;
    case 'heart':
      return <Heart className={className} />;
    default:
      return <Target className={className} />;
  }
}

export const CreateSavingsPlanModal: React.FC<CreateSavingsPlanModalProps> = ({
  isOpen,
  onClose,
  db,
  user,
  existingPlans,
  hasOverdueLoan,
  initialTemplate,
  addToast,
  onPlanCreated,
  dispatchSavingsEvent
}) => {
  const [step, setStep] = useState<1 | 2>(1);
  const [goalType, setGoalType] = useState<string>('custom');
  const [title, setTitle] = useState<string>('Amanah Goal');
  const [iconKey, setIconKey] = useState<string>('target');
  const [weeklyAmount, setWeeklyAmount] = useState<string>('50');
  const [durationWeeks, setDurationWeeks] = useState<string>('12');
  const [installmentWeekday, setInstallmentWeekday] = useState<number>(0);

  const [showCustomAmount, setShowCustomAmount] = useState(false);
  const [showMoreDurations, setShowMoreDurations] = useState(false);
  const [editingGoal, setEditingGoal] = useState(false);
  const [editingDay, setEditingDay] = useState(false);

  const [paymentSource, setPaymentSource] = useState<'balance' | 'external'>('balance');
  const [extMethod, setExtMethod] = useState<'Bkash' | 'Nagad' | 'Cash'>('Bkash');
  const [accountNumber, setAccountNumber] = useState<string>(user.phone || '');
  const [trxId, setTrxId] = useState<string>('');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Default withdrawal mode is strictly Goal Lock during creation (can change later in Manage)
  const withdrawalMode: WithdrawalMode = 'goal_lock';

  useEffect(() => {
    if (!isOpen) return;
    setStep(1);
    setErrorMsg(null);
    setTrxId('');
    setShowCustomAmount(false);
    setEditingGoal(false);
    setEditingDay(false);

    if (initialTemplate) {
      setGoalType(initialTemplate.goalType);
      setTitle(initialTemplate.title);
      setIconKey(initialTemplate.iconKey);
      setWeeklyAmount(String(initialTemplate.weeklyAmount));
      setDurationWeeks(String(initialTemplate.durationWeeks));
      setInstallmentWeekday(initialTemplate.weekday ?? 0);
      setShowMoreDurations(!(PRIMARY_DURATIONS as readonly number[]).includes(initialTemplate.durationWeeks));
    } else {
      setGoalType('custom');
      setTitle('Amanah Goal');
      setIconKey('target');
      setWeeklyAmount('50');
      setDurationWeeks('12');
      setInstallmentWeekday(0); // Sunday default
      setShowMoreDurations(false);
    }

    setPaymentSource('balance');
    setExtMethod('Bkash');
    setAccountNumber(user.phone || '');
  }, [isOpen, initialTemplate, user.phone]);

  if (!isOpen) return null;

  const activeCount = existingPlans.filter(
    (p) => p.status === 'active' || p.status === 'paused' || p.status === 'pending_first_deposit'
  ).length;
  const maxPlansReached = activeCount >= MAX_ACTIVE_SAVINGS_PLANS;

  const isFirstPlan = isEligibleForFirstSavingsPlan(user.hasUsedFirstSavingsPlanBenefit, existingPlans);
  const rawWeeksNum = Number(durationWeeks);
  const isDurationValid = Number.isFinite(rawWeeksNum) && Math.floor(rawWeeksNum) >= MIN_SAVINGS_DURATION_WEEKS && Math.floor(rawWeeksNum) <= 104;
  const parsedWeeks = Math.max(MIN_SAVINGS_DURATION_WEEKS, Math.min(104, Math.floor(rawWeeksNum) || 12));
  const parsedWeekly = Math.round(Number(weeklyAmount) || 0);
  const minWeeklyAllowed = getMinWeeklyAmountForPlan(parsedWeeks, isFirstPlan);
  const bracket = resolveRewardBracket(parsedWeeks);
  const isUnmatchedBracket = parsedWeeks !== bracket.bracketWeeks && parsedWeeks <= 24;

  const targetAmount = Math.max(0, parsedWeekly * parsedWeeks);
  const firstDueIso = alignToWeekdayIso(new Date(), installmentWeekday);
  const endDateIso = addDaysIso(firstDueIso, (parsedWeeks - 1) * 7);
  const endDateLabel = new Date(endDateIso).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric'
  });

  const flexibleBalance = Math.max(0, Number(user.totalDeposit) || 0);
  const balanceShortfall = Math.max(0, parsedWeekly - flexibleBalance);
  const insufficientBalance = paymentSource === 'balance' && parsedWeekly > flexibleBalance;

  const displayGoalName = title.trim() || 'Amanah Goal';

  const handleCopy = (val: string, key: string) => {
    navigator.clipboard.writeText(val).catch(() => {});
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 1500);
  };

  const handleSelectDuration = (w: number) => {
    setDurationWeeks(String(w));
    const nextMin = getMinWeeklyAmountForPlan(w, isFirstPlan);
    if (parsedWeekly < nextMin) {
      setWeeklyAmount(String(nextMin));
    }
    setErrorMsg(null);
  };

  const handleNextToConfirm = () => {
    setErrorMsg(null);
    if (!isDurationValid) {
      setErrorMsg(`Duration must be between ${MIN_SAVINGS_DURATION_WEEKS} and 104 weeks.`);
      return;
    }
    if (parsedWeekly < minWeeklyAllowed) {
      setErrorMsg(
        isFirstPlan
          ? 'Please select at least ৳1 per week.'
          : `For a ${parsedWeeks}-week follow-up plan, minimum weekly amount is ৳${minWeeklyAllowed}.`
      );
      return;
    }
    // Auto-select mobile banking / cash if Flexible Balance is insufficient so users are never stuck on a disabled button
    if (flexibleBalance < parsedWeekly) {
      setPaymentSource('external');
    } else {
      setPaymentSource('balance');
    }
    setStep(2);
  };

  const handleCreate = async () => {
    if (submitting) return;
    setErrorMsg(null);
    if (maxPlansReached) {
      setErrorMsg(`You already have ${MAX_ACTIVE_SAVINGS_PLANS} active plans.`);
      return;
    }
    if (paymentSource === 'balance' && insufficientBalance) {
      setErrorMsg(
        `Insufficient Flexible Balance (short by ৳${balanceShortfall.toLocaleString()}). Choose bKash / Nagad or top up Flexible Deposit first.`
      );
      return;
    }

    const isMobileBanking = paymentSource === 'external' && (extMethod === 'Bkash' || extMethod === 'Nagad');
    if (isMobileBanking && (!accountNumber.trim() || !trxId.trim())) {
      setErrorMsg(`Please enter your ${extMethod === 'Bkash' ? 'bKash' : 'Nagad'} number and Transaction ID.`);
      return;
    }

    const method: SavingsInstallmentMethod = paymentSource === 'balance' ? 'Account Balance' : extMethod;
    const submittedAccountNumber = isMobileBanking ? accountNumber.trim() : '';
    const submittedTrxId = isMobileBanking ? trxId.trim() : '';

    setSubmitting(true);
    try {
      const res = await createSavingsPlan(db, {
        user,
        existingPlans,
        hasOverdueLoan,
        goalType,
        title: displayGoalName,
        iconKey,
        weeklyAmount: parsedWeekly,
        durationWeeks: parsedWeeks,
        installmentWeekday,
        withdrawalMode,
        firstDepositMethod: method,
        accountNumber: submittedAccountNumber,
        transactionId: submittedTrxId
      });

      await dispatchSavingsEvent?.('savings_plan_created', {
        user: { uid: user.uid, name: user.name, email: user.email, memberId: user.memberId },
        loanId: res.planId,
        tx: {
          id: res.txId,
          amount: parsedWeekly,
          method,
          memoId: res.memoId,
          loanReason: displayGoalName
        }
      });

      if (!res.activatedImmediately) {
        await dispatchSavingsEvent?.('savings_deposit_submitted', {
          user: { uid: user.uid, name: user.name, email: user.email, memberId: user.memberId },
          loanId: res.planId,
          tx: {
            id: res.txId,
            amount: parsedWeekly,
            method,
            memoId: res.memoId,
            ...(submittedTrxId ? { transactionId: submittedTrxId } : {}),
            loanReason: displayGoalName
          }
        });
      }

      // Admin-only push alert for pending reward verification claim (zero member write to admin collections)
      try {
        const { getAuth } = await import('firebase/auth');
        const idToken = await getAuth().currentUser?.getIdToken().catch(() => null);
        if (idToken) {
          fetch('/api/promotions/admin-reward-alert', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${idToken}`
            },
            body: JSON.stringify({
              planId: res.planId,
              memberName: user.name || 'Member',
              weeklyAmount: parsedWeekly,
              rewardLabel: bracket?.tier ? `${bracket.tier === 'gold' ? 'Gold' : 'Silver'} ${bracket.tierDays || ''}d`.trim() : 'Reward'
            })
          }).catch(() => {});
        }
      } catch {
        // Non-blocking alert
      }

      addToast(
        res.activatedImmediately ? 'Amanah Goal Active!' : 'Plan Created — Pending Verification',
        res.activatedImmediately
          ? `Week 1 (৳${parsedWeekly.toLocaleString()}) funded! পুরস্কার যাচাই চলছে — Admin will verify and activate your reward shortly.`
          : `Plan created. Your ৳${parsedWeekly.toLocaleString()} ${method} payment and reward claim await Admin verification.`,
        res.activatedImmediately ? 'success' : 'info'
      );

      onPlanCreated(res.planId);
      onClose();
    } catch (err: any) {
      console.error('[CreateSavingsPlanModal] Failed to start savings plan:', err);
      const friendly = formatSavingsError(err);
      setErrorMsg(friendly);
      addToast('Plan Creation Failed', friendly, 'warning');
    } finally {
      setSubmitting(false);
    }
  };

  const modalContent = (
    <div
      onClick={(e) => {
        if (e.target === e.currentTarget && !submitting) onClose();
      }}
      className="fixed inset-0 z-[130] flex items-end sm:items-center justify-center p-0 sm:p-4 bg-[#020612]/65 backdrop-blur-[3px]"
      role="dialog"
      aria-modal="true"
      aria-label={step === 1 ? 'Start Saving' : 'Confirm Savings Plan'}
    >
      <div className="relative w-full max-w-lg rounded-t-[28px] sm:rounded-[28px] bg-gradient-to-b from-[#0E1938] via-[#070F22] to-[#040916] border border-amber-400/25 shadow-[0_32px_90px_rgba(0,0,0,0.88)] overflow-hidden max-h-[90dvh] flex flex-col animate-slideUp">
        {/* Top Bar — ONE close/back control on left, never duplicate X buttons */}
        <div className="px-4 pt-3.5 pb-3 border-b border-white/[0.08] flex items-center justify-between gap-3 shrink-0">
          {step === 1 ? (
            <button
              type="button"
              onClick={onClose}
              className="w-9 h-9 rounded-full bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 flex items-center justify-center text-slate-200 cursor-pointer shrink-0"
              aria-label="Close"
            >
              <X className="w-4 h-4" />
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setStep(1)}
              className="w-9 h-9 rounded-full bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 flex items-center justify-center text-slate-200 cursor-pointer shrink-0"
              aria-label="Back to step 1"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
          )}

          {step === 1 ? (
            <div className="flex items-center gap-2.5">
              <div className="flex items-center gap-1.5">
                <span className="w-7 h-1.5 rounded-full bg-emerald-400" />
                <span className="w-4 h-1.5 rounded-full bg-white/15" />
              </div>
              <span className="text-xs font-semibold text-slate-300">Step 1 of 2</span>
            </div>
          ) : (
            <>
              <h2 className="text-base font-extrabold text-white tracking-tight">Confirm</h2>
              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-emerald-500/15 border border-emerald-400/35 text-[11px] font-bold text-emerald-300 shrink-0">
                <ShieldCheck className="w-3.5 h-3.5" /> Shariah
              </span>
            </>
          )}
        </div>

        {/* Scrollable Body — fits content tightly, never hides under sticky footer */}
        <div className="px-4 py-4 sm:px-5 overflow-y-auto space-y-4 min-h-0">
          {maxPlansReached && (
            <div className="p-3 rounded-2xl bg-rose-500/15 border border-rose-400/40 text-xs text-rose-200 flex items-start gap-2.5">
              <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
              <span>
                You already have {MAX_ACTIVE_SAVINGS_PLANS} active plans (maximum allowed). Complete or manage an existing plan first.
              </span>
            </div>
          )}

          {/* STEP 1 OF 2: WEEKLY AMOUNT & DURATION */}
          {step === 1 && (
            <div className="space-y-4">
              {/* Bengali Question + Sprout Artwork */}
              <div className="flex items-center justify-between gap-3">
                <div>
                  <h2 className="text-2xl font-extrabold text-white leading-tight">
                    প্রতি সপ্তাহে কত?
                  </h2>
                  <p className="text-xs text-slate-400 mt-0.5">
                    {isFirstPlan
                      ? 'How much per week? (First plan: ৳1+)'
                      : `How much per week? (Min ৳${minWeeklyAllowed})`}
                  </p>
                </div>
                <div className="w-12 h-12 rounded-2xl bg-amber-400/12 border border-amber-300/30 flex items-center justify-center text-amber-300 shrink-0">
                  <SavingsSproutIcon className="w-8 h-8" strokeWidth={1.85} />
                </div>
              </div>

              {/* Preset Amount Chips */}
              <div className="space-y-2">
                <div className="grid grid-cols-3 gap-2">
                  {QUICK_WEEKLY_AMOUNTS.map((amt) => {
                    const disabled = amt < minWeeklyAllowed;
                    const active = parsedWeekly === amt;
                    return (
                      <button
                        key={amt}
                        type="button"
                        disabled={disabled}
                        onClick={() => {
                          setWeeklyAmount(String(amt));
                          setErrorMsg(null);
                        }}
                        className={`py-3 px-2 rounded-2xl border text-base font-extrabold tabular-nums flex items-center justify-center gap-1.5 transition-all cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed ${
                          active
                            ? 'bg-emerald-500 border-emerald-300 text-slate-950 shadow-[0_0_20px_rgba(16,185,129,0.3)]'
                            : 'bg-[#0B152F] border-white/12 text-white hover:border-emerald-400/45'
                        }`}
                      >
                        <span>৳{amt}</span>
                        {active && <CheckCircle2 className="w-4 h-4 shrink-0" />}
                      </button>
                    );
                  })}

                  <button
                    type="button"
                    onClick={() => setShowCustomAmount((v) => !v)}
                    className={`py-3 px-2 rounded-2xl border text-xs font-bold transition-all cursor-pointer ${
                      showCustomAmount || !(QUICK_WEEKLY_AMOUNTS as readonly number[]).includes(parsedWeekly)
                        ? 'bg-white/10 border-amber-400/50 text-amber-200'
                        : 'bg-[#0B152F] border-white/12 text-slate-300 hover:border-white/30'
                    }`}
                  >
                    Custom ৳
                  </button>
                </div>

                {showCustomAmount && (
                  <div className="relative pt-0.5">
                    <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-amber-300 font-bold">৳</span>
                    <input
                      type="number"
                      min={minWeeklyAllowed}
                      value={weeklyAmount}
                      onChange={(e) => setWeeklyAmount(e.target.value)}
                      placeholder={`Min ৳${minWeeklyAllowed}`}
                      className="w-full pl-8 pr-4 py-2.5 rounded-xl bg-[#071024] border border-white/15 text-sm font-bold text-white tabular-nums focus:outline-none focus:border-emerald-400"
                    />
                  </div>
                )}
              </div>

              {/* Duration Chips */}
              <div className="space-y-2">
                <div className="flex items-end justify-between gap-2">
                  <div>
                    <h3 className="text-lg font-extrabold text-white leading-tight">কত সপ্তাহ?</h3>
                    <p className="text-xs text-slate-400">How many weeks?</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowMoreDurations((v) => !v)}
                    className="text-xs font-semibold text-amber-300 hover:text-amber-200 cursor-pointer"
                  >
                    {showMoreDurations ? 'Fewer durations' : 'More durations'}
                  </button>
                </div>

                <div className="grid grid-cols-4 gap-2">
                  {PRIMARY_DURATIONS.map((w) => {
                    const active = parsedWeeks === w;
                    return (
                      <button
                        key={w}
                        type="button"
                        onClick={() => handleSelectDuration(w)}
                        className={`py-2.5 px-1.5 rounded-2xl border text-sm font-extrabold transition-all flex items-center justify-center gap-1 cursor-pointer ${
                          active
                            ? 'bg-amber-400 border-amber-200 text-slate-950 shadow-[0_0_18px_rgba(251,191,36,0.28)]'
                            : 'bg-[#0B152F] border-white/12 text-white hover:border-amber-400/45'
                        }`}
                      >
                        <span>{active ? `${w}w` : w}</span>
                        {active && <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />}
                      </button>
                    );
                  })}
                </div>

                {showMoreDurations && (
                  <div className="space-y-2 pt-1">
                    <div className="grid grid-cols-5 gap-1.5">
                      {MORE_DURATIONS.map((w) => (
                        <button
                          key={w}
                          type="button"
                          onClick={() => handleSelectDuration(w)}
                          className={`py-2 rounded-xl border text-xs font-bold cursor-pointer ${
                            parsedWeeks === w
                              ? 'bg-amber-400 border-amber-200 text-slate-950'
                              : 'bg-white/[0.04] border-white/10 text-slate-200 hover:border-white/25'
                          }`}
                        >
                          {w}w
                        </button>
                      ))}
                      <button
                        type="button"
                        onClick={() => handleSelectDuration(26)}
                        className={`py-2 rounded-xl border text-xs font-bold cursor-pointer ${
                          parsedWeeks > 24
                            ? 'bg-amber-400 border-amber-200 text-slate-950'
                            : 'bg-white/[0.04] border-white/10 text-slate-200 hover:border-white/25'
                        }`}
                      >
                        &gt;24w
                      </button>
                    </div>
                    <input
                      type="number"
                      min={4}
                      max={104}
                      value={durationWeeks}
                      onChange={(e) => setDurationWeeks(e.target.value)}
                      placeholder="Custom weeks (4–104)"
                      className="w-full px-3 py-2 rounded-xl bg-[#071024] border border-white/15 text-xs font-bold text-white tabular-nums focus:outline-none focus:border-amber-400"
                    />
                  </div>
                )}
              </div>

              {/* Live Total & Reward Summary Card */}
              <div className="rounded-[22px] p-4 bg-gradient-to-br from-amber-500/16 via-[#121D3A] to-[#0B172B] border border-amber-400/35 flex items-center gap-3.5">
                <div className="w-13 h-13 rounded-2xl bg-amber-400/20 border border-amber-300/40 flex items-center justify-center text-amber-300 shrink-0 shadow-[0_0_24px_rgba(245,158,11,0.2)]">
                  <Gift className="w-7 h-7" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="text-xs text-slate-300">You will save</div>
                  <div className="text-3xl font-extrabold text-white tabular-nums leading-tight">
                    ৳{targetAmount.toLocaleString()}
                  </div>
                  <div className="text-xs font-bold text-amber-300 mt-0.5 leading-snug">
                    {bracket.summaryText}
                  </div>
                  {isUnmatchedBracket && (
                    <div className="text-[10px] text-amber-200/80 mt-0.5">
                      {parsedWeeks} weeks uses the {bracket.bracketWeeks}-week reward tier.
                    </div>
                  )}
                  <div className="text-[10px] text-slate-400 mt-0.5">{SHARIAH_REWARD_DISCLAIMER}</div>
                </div>
              </div>
            </div>
          )}

          {/* STEP 2 OF 2: CONFIRM & PAY */}
          {step === 2 && (
            <div className="space-y-4">
              {/* Confirmation Summary Card */}
              <div className="rounded-[22px] bg-[#0B1530] border border-white/10 divide-y divide-white/[0.07] overflow-hidden">
                {/* Goal Row — Editable & Optional */}
                <div className="p-3.5 space-y-2.5">
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="w-8 h-8 rounded-lg bg-amber-400/15 border border-amber-300/35 flex items-center justify-center text-amber-300 shrink-0">
                        {renderGoalIcon(iconKey, 'w-4 h-4')}
                      </div>
                      <span className="text-xs font-medium text-slate-400">Goal</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setEditingGoal((v) => !v)}
                      className="flex items-center gap-1.5 text-sm font-bold text-white hover:text-amber-300 cursor-pointer max-w-[65%]"
                    >
                      <span className="text-right break-words">{displayGoalName}</span>
                      <Pencil className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                    </button>
                  </div>

                  {editingGoal && (
                    <div className="space-y-2 pt-1">
                      <input
                        type="text"
                        maxLength={80}
                        value={title}
                        onChange={(e) => setTitle(e.target.value)}
                        placeholder="Optional goal name (e.g. Eid Gift)"
                        className="w-full px-3 py-2 rounded-xl bg-[#060E20] border border-white/15 text-xs font-semibold text-white placeholder:text-slate-500 focus:outline-none focus:border-amber-400"
                      />
                      <div className="grid grid-cols-6 gap-1.5">
                        {GOAL_ICON_OPTIONS.map((opt) => (
                          <button
                            key={opt.goalType}
                            type="button"
                            onClick={() => {
                              setGoalType(opt.goalType);
                              setIconKey(opt.iconKey);
                            }}
                            title={opt.label}
                            className={`py-1.5 rounded-lg border flex items-center justify-center cursor-pointer ${
                              iconKey === opt.iconKey
                                ? 'bg-amber-400/20 border-amber-400 text-amber-300'
                                : 'bg-white/[0.03] border-white/10 text-slate-400'
                            }`}
                          >
                            {renderGoalIcon(opt.iconKey, 'w-3.5 h-3.5')}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                {/* Weekly Row */}
                <div className="px-3.5 py-3 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5">
                    <div className="w-8 h-8 rounded-lg bg-emerald-500/15 border border-emerald-400/35 flex items-center justify-center text-emerald-300 font-extrabold text-sm shrink-0">
                      ৳
                    </div>
                    <span className="text-xs font-medium text-slate-400">Weekly</span>
                  </div>
                  <span className="text-sm font-extrabold text-white tabular-nums">
                    ৳{parsedWeekly.toLocaleString()}
                  </span>
                </div>

                {/* Duration Row + optional weekday changer */}
                <div className="px-3.5 py-3 space-y-2">
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5">
                      <div className="w-8 h-8 rounded-lg bg-sky-500/15 border border-sky-400/35 flex items-center justify-center text-sky-300 shrink-0">
                        <Calendar className="w-4 h-4" />
                      </div>
                      <span className="text-xs font-medium text-slate-400">Duration</span>
                    </div>
                    <div className="text-right">
                      <div className="text-sm font-extrabold text-white tabular-nums">
                        {parsedWeeks} weeks
                      </div>
                      <button
                        type="button"
                        onClick={() => setEditingDay((v) => !v)}
                        className="text-[11px] font-medium text-amber-300 hover:text-amber-200 cursor-pointer"
                      >
                        Every {WEEKDAY_NAMES[installmentWeekday]} · Change
                      </button>
                    </div>
                  </div>
                  {editingDay && (
                    <select
                      value={installmentWeekday}
                      onChange={(e) => {
                        setInstallmentWeekday(Number(e.target.value));
                        setEditingDay(false);
                      }}
                      className="w-full px-3 py-2 rounded-xl bg-[#060E20] border border-white/15 text-xs font-semibold text-white focus:outline-none focus:border-amber-400"
                    >
                      {WEEKDAY_NAMES.map((day, idx) => (
                        <option key={day} value={idx} className="bg-[#060E20] text-white">
                          Every {day}
                        </option>
                      ))}
                    </select>
                  )}
                </div>

                {/* Total Row */}
                <div className="px-3.5 py-3 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5">
                    <div className="w-8 h-8 rounded-lg bg-amber-500/15 border border-amber-400/35 flex items-center justify-center text-amber-300 shrink-0">
                      <Wallet className="w-4 h-4" />
                    </div>
                    <span className="text-xs font-medium text-slate-400">Total</span>
                  </div>
                  <div className="text-right">
                    <div className="text-sm font-extrabold text-amber-300 tabular-nums">
                      ৳{targetAmount.toLocaleString()}
                    </div>
                    <div className="text-[10px] text-slate-400">Ends ~{endDateLabel}</div>
                  </div>
                </div>

                {/* Reward Row */}
                <div className="px-3.5 py-3 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5 shrink-0">
                    <div className="w-8 h-8 rounded-lg bg-amber-400/15 border border-amber-300/35 flex items-center justify-center text-amber-300 shrink-0">
                      <Award className="w-4 h-4" />
                    </div>
                    <span className="text-xs font-medium text-slate-400">Reward</span>
                  </div>
                  <span className="text-xs font-bold text-amber-200 text-right leading-snug">
                    {bracket.tier === 'gold' ? 'Gold' : 'Silver'} {bracket.tierDays}d
                    {bracket.limitIncreaseAmount > 0 ? ` + ৳${bracket.limitIncreaseAmount} limit` : ''}
                    {bracket.discountPercent > 0 ? ` · ${bracket.discountPercent}% off` : ''}
                  </span>
                </div>
              </div>

              <p className="text-[11px] text-slate-400 px-1">
                Goal Lock is active by default — you can adjust withdrawal rules later from Manage.
              </p>

              {/* Pay with: Two Big Cards */}
              <div className="space-y-2.5">
                <div className="text-sm font-bold text-white">Pay with</div>
                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => setPaymentSource('balance')}
                    className={`relative p-3.5 rounded-2xl border text-left transition-all cursor-pointer ${
                      paymentSource === 'balance'
                        ? 'bg-emerald-500/15 border-emerald-400/75 shadow-[0_0_20px_rgba(16,185,129,0.16)]'
                        : 'bg-[#0B1530] border-white/12 hover:border-white/25'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="w-10 h-10 rounded-xl bg-emerald-500/20 border border-emerald-400/35 flex items-center justify-center text-emerald-300">
                        <Wallet className="w-5 h-5" />
                      </div>
                      <div
                        className={`w-5 h-5 rounded-full border flex items-center justify-center shrink-0 ${
                          paymentSource === 'balance'
                            ? 'bg-emerald-400 border-emerald-300 text-slate-950'
                            : 'border-white/25'
                        }`}
                      >
                        {paymentSource === 'balance' && <Check className="w-3 h-3 stroke-[3]" />}
                      </div>
                    </div>
                    <div className="mt-2.5 text-sm font-extrabold text-white leading-tight">
                      Flexible Balance
                    </div>
                    <div className="text-[11px] text-slate-400 mt-0.5 tabular-nums">
                      ৳{flexibleBalance.toLocaleString()} available
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => setPaymentSource('external')}
                    className={`relative p-3.5 rounded-2xl border text-left transition-all cursor-pointer ${
                      paymentSource === 'external'
                        ? 'bg-amber-500/15 border-amber-400/75 shadow-[0_0_20px_rgba(245,158,11,0.16)]'
                        : 'bg-[#0B1530] border-white/12 hover:border-white/25'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center -space-x-1.5 h-10">
                        <div className="w-8 h-8 rounded-lg bg-white p-1 flex items-center justify-center shadow">
                          <BkashMarkSVG className="w-full h-full" />
                        </div>
                        <div className="w-8 h-8 rounded-lg bg-white p-1 flex items-center justify-center shadow">
                          <NagadMarkSVG className="w-full h-full" />
                        </div>
                      </div>
                      <div
                        className={`w-5 h-5 rounded-full border flex items-center justify-center shrink-0 ${
                          paymentSource === 'external'
                            ? 'bg-amber-400 border-amber-300 text-slate-950'
                            : 'border-white/25'
                        }`}
                      >
                        {paymentSource === 'external' && <Check className="w-3 h-3 stroke-[3]" />}
                      </div>
                    </div>
                    <div className="mt-2.5 text-sm font-extrabold text-white leading-tight">
                      bKash / Nagad
                    </div>
                    <div className="text-[11px] text-slate-400 mt-0.5">Mobile Banking</div>
                  </button>
                </div>

                {/* Insufficient Balance Warning */}
                {paymentSource === 'balance' && insufficientBalance && (
                  <div className="p-3 rounded-xl bg-rose-500/15 border border-rose-400/40 text-xs text-rose-200 flex items-start gap-2">
                    <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                    <span>
                      Insufficient Flexible Balance (short by{' '}
                      <strong>৳{balanceShortfall.toLocaleString()}</strong>). Switch to bKash / Nagad or top up Flexible Deposit first.
                    </span>
                  </div>
                )}

                {/* External Payment Details */}
                {paymentSource === 'external' && (
                  <div className="p-3.5 rounded-2xl bg-[#091228] border border-amber-400/25 space-y-2.5">
                    <div className="grid grid-cols-3 gap-2">
                      {(['Bkash', 'Nagad', 'Cash'] as const).map((m) => (
                        <button
                          key={m}
                          type="button"
                          onClick={() => {
                            setExtMethod(m);
                            setErrorMsg(null);
                          }}
                          className={`py-2 rounded-xl text-xs font-bold border flex items-center justify-center gap-1 cursor-pointer ${
                            extMethod === m
                              ? 'bg-amber-400/20 border-amber-400 text-amber-200'
                              : 'bg-white/[0.03] border-white/10 text-slate-400'
                          }`}
                        >
                          {m === 'Cash' ? (
                            <Banknote className="w-3.5 h-3.5" />
                          ) : (
                            <Smartphone className="w-3.5 h-3.5" />
                          )}
                          {m === 'Bkash' ? 'bKash' : m}
                        </button>
                      ))}
                    </div>

                    {extMethod !== 'Cash' ? (
                      <>
                        <div className="p-2.5 rounded-xl bg-white/[0.04] border border-white/10 flex items-center justify-between gap-2">
                          <div>
                            <div className="text-[10px] text-slate-400">
                              Send Money ({extMethod === 'Bkash' ? 'bKash' : 'Nagad'})
                            </div>
                            <div className="text-xs font-mono font-bold text-amber-300">
                              {extMethod === 'Bkash' ? BKASH_MERCHANT : NAGAD_MERCHANT}
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() =>
                              handleCopy(
                                extMethod === 'Bkash' ? BKASH_MERCHANT : NAGAD_MERCHANT,
                                extMethod
                              )
                            }
                            className="px-2.5 py-1.5 rounded-lg bg-white/10 text-[11px] font-semibold text-white inline-flex items-center gap-1 cursor-pointer"
                          >
                            {copiedKey === extMethod ? (
                              <>
                                <CheckCircle2 className="w-3 h-3 text-emerald-400" /> Copied
                              </>
                            ) : (
                              <>
                                <Copy className="w-3 h-3" /> Copy
                              </>
                            )}
                          </button>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          <input
                            type="text"
                            required
                            value={accountNumber}
                            onChange={(e) => setAccountNumber(e.target.value)}
                            placeholder={`${extMethod === 'Bkash' ? 'bKash' : 'Nagad'} Number`}
                            className="px-3 py-2.5 rounded-xl bg-[#050B18] border border-white/15 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-amber-400"
                          />
                          <input
                            type="text"
                            required
                            value={trxId}
                            onChange={(e) => setTrxId(e.target.value)}
                            placeholder="Transaction ID (TrxID)"
                            className="px-3 py-2.5 rounded-xl bg-[#050B18] border border-white/15 text-xs font-mono text-white placeholder:text-slate-500 focus:outline-none focus:border-amber-400"
                          />
                        </div>
                      </>
                    ) : (
                      <div className="p-2.5 rounded-xl bg-white/[0.04] border border-white/10 text-xs text-slate-300">
                        Hand cash to the T.U.T. Operations Desk — no Transaction ID needed. Tap Start &amp; Pay below.
                      </div>
                    )}
                    <p className="text-[10px] text-amber-200/80">
                      Plan activates immediately after Admin verifies your payment.
                    </p>
                  </div>
                )}
              </div>
            </div>
          )}

          {errorMsg && (
            <div className="p-3 rounded-xl bg-rose-500/15 border border-rose-400/35 text-xs text-rose-200">
              {errorMsg}
            </div>
          )}
        </div>

        {/* Sticky Footer Action */}
        <div className="px-4 pt-3 border-t border-white/[0.08] bg-[#050B18] shrink-0 space-y-2 pb-[max(0.875rem,env(safe-area-inset-bottom))]">
          {step === 1 ? (
            <button
              type="button"
              disabled={maxPlansReached}
              onClick={handleNextToConfirm}
              className="w-full py-3.5 px-4 rounded-2xl bg-gradient-to-r from-emerald-500 to-emerald-400 hover:from-emerald-400 hover:to-emerald-300 disabled:opacity-45 disabled:cursor-not-allowed text-slate-950 font-extrabold text-sm flex items-center justify-center gap-2 cursor-pointer shadow-[0_10px_28px_rgba(16,185,129,0.28)]"
            >
              <span>Continue</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          ) : (
            <button
              type="button"
              disabled={submitting || maxPlansReached || insufficientBalance}
              onClick={handleCreate}
              className="w-full py-3.5 px-4 rounded-2xl bg-gradient-to-r from-emerald-500 to-emerald-400 hover:from-emerald-400 hover:to-emerald-300 disabled:from-slate-700 disabled:to-slate-700 disabled:text-slate-400 disabled:shadow-none disabled:cursor-not-allowed text-slate-950 font-extrabold text-sm flex items-center justify-center gap-2 cursor-pointer shadow-[0_10px_28px_rgba(16,185,129,0.28)]"
            >
              {submitting ? (
                <span>Starting Plan...</span>
              ) : (
                <>
                  <span>Start &amp; Pay ৳{parsedWeekly.toLocaleString()}</span>
                  <ArrowRight className="w-4 h-4" />
                </>
              )}
            </button>
          )}

          <div className="flex items-center justify-center gap-1.5 text-[11px] text-slate-400">
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
            <span>0% interest, no hidden fees</span>
          </div>
        </div>
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(modalContent, document.body) : modalContent;
};
