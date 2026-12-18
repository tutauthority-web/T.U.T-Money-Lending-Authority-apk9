import React, { useState } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  ChevronRight,
  Eye,
  EyeOff,
  ShieldCheck,
  Target,
  Wallet,
  X
} from 'lucide-react';
import type { SavingsInstallment, SavingsPlan } from '../../types/savings';
import { calculateTotalSaved, evaluateSavingsPlanState } from '../../utils/savingsEngine';

interface DepositChoiceModalProps {
  isOpen: boolean;
  onClose: () => void;
  flexibleBalance: number;
  plans: SavingsPlan[];
  installments: SavingsInstallment[];
  onSelectFlexibleDeposit: () => void;
  onSelectAmanahGoal: () => void;
  onOpenPlanDetail?: (planId: string) => void;
}

export const DepositChoiceModal: React.FC<DepositChoiceModalProps> = ({
  isOpen,
  onClose,
  flexibleBalance,
  plans,
  installments,
  onSelectFlexibleDeposit,
  onSelectAmanahGoal,
  onOpenPlanDetail
}) => {
  const [hideBalances, setHideBalances] = useState(false);

  if (!isOpen) return null;

  const totals = calculateTotalSaved(flexibleBalance, plans);
  const activePlans = plans.filter(
    (p) => p.status === 'active' || p.status === 'paused' || p.status === 'pending_first_deposit'
  );
  const primaryPlan = activePlans[0] || null;
  const primaryEval = primaryPlan ? evaluateSavingsPlanState(primaryPlan, installments) : null;
  const pct = primaryEval?.progressPercent ?? 0;

  const ringRadius = 24;
  const ringCirc = 2 * Math.PI * ringRadius;
  const ringDashOffset = ringCirc - (pct / 100) * ringCirc;

  const fmt = (n: number) => (hideBalances ? '•••••' : `৳${Math.round(n).toLocaleString()}`);

  return (
    <div
      className="fixed inset-0 z-[120] flex items-center justify-center p-3 sm:p-5 bg-[#020612]/85 backdrop-blur-md animate-in fade-in duration-200"
      role="dialog"
      aria-modal="true"
      aria-label="Choose how you want to save"
    >
      <div className="relative w-full max-w-md rounded-[28px] bg-gradient-to-b from-[#0C1630] via-[#070F22] to-[#050A17] border border-amber-400/20 shadow-[0_30px_90px_rgba(0,0,0,0.85)] overflow-hidden">
        {/* Ambient radial accents */}
        <div className="pointer-events-none absolute -top-24 -right-24 w-64 h-64 rounded-full bg-emerald-500/12 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-24 -left-24 w-64 h-64 rounded-full bg-amber-500/12 blur-3xl" />

        <div className="relative p-5 sm:p-6 space-y-5">
          {/* Header */}
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="text-2xl font-bold tracking-tight text-white">Deposit</h2>
              <p className="text-xs text-slate-400 mt-0.5">Choose how you want to save</p>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close deposit options"
              className="w-9 h-9 rounded-full bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 flex items-center justify-center text-slate-300 transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Total Balance Banner */}
          <div className="relative rounded-2xl p-4 bg-gradient-to-br from-[#101D3D] via-[#0A132B] to-[#081024] border border-amber-400/20 shadow-inner overflow-hidden">
            <div className="flex items-center justify-between">
              <div>
                <div className="flex items-center gap-2 text-[10px] font-bold uppercase tracking-[0.16em] text-slate-400">
                  <span>Total Balance</span>
                  <button
                    type="button"
                    onClick={() => setHideBalances((v) => !v)}
                    className="text-slate-400 hover:text-amber-300 transition-colors cursor-pointer"
                    aria-label={hideBalances ? 'Show balances' : 'Hide balances'}
                  >
                    {hideBalances ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                  </button>
                </div>
                <div className="mt-1 text-2xl sm:text-[28px] font-extrabold tracking-tight text-white tabular-nums">
                  {fmt(totals.totalSaved)}
                  <span className="text-sm font-semibold text-slate-400">.00</span>
                </div>
                <p className="text-[11px] text-slate-400 mt-0.5">
                  Flexible {fmt(totals.flexibleBalance)} · Goal Savings {fmt(totals.goalSavingsBalance)}
                </p>
              </div>
              <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-amber-500/20 to-emerald-500/15 border border-amber-400/30 flex items-center justify-center text-amber-300 shrink-0 shadow-[0_0_24px_rgba(245,158,11,0.18)]">
                <Wallet className="w-6 h-6" />
              </div>
            </div>
          </div>

          {/* Option 1: Flexible Deposit (Emerald Card) */}
          <button
            type="button"
            onClick={() => {
              onClose();
              onSelectFlexibleDeposit();
            }}
            className="w-full text-left group relative rounded-2xl p-4 sm:p-5 bg-gradient-to-br from-emerald-600/25 via-emerald-900/25 to-[#081A1A] border border-emerald-400/40 hover:border-emerald-300/75 transition-all shadow-[0_12px_36px_rgba(16,185,129,0.14)] cursor-pointer overflow-hidden"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="w-11 h-11 rounded-xl bg-emerald-400/15 border border-emerald-300/35 flex items-center justify-center text-emerald-300">
                <Wallet className="w-5 h-5" />
              </div>
              <div className="w-7 h-7 rounded-full bg-emerald-400/20 border border-emerald-300/40 flex items-center justify-center text-emerald-200 group-hover:scale-105 transition-transform">
                <CheckCircle2 className="w-4 h-4" />
              </div>
            </div>

            <div className="mt-3.5">
              <h3 className="text-lg font-bold text-white">Flexible Deposit</h3>
              <p className="text-xs text-emerald-100/80 mt-0.5 leading-relaxed">
                Add money anytime. Withdraw anytime.
              </p>
            </div>

            <div className="mt-4 pt-3 border-t border-emerald-400/20 flex items-center justify-between">
              <div>
                <div className="text-[10px] uppercase tracking-wider text-emerald-200/70 font-semibold">
                  Available Balance
                </div>
                <div className="text-lg font-extrabold text-white tabular-nums">
                  {fmt(totals.flexibleBalance)}
                </div>
              </div>
              <div className="w-9 h-9 rounded-xl bg-emerald-500/25 group-hover:bg-emerald-500 text-emerald-100 group-hover:text-slate-950 flex items-center justify-center transition-colors">
                <ArrowRight className="w-4 h-4" />
              </div>
            </div>
          </button>

          {/* Option 2: Amanah Goal Savings (Gold Card) */}
          <div className="relative rounded-2xl p-4 sm:p-5 bg-gradient-to-br from-amber-500/20 via-[#1B1711] to-[#0B1224] border border-amber-400/45 shadow-[0_12px_36px_rgba(245,158,11,0.14)] overflow-hidden">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="w-11 h-11 rounded-xl bg-amber-400/15 border border-amber-300/35 flex items-center justify-center text-amber-300">
                  <Target className="w-5 h-5" />
                </div>
                <div>
                  <span className="inline-block px-2 py-0.5 rounded-md bg-amber-400/20 border border-amber-300/40 text-[9px] font-extrabold uppercase tracking-wider text-amber-200">
                    Recommended
                  </span>
                  <h3 className="text-base font-bold text-white mt-0.5">Amanah Goal Savings</h3>
                </div>
              </div>

              {primaryPlan ? (
                <div className="relative w-14 h-14 flex items-center justify-center shrink-0">
                  <svg className="w-14 h-14 -rotate-90" viewBox="0 0 60 60">
                    <circle
                      cx="30"
                      cy="30"
                      r={ringRadius}
                      fill="none"
                      stroke="rgba(255,255,255,0.1)"
                      strokeWidth="5"
                    />
                    <circle
                      cx="30"
                      cy="30"
                      r={ringRadius}
                      fill="none"
                      stroke="url(#goldEmeraldGrad)"
                      strokeWidth="5"
                      strokeLinecap="round"
                      strokeDasharray={ringCirc}
                      strokeDashoffset={ringDashOffset}
                    />
                    <defs>
                      <linearGradient id="goldEmeraldGrad" x1="0" y1="0" x2="1" y2="1">
                        <stop offset="0%" stopColor="#FBBF24" />
                        <stop offset="100%" stopColor="#34D399" />
                      </linearGradient>
                    </defs>
                  </svg>
                  <div className="absolute inset-0 flex flex-col items-center justify-center">
                    <span className="text-[11px] font-extrabold text-amber-200 tabular-nums">{pct}%</span>
                  </div>
                </div>
              ) : null}
            </div>

            <p className="text-xs text-amber-100/75 mt-2 leading-relaxed">
              Save weekly for a goal. Earn loyalty rewards.
            </p>

            {primaryPlan && primaryEval ? (
              <div className="mt-3 space-y-2">
                <div className="w-full h-1.5 rounded-full bg-white/10 overflow-hidden">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-amber-400 to-emerald-400 transition-all duration-500"
                    style={{ width: `${Math.max(4, pct)}%` }}
                  />
                </div>
                <div className="flex items-center justify-between text-xs">
                  <span className="text-slate-300 font-medium tabular-nums truncate">
                    {primaryPlan.title}: <strong className="text-white">{fmt(primaryEval.savedAmount)}</strong> of{' '}
                    {fmt(primaryPlan.targetAmount)}
                  </span>
                  <div className="flex items-center gap-2 shrink-0">
                    {onOpenPlanDetail && (
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          onOpenPlanDetail(primaryPlan.id);
                        }}
                        className="inline-flex items-center gap-0.5 text-amber-300 hover:text-amber-200 font-bold cursor-pointer"
                      >
                        View <ChevronRight className="w-3.5 h-3.5" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onSelectAmanahGoal();
                      }}
                      className="px-2.5 py-1 rounded-lg bg-amber-400/20 hover:bg-amber-400/30 border border-amber-300/40 text-amber-200 font-bold text-[11px] cursor-pointer"
                    >
                      Savings Hub
                    </button>
                  </div>
                </div>
              </div>
            ) : (
              <div className="mt-4 pt-3 border-t border-amber-400/20 flex items-center justify-between">
                <span className="text-xs font-semibold text-amber-200/90">
                  Start weekly goal from any amount
                </span>
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onSelectAmanahGoal();
                  }}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-gradient-to-r from-amber-400 to-amber-500 hover:from-amber-300 hover:to-amber-400 text-slate-950 font-bold text-xs cursor-pointer transition-all"
                >
                  Open Goals <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
          </div>

          {/* Shariah Compliance Footer */}
          <div className="flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-white/[0.03] border border-white/[0.08] text-[11px] text-emerald-200/90 font-medium">
            <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
            <span>100% interest-free · Shariah principles</span>
          </div>
        </div>
      </div>
    </div>
  );
};
