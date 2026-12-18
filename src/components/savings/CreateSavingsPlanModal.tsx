import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Banknote,
  BookOpen,
  Calendar,
  Check,
  CheckCircle2,
  Copy,
  GraduationCap,
  Heart,
  Lock,
  Moon,
  Shield,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Target,
  Unlock,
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
  getWithdrawalModeMeta,
  MAX_ACTIVE_SAVINGS_PLANS,
  MIN_SAVINGS_DURATION_WEEKS,
  QUICK_DURATION_WEEKS,
  QUICK_WEEKLY_AMOUNTS,
  resolveRewardBracket,
  SHARIAH_REWARD_DISCLAIMER,
  WEEKDAY_NAMES
} from '../../utils/savingsEngine';
import { createSavingsPlan } from '../../services/savingsService';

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

const GOAL_PRESETS = [
  { goalType: 'eid', title: 'Eid Goal', subtitle: 'Save for upcoming Eid', iconKey: 'crescent' },
  { goalType: 'ramadan', title: 'Ramadan Goal', subtitle: 'Blessed monthly prep', iconKey: 'crescent' },
  { goalType: 'tuition', title: 'Tuition & Study', subtitle: 'Fees, books & semester', iconKey: 'graduation' },
  { goalType: 'emergency', title: 'Emergency Buffer', subtitle: 'Private family safety net', iconKey: 'shield' },
  { goalType: 'umrah', title: 'Umrah / Travel', subtitle: 'Purposeful sacred savings', iconKey: 'sparkles' },
  { goalType: 'business', title: 'Small Business', subtitle: 'Halal micro-capital', iconKey: 'target' },
  { goalType: 'custom', title: 'Custom Goal', subtitle: 'Name your own purpose', iconKey: 'heart' }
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
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [goalType, setGoalType] = useState<string>('eid');
  const [title, setTitle] = useState<string>('Eid Goal');
  const [iconKey, setIconKey] = useState<string>('crescent');
  const [weeklyAmount, setWeeklyAmount] = useState<string>('100');
  const [durationWeeks, setDurationWeeks] = useState<string>('12');
  const [installmentWeekday, setInstallmentWeekday] = useState<number>(0);
  const [withdrawalMode, setWithdrawalMode] = useState<WithdrawalMode>('goal_lock');

  const [paymentSource, setPaymentSource] = useState<'balance' | 'external'>('balance');
  const [extMethod, setExtMethod] = useState<'Bkash' | 'Nagad' | 'Cash'>('Bkash');
  const [accountNumber, setAccountNumber] = useState<string>(user.phone || '');
  const [trxId, setTrxId] = useState<string>('');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setStep(1);
    setErrorMsg(null);
    setTrxId('');
    if (initialTemplate) {
      setGoalType(initialTemplate.goalType);
      setTitle(initialTemplate.title);
      setIconKey(initialTemplate.iconKey);
      setWeeklyAmount(String(initialTemplate.weeklyAmount));
      setDurationWeeks(String(initialTemplate.durationWeeks));
      setInstallmentWeekday(initialTemplate.weekday ?? 0);
    } else {
      setGoalType('eid');
      setTitle('Eid Goal');
      setIconKey('crescent');
      setWeeklyAmount('100');
      setDurationWeeks('12');
      setInstallmentWeekday(0);
    }
    setWithdrawalMode('goal_lock');
    setPaymentSource('balance');
    setAccountNumber(user.phone || '');
  }, [isOpen, initialTemplate, user.phone]);

  if (!isOpen) return null;

  const activeCount = existingPlans.filter(
    (p) => p.status === 'active' || p.status === 'paused' || p.status === 'pending_first_deposit'
  ).length;
  const maxPlansReached = activeCount >= MAX_ACTIVE_SAVINGS_PLANS;

  const isFirstPlan = !user.hasUsedFirstSavingsPlanBenefit && existingPlans.length === 0;
  const parsedWeeks = Math.max(MIN_SAVINGS_DURATION_WEEKS, Math.floor(Number(durationWeeks) || 12));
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

  const handleCopy = (val: string, key: string) => {
    navigator.clipboard.writeText(val).catch(() => {});
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 1500);
  };

  const handleNextFromStep1 = () => {
    setErrorMsg(null);
    if (!title.trim()) {
      setErrorMsg('Please enter a name for your goal.');
      return;
    }
    setStep(2);
  };

  const handleNextFromStep2 = () => {
    setErrorMsg(null);
    if (parsedWeeks < MIN_SAVINGS_DURATION_WEEKS || parsedWeeks > 104) {
      setErrorMsg(`Duration must be between ${MIN_SAVINGS_DURATION_WEEKS} and 104 weeks.`);
      return;
    }
    if (parsedWeekly < minWeeklyAllowed) {
      setErrorMsg(
        isFirstPlan
          ? 'Please enter at least ৳1 per week.'
          : `For a ${parsedWeeks}-week follow-up plan, minimum weekly amount is ৳${minWeeklyAllowed}.`
      );
      return;
    }
    setStep(3);
  };

  const handleCreate = async () => {
    setErrorMsg(null);
    if (maxPlansReached) {
      setErrorMsg(`You already have ${MAX_ACTIVE_SAVINGS_PLANS} active plans.`);
      return;
    }
    if (paymentSource === 'balance' && insufficientBalance) {
      setErrorMsg(
        `Insufficient Flexible Balance (short by ৳${balanceShortfall.toLocaleString()}). Choose External Payment or top up Flexible Deposit first.`
      );
      return;
    }
    if (paymentSource === 'external' && (!accountNumber.trim() || !trxId.trim())) {
      setErrorMsg('Sender number and Transaction ID / receipt note are required.');
      return;
    }

    const method: SavingsInstallmentMethod = paymentSource === 'balance' ? 'Account Balance' : extMethod;

    setSubmitting(true);
    try {
      const res = await createSavingsPlan(db, {
        user,
        existingPlans,
        hasOverdueLoan,
        goalType,
        title: title.trim(),
        iconKey,
        weeklyAmount: parsedWeekly,
        durationWeeks: parsedWeeks,
        installmentWeekday,
        withdrawalMode,
        firstDepositMethod: method,
        accountNumber,
        transactionId: trxId
      });

      await dispatchSavingsEvent?.('savings_plan_created', {
        user: { uid: user.uid, name: user.name, email: user.email, memberId: user.memberId },
        loanId: res.planId,
        tx: {
          id: res.txId,
          amount: parsedWeekly,
          method,
          memoId: res.memoId,
          loanReason: title.trim()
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
            transactionId: trxId.trim(),
            loanReason: title.trim()
          }
        });
      }

      addToast(
        res.activatedImmediately ? 'Amanah Goal Active!' : 'Plan Created — Pending Verification',
        res.activatedImmediately
          ? `Week 1 (৳${parsedWeekly.toLocaleString()}) funded! ${res.isFirstPlan ? 'Your first-plan loyalty reward is unlocked.' : ''}`
          : `Plan created. Your ৳${parsedWeekly.toLocaleString()} ${method} payment awaits Admin verification.`,
        res.activatedImmediately ? 'success' : 'info'
      );

      onPlanCreated(res.planId);
      onClose();
    } catch (err: any) {
      setErrorMsg(err?.message || 'Unable to create savings plan.');
    } finally {
      setSubmitting(false);
    }
  };

  const modalContent = (
    <div
      onClick={(e) => {
        if (e.target === e.currentTarget && !submitting) onClose();
      }}
      className="fixed inset-0 z-[130] flex items-end sm:items-center justify-center p-0 sm:p-4 bg-[#020612]/60 backdrop-blur-[3px]"
      role="dialog"
      aria-modal="true"
      aria-label="Create Your Plan"
    >
      <div className="relative w-full max-w-lg rounded-t-[28px] sm:rounded-[28px] bg-gradient-to-b from-[#0E1938] via-[#070F22] to-[#040916] border border-amber-400/25 shadow-[0_32px_90px_rgba(0,0,0,0.88)] overflow-hidden max-h-[90dvh] flex flex-col animate-slideUp">
        {/* Top Bar */}
        <div className="px-4 pt-3.5 pb-2.5 border-b border-white/[0.08] flex items-center justify-between gap-3 shrink-0">
          <button
            type="button"
            onClick={() => (step > 1 ? setStep((s) => (s - 1) as 1 | 2 | 3) : onClose())}
            className="w-9 h-9 rounded-full bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 flex items-center justify-center text-slate-200 cursor-pointer"
            aria-label={step > 1 ? 'Previous step' : 'Close'}
          >
            {step > 1 ? <ArrowLeft className="w-4 h-4" /> : <X className="w-4 h-4" />}
          </button>

          <div className="text-center">
            <h2 className="text-base sm:text-lg font-bold text-white tracking-tight">Create Your Plan</h2>
            <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-amber-300/90">
              {isFirstPlan ? 'First Plan Bonus · Any Amount' : 'Shariah-Compliant · 0% Interest'}
            </p>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="w-9 h-9 rounded-full bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 flex items-center justify-center text-slate-300 cursor-pointer"
            aria-label="Close wizard"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* 3-Step Indicator */}
        <div className="px-5 py-2.5 bg-[#081026]/80 border-b border-white/[0.06] shrink-0">
          <div className="flex items-center justify-between relative">
            <div className="absolute left-6 right-6 top-4 h-[2px] bg-white/10" />
            <div
              className="absolute left-6 top-4 h-[2px] bg-gradient-to-r from-amber-400 to-emerald-400 transition-all duration-300"
              style={{ width: step === 1 ? '0%' : step === 2 ? '45%' : '88%' }}
            />
            {[
              { num: 1, label: 'Goal' },
              { num: 2, label: 'Amount' },
              { num: 3, label: 'Withdrawal' }
            ].map((item) => {
              const active = step === item.num;
              const done = step > item.num;
              return (
                <div key={item.num} className="relative z-10 flex flex-col items-center gap-1">
                  <div
                    className={`w-8 h-8 rounded-full flex items-center justify-center text-xs font-extrabold border transition-all ${
                      done
                        ? 'bg-emerald-400 border-emerald-300 text-slate-950'
                        : active
                        ? 'bg-amber-400 border-amber-200 text-slate-950 shadow-[0_0_16px_rgba(251,191,36,0.45)]'
                        : 'bg-[#0C1732] border-white/15 text-slate-400'
                    }`}
                  >
                    {done ? <Check className="w-4 h-4 stroke-[3]" /> : item.num}
                  </div>
                  <span
                    className={`text-[11px] font-semibold ${
                      active || done ? 'text-white' : 'text-slate-400'
                    }`}
                  >
                    {item.label}
                  </span>
                </div>
              );
            })}
          </div>
        </div>

        {/* Scrollable Body */}
        <div className="px-4 py-3.5 sm:px-5 sm:py-4 overflow-y-auto space-y-3.5 min-h-0">
          {maxPlansReached && (
            <div className="p-3 rounded-2xl bg-rose-500/15 border border-rose-400/40 text-xs text-rose-200 flex items-start gap-2.5">
              <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
              <span>
                You already have {MAX_ACTIVE_SAVINGS_PLANS} active plans (maximum allowed). Complete or manage an existing plan before starting a new one.
              </span>
            </div>
          )}

          {/* STEP 1: GOAL */}
          {step === 1 && (
            <div className="space-y-3">
              <div>
                <div className="text-xs font-bold uppercase tracking-wider text-slate-400 mb-2">
                  Select Goal Purpose
                </div>
                <div className="grid grid-cols-2 gap-2">
                  {GOAL_PRESETS.map((preset) => {
                    const selected = goalType === preset.goalType;
                    return (
                      <button
                        key={preset.goalType}
                        type="button"
                        onClick={() => {
                          setGoalType(preset.goalType);
                          if (preset.goalType !== 'custom') {
                            setTitle(preset.title);
                          } else {
                            setTitle('');
                          }
                          setIconKey(preset.iconKey);
                        }}
                        className={`text-left px-3 py-2 rounded-2xl border transition-all cursor-pointer ${
                          selected
                            ? 'bg-amber-500/15 border-amber-400/70 shadow-[0_0_24px_rgba(245,158,11,0.12)]'
                            : 'bg-white/[0.03] border-white/10 hover:border-white/25'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div
                            className={`w-7 h-7 rounded-lg flex items-center justify-center ${
                              selected
                                ? 'bg-amber-400/20 text-amber-300 border border-amber-300/40'
                                : 'bg-white/[0.05] text-slate-300 border border-white/10'
                            }`}
                          >
                            {renderGoalIcon(preset.iconKey, 'w-3.5 h-3.5')}
                          </div>
                          {selected && (
                            <div className="w-4 h-4 rounded-full bg-amber-400 text-slate-950 flex items-center justify-center">
                              <Check className="w-2.5 h-2.5 stroke-[3]" />
                            </div>
                          )}
                        </div>
                        <div className="mt-1.5 text-[13px] font-bold text-white leading-tight">{preset.title}</div>
                        <div className="text-[11px] text-slate-400 mt-0.5 leading-tight">{preset.subtitle}</div>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-400 mb-1.5">
                  Goal Name
                </label>
                <input
                  type="text"
                  maxLength={80}
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g. Eid Family Gift"
                  className="w-full px-4 py-3 rounded-2xl bg-[#071024] border border-white/15 text-sm font-semibold text-white placeholder:text-slate-500 focus:outline-none focus:border-amber-400"
                />
              </div>
            </div>
          )}

          {/* STEP 2: AMOUNT & DURATION */}
          {step === 2 && (
            <div className="space-y-4">
              {/* Selected Goal Pill */}
              <div className="p-3.5 rounded-2xl bg-[#0B1530] border border-white/10 flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-amber-400/15 border border-amber-300/35 flex items-center justify-center text-amber-300">
                    {renderGoalIcon(iconKey, 'w-5 h-5')}
                  </div>
                  <div>
                    <div className="text-sm font-bold text-white">{title}</div>
                    <div className="text-[11px] text-slate-400">
                      {isFirstPlan
                        ? 'First plan: start with any weekly amount (৳1+)'
                        : `Follow-up plan min: ৳${minWeeklyAllowed}/week for ${parsedWeeks}w`}
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setStep(1)}
                  className="text-xs font-bold text-amber-300 hover:text-amber-200 cursor-pointer"
                >
                  Change
                </button>
              </div>

              {/* Weekly Amount */}
              <div>
                <div className="flex items-center justify-between mb-2">
                  <span className="text-xs font-bold uppercase tracking-wider text-slate-400">
                    Weekly Amount (BDT)
                  </span>
                  <span className="text-[11px] text-emerald-300 font-semibold">
                    Min ৳{minWeeklyAllowed}
                  </span>
                </div>
                <div className="grid grid-cols-5 gap-2 mb-2.5">
                  {QUICK_WEEKLY_AMOUNTS.map((amt) => {
                    const disabled = amt < minWeeklyAllowed;
                    const active = parsedWeekly === amt;
                    return (
                      <button
                        key={amt}
                        type="button"
                        disabled={disabled}
                        onClick={() => setWeeklyAmount(String(amt))}
                        className={`py-2.5 rounded-xl text-xs font-extrabold border transition-all cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed ${
                          active
                            ? 'bg-emerald-500 border-emerald-300 text-slate-950 shadow-[0_0_18px_rgba(16,185,129,0.3)]'
                            : 'bg-white/[0.04] border-white/10 text-white hover:border-white/25'
                        }`}
                      >
                        ৳{amt}
                      </button>
                    );
                  })}
                </div>
                <div className="relative">
                  <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-amber-300 font-bold">৳</span>
                  <input
                    type="number"
                    min={minWeeklyAllowed}
                    value={weeklyAmount}
                    onChange={(e) => setWeeklyAmount(e.target.value)}
                    placeholder="Custom weekly amount"
                    className="w-full pl-8 pr-4 py-2.5 rounded-xl bg-[#071024] border border-white/15 text-sm font-bold text-white tabular-nums focus:outline-none focus:border-emerald-400"
                  />
                </div>
              </div>

              {/* Duration */}
              <div>
                <div className="flex items-center justify-between mb-2">
                  <span className="text-xs font-bold uppercase tracking-wider text-slate-400">
                    Duration (Weeks)
                  </span>
                  <span className="text-[11px] text-slate-400">Min 4 weeks</span>
                </div>
                <div className="grid grid-cols-5 gap-2 mb-2.5">
                  {QUICK_DURATION_WEEKS.map((w) => (
                    <button
                      key={w}
                      type="button"
                      onClick={() => setDurationWeeks(String(w))}
                      className={`py-2 rounded-xl text-xs font-bold border transition-all cursor-pointer ${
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
                    onClick={() => setDurationWeeks('26')}
                    className={`py-2 rounded-xl text-xs font-bold border transition-all cursor-pointer ${
                      parsedWeeks > 24
                        ? 'bg-amber-400 border-amber-200 text-slate-950'
                        : 'bg-white/[0.04] border-white/10 text-slate-200 hover:border-white/25'
                    }`}
                  >
                    &gt;24w
                  </button>
                </div>
                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-[10px] text-slate-400 mb-1">Custom Weeks (4–104)</label>
                    <input
                      type="number"
                      min={4}
                      max={104}
                      value={durationWeeks}
                      onChange={(e) => setDurationWeeks(e.target.value)}
                      className="w-full px-3 py-2.5 rounded-xl bg-[#071024] border border-white/15 text-sm font-bold text-white tabular-nums focus:outline-none focus:border-amber-400"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] text-slate-400 mb-1">Weekly Day</label>
                    <select
                      value={installmentWeekday}
                      onChange={(e) => setInstallmentWeekday(Number(e.target.value))}
                      className="w-full px-3 py-2.5 rounded-xl bg-[#071024] border border-white/15 text-sm font-semibold text-white focus:outline-none focus:border-amber-400"
                    >
                      {WEEKDAY_NAMES.map((day, idx) => (
                        <option key={day} value={idx} className="bg-[#071024] text-white">
                          Every {day}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              </div>

              {/* Live Target & Reward Preview */}
              <div className="relative rounded-2xl p-4 bg-gradient-to-br from-amber-500/18 via-[#121D38] to-emerald-500/12 border border-amber-400/35 space-y-2.5">
                <div className="flex items-center justify-between">
                  <div>
                    <div className="text-xs text-slate-300">You will save</div>
                    <div className="text-3xl font-extrabold text-amber-300 tabular-nums mt-0.5">
                      ৳{targetAmount.toLocaleString()}
                    </div>
                    <div className="text-[11px] text-slate-400 mt-0.5 flex items-center gap-1.5">
                      <Calendar className="w-3.5 h-3.5 text-amber-300" />
                      Completes around <strong className="text-slate-200">{endDateLabel}</strong>
                    </div>
                  </div>
                  <div className="w-12 h-12 rounded-2xl bg-amber-400/15 border border-amber-300/35 flex items-center justify-center text-amber-300">
                    {renderGoalIcon(iconKey, 'w-6 h-6')}
                  </div>
                </div>

                <div className="pt-2.5 border-t border-white/10 space-y-1">
                  <div className="text-[11px] font-bold text-emerald-300 flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5" />
                    Loyalty Reward Preview ({bracket.label} bracket)
                  </div>
                  <div className="text-xs font-semibold text-white">{bracket.summaryText}</div>
                  {isUnmatchedBracket && (
                    <div className="text-[10px] text-amber-200/90">
                      {parsedWeeks} weeks uses the {bracket.bracketWeeks}-week lower reward tier automatically.
                    </div>
                  )}
                  <div className="text-[10px] text-slate-400 pt-0.5">{SHARIAH_REWARD_DISCLAIMER}</div>
                </div>
              </div>
            </div>
          )}

          {/* STEP 3: WITHDRAWAL MODE + WEEK 1 FUNDING */}
          {step === 3 && (
            <div className="space-y-4">
              <div>
                <div className="text-xs font-bold uppercase tracking-wider text-slate-400 mb-2">
                  Withdrawal Discipline Mode
                </div>
                <div className="space-y-2">
                  {(['goal_lock', 'date_unlock', 'flexible_goal'] as WithdrawalMode[]).map((mode) => {
                    const meta = getWithdrawalModeMeta(mode);
                    const selected = withdrawalMode === mode;
                    return (
                      <button
                        key={mode}
                        type="button"
                        onClick={() => setWithdrawalMode(mode)}
                        className={`w-full text-left p-3.5 rounded-2xl border transition-all cursor-pointer ${
                          selected
                            ? 'bg-emerald-500/12 border-emerald-400/65'
                            : 'bg-white/[0.03] border-white/10 hover:border-white/25'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div className="flex items-start gap-2.5">
                            <div className="w-8 h-8 rounded-xl bg-white/[0.06] border border-white/10 flex items-center justify-center text-amber-300 shrink-0 mt-0.5">
                              {mode === 'flexible_goal' ? (
                                <Unlock className="w-4 h-4 text-emerald-300" />
                              ) : (
                                <Lock className="w-4 h-4 text-amber-300" />
                              )}
                            </div>
                            <div>
                              <div className="text-sm font-bold text-white flex items-center gap-2">
                                {meta.label}
                                {meta.recommended && (
                                  <span className="px-1.5 py-0.5 rounded bg-amber-400/20 text-amber-200 text-[9px] font-extrabold uppercase">
                                    Recommended
                                  </span>
                                )}
                              </div>
                              <p className="text-xs text-slate-400 mt-0.5">{meta.shortDesc}</p>
                            </div>
                          </div>
                          <div
                            className={`w-5 h-5 rounded-full border flex items-center justify-center shrink-0 mt-1 ${
                              selected ? 'bg-emerald-400 border-emerald-300 text-slate-950' : 'border-white/25'
                            }`}
                          >
                            {selected && <Check className="w-3 h-3 stroke-[3]" />}
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
                <p className="text-[11px] text-slate-400 mt-1.5">
                  Mid-plan mode changes can only tighten security (Flexible → Date → Goal Lock), never loosen.
                </p>
              </div>

              {/* First Deposit Choice */}
              <div className="space-y-2.5 pt-2 border-t border-white/10">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold uppercase tracking-wider text-slate-400">
                    Fund Week 1 Deposit
                  </span>
                  <span className="text-sm font-extrabold text-amber-300 tabular-nums">
                    ৳{parsedWeekly.toLocaleString()}
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => setPaymentSource('balance')}
                    className={`p-3 rounded-2xl border text-left cursor-pointer transition-all ${
                      paymentSource === 'balance'
                        ? 'bg-emerald-500/15 border-emerald-400/70'
                        : 'bg-white/[0.03] border-white/10 hover:border-white/25'
                    }`}
                  >
                    <div className="flex items-center gap-2 text-xs font-bold text-white">
                      <Wallet className="w-4 h-4 text-emerald-300" /> Flexible Balance
                    </div>
                    <div className="text-[11px] text-slate-400 mt-1 tabular-nums">
                      Avail: ৳{flexibleBalance.toLocaleString()}
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => setPaymentSource('external')}
                    className={`p-3 rounded-2xl border text-left cursor-pointer transition-all ${
                      paymentSource === 'external'
                        ? 'bg-amber-500/15 border-amber-400/70'
                        : 'bg-white/[0.03] border-white/10 hover:border-white/25'
                    }`}
                  >
                    <div className="flex items-center gap-2 text-xs font-bold text-white">
                      <Smartphone className="w-4 h-4 text-amber-300" /> External Pay
                    </div>
                    <div className="text-[11px] text-slate-400 mt-1">bKash · Nagad · Cash</div>
                  </button>
                </div>

                {paymentSource === 'balance' && insufficientBalance && (
                  <div className="p-3 rounded-xl bg-rose-500/12 border border-rose-400/35 text-xs text-rose-200 flex items-start gap-2">
                    <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                    <span>
                      Insufficient Flexible Balance (short by <strong>৳{balanceShortfall.toLocaleString()}</strong>). Switch to External Payment or deposit into Flexible Balance first.
                    </span>
                  </div>
                )}

                {paymentSource === 'external' && (
                  <div className="p-3.5 rounded-2xl bg-[#091228] border border-amber-400/25 space-y-2.5">
                    <div className="grid grid-cols-3 gap-2">
                      {(['Bkash', 'Nagad', 'Cash'] as const).map((m) => (
                        <button
                          key={m}
                          type="button"
                          onClick={() => setExtMethod(m)}
                          className={`py-1.5 rounded-xl text-xs font-bold border flex items-center justify-center gap-1 cursor-pointer ${
                            extMethod === m
                              ? 'bg-amber-400/20 border-amber-400 text-amber-200'
                              : 'bg-white/[0.03] border-white/10 text-slate-400'
                          }`}
                        >
                          {m === 'Cash' ? <Banknote className="w-3.5 h-3.5" /> : <Smartphone className="w-3.5 h-3.5" />}
                          {m === 'Bkash' ? 'bKash' : m}
                        </button>
                      ))}
                    </div>

                    {extMethod !== 'Cash' && (
                      <div className="p-2.5 rounded-xl bg-white/[0.04] border border-white/10 flex items-center justify-between">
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
                            handleCopy(extMethod === 'Bkash' ? BKASH_MERCHANT : NAGAD_MERCHANT, extMethod)
                          }
                          className="px-2 py-1 rounded-lg bg-white/10 text-[11px] font-semibold text-white inline-flex items-center gap-1 cursor-pointer"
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
                    )}

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <input
                        type="text"
                        value={accountNumber}
                        onChange={(e) => setAccountNumber(e.target.value)}
                        placeholder={extMethod === 'Cash' ? 'Payer Phone' : `${extMethod} Number`}
                        className="px-3 py-2 rounded-xl bg-[#050B18] border border-white/15 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-amber-400"
                      />
                      <input
                        type="text"
                        value={trxId}
                        onChange={(e) => setTrxId(e.target.value)}
                        placeholder={extMethod === 'Cash' ? 'Desk Receipt Note' : 'Transaction ID'}
                        className="px-3 py-2 rounded-xl bg-[#050B18] border border-white/15 text-xs font-mono text-white placeholder:text-slate-500 focus:outline-none focus:border-amber-400"
                      />
                    </div>
                    <p className="text-[10px] text-amber-200/80">
                      Plan activates immediately after Admin verifies your external deposit.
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
        <div className="px-4 pt-2.5 pb-3.5 sm:px-5 border-t border-white/[0.08] bg-[#050B18] shrink-0 space-y-2 pb-[max(0.875rem,env(safe-area-inset-bottom))]">
          {step === 1 && (
            <button
              type="button"
              disabled={maxPlansReached}
              onClick={handleNextFromStep1}
              className="w-full py-3 px-4 rounded-2xl bg-gradient-to-r from-emerald-500 to-emerald-400 hover:from-emerald-400 hover:to-emerald-300 disabled:opacity-45 text-slate-950 font-extrabold text-sm flex items-center justify-center gap-2 cursor-pointer shadow-[0_10px_28px_rgba(16,185,129,0.28)]"
            >
              Continue <ArrowRight className="w-4 h-4" />
            </button>
          )}

          {step === 2 && (
            <button
              type="button"
              disabled={maxPlansReached}
              onClick={handleNextFromStep2}
              className="w-full py-3 px-4 rounded-2xl bg-gradient-to-r from-emerald-500 to-emerald-400 hover:from-emerald-400 hover:to-emerald-300 disabled:opacity-45 text-slate-950 font-extrabold text-sm flex items-center justify-center gap-2 cursor-pointer shadow-[0_10px_28px_rgba(16,185,129,0.28)]"
            >
              Continue <ArrowRight className="w-4 h-4" />
            </button>
          )}

          {step === 3 && (
            <button
              type="button"
              disabled={submitting || maxPlansReached || (paymentSource === 'balance' && insufficientBalance)}
              onClick={handleCreate}
              className="w-full py-3 px-4 rounded-2xl bg-gradient-to-r from-amber-400 to-emerald-400 hover:from-amber-300 hover:to-emerald-300 disabled:opacity-45 text-slate-950 font-extrabold text-sm flex items-center justify-center gap-2 cursor-pointer shadow-[0_10px_28px_rgba(251,191,36,0.28)]"
            >
              {submitting
                ? 'Creating Plan...'
                : paymentSource === 'balance'
                ? `Start Goal & Pay ৳${parsedWeekly.toLocaleString()}`
                : `Create Plan & Submit ৳${parsedWeekly.toLocaleString()}`}
            </button>
          )}

          <div className="flex items-center justify-center gap-2 text-[11px] text-slate-400">
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
            <span>No interest · No hidden fees</span>
          </div>
        </div>
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(modalContent, document.body) : modalContent;
};
