import React, { useState } from 'react';
import { Award, CheckCircle2, Flame, Loader2, Plus, ShieldCheck, Wallet, X } from 'lucide-react';
import type { Firestore } from 'firebase/firestore';
import type { SavingsPlan } from '../../types/savings';
import type { UserProfile } from '../../App';
import { moveCompletedPlanToFlexible } from '../../services/savingsService';
import { SHARIAH_REWARD_DISCLAIMER } from '../../utils/savingsEngine';

interface PlanCompletionCertificateModalProps {
  isOpen: boolean;
  onClose: () => void;
  db: Firestore;
  plan: SavingsPlan;
  user: UserProfile;
  addToast: (title: string, message: string, type?: 'success' | 'info' | 'warning') => void;
  onStartNewPlan: () => void;
}

export const PlanCompletionCertificateModal: React.FC<PlanCompletionCertificateModalProps> = ({
  isOpen,
  onClose,
  db,
  plan,
  user,
  addToast,
  onStartNewPlan
}) => {
  const [moving, setMoving] = useState(false);

  if (!isOpen) return null;

  const availableToMove = Math.max(0, Math.round((plan.savedAmount || 0) - (plan.releasedAmount || 0)));

  const handleMove = async () => {
    setMoving(true);
    try {
      const res = await moveCompletedPlanToFlexible(db, plan, user, false);
      addToast(
        'Moved to Flexible Balance',
        `৳${res.movedAmount.toLocaleString()} transferred cleanly to your Flexible Balance.`,
        'success'
      );
      onClose();
    } catch (err: any) {
      addToast('Transfer Notice', err?.message || 'Could not move funds.', 'warning');
    } finally {
      setMoving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[150] flex items-center justify-center p-4 bg-[#020612]/90 backdrop-blur-md animate-in fade-in duration-200"
      role="dialog"
      aria-modal="true"
      aria-label="Savings Plan Completion Certificate"
    >
      <div className="relative w-full max-w-md rounded-[30px] bg-gradient-to-b from-[#131F3F] via-[#091229] to-[#050A17] border border-amber-400/50 shadow-[0_30px_100px_rgba(245,158,11,0.22)] overflow-hidden">
        <div className="pointer-events-none absolute -top-20 left-1/2 -translate-x-1/2 w-72 h-40 rounded-full bg-amber-400/20 blur-3xl" />

        <div className="relative p-6 space-y-5">
          <div className="flex justify-end">
            <button
              type="button"
              onClick={onClose}
              className="w-8 h-8 rounded-full bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 flex items-center justify-center text-slate-300 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Certificate Emblem */}
          <div className="text-center space-y-2 -mt-2">
            <div className="w-16 h-16 mx-auto rounded-2xl bg-gradient-to-br from-amber-300 to-amber-500 flex items-center justify-center text-slate-950 shadow-[0_0_32px_rgba(251,191,36,0.4)]">
              <Award className="w-9 h-9" />
            </div>
            <div className="text-[10px] font-extrabold uppercase tracking-[0.2em] text-amber-300">
              T.U.T. Private Lending Authority
            </div>
            <h2 className="text-2xl font-extrabold text-white tracking-tight">
              Certificate of Completion
            </h2>
            <p className="text-xs text-slate-400">
              Awarded to <strong className="text-white">{user.name}</strong> ({user.memberId || 'Verified Member'})
            </p>
          </div>

          {/* Certificate Details Box */}
          <div className="rounded-2xl p-4 bg-[#060D1E] border border-amber-400/30 space-y-3">
            <div className="flex items-center justify-between border-b border-white/10 pb-2.5">
              <span className="text-xs text-slate-400">Goal Accomplished</span>
              <span className="text-sm font-bold text-white">{plan.title}</span>
            </div>
            <div className="flex items-center justify-between border-b border-white/10 pb-2.5">
              <span className="text-xs text-slate-400">Total Saved (0% Interest)</span>
              <span className="text-lg font-extrabold text-emerald-300 tabular-nums">
                ৳{Math.round(plan.savedAmount).toLocaleString()}
              </span>
            </div>
            <div className="grid grid-cols-2 gap-3 text-xs">
              <div className="p-2.5 rounded-xl bg-white/[0.03] border border-white/[0.07]">
                <div className="text-slate-400">Duration</div>
                <div className="font-bold text-white mt-0.5">{plan.durationWeeks} weeks</div>
              </div>
              <div className="p-2.5 rounded-xl bg-white/[0.03] border border-white/[0.07]">
                <div className="text-slate-400">Best Streak</div>
                <div className="font-bold text-amber-300 mt-0.5 inline-flex items-center gap-1">
                  <Flame className="w-3.5 h-3.5" /> {Math.max(plan.longestStreak, plan.currentStreak)} weeks
                </div>
              </div>
            </div>
            <div className="flex items-center gap-2 text-[11px] text-emerald-300 pt-1">
              <ShieldCheck className="w-4 h-4 shrink-0" />
              <span>{SHARIAH_REWARD_DISCLAIMER}</span>
            </div>
          </div>

          {/* Actions */}
          <div className="space-y-2.5">
            {availableToMove > 0 && !plan.fundsMovedToFlexible ? (
              <>
                <button
                  type="button"
                  disabled={moving}
                  onClick={handleMove}
                  className="w-full py-3.5 px-4 rounded-2xl bg-gradient-to-r from-emerald-500 to-emerald-400 hover:from-emerald-400 hover:to-emerald-300 text-slate-950 font-extrabold text-sm flex items-center justify-center gap-2 shadow-[0_10px_28px_rgba(16,185,129,0.28)] cursor-pointer"
                >
                  {moving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Wallet className="w-4 h-4" />}
                  Move ৳{availableToMove.toLocaleString()} to Flexible Balance
                </button>
                <p className="text-[11px] text-center text-slate-400">
                  Unmoved completed balances automatically transfer to Flexible Balance after 7 days.
                </p>
              </>
            ) : (
              <div className="p-3 rounded-xl bg-emerald-500/12 border border-emerald-400/30 flex items-center justify-center gap-2 text-xs font-semibold text-emerald-300">
                <CheckCircle2 className="w-4 h-4" /> Funds moved to Flexible Balance
              </div>
            )}

            <button
              type="button"
              onClick={() => {
                onClose();
                onStartNewPlan();
              }}
              className="w-full py-3 px-4 rounded-2xl bg-white/[0.06] hover:bg-white/[0.12] border border-white/15 text-white font-bold text-sm flex items-center justify-center gap-2 cursor-pointer"
            >
              <Plus className="w-4 h-4 text-amber-300" /> Start New Plan
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
