import React, { useState } from 'react';
import { Award, Check, Gift, Loader2, ShieldAlert, TrendingUp, X } from 'lucide-react';
import type { Firestore } from 'firebase/firestore';
import type { RewardChoiceSelection, SavingsPlan } from '../../types/savings';
import type { UserProfile } from '../../App';
import { resolveRewardBracket, SHARIAH_REWARD_DISCLAIMER } from '../../utils/savingsEngine';
import { formatSavingsError, selectOrActivateSavingsReward } from '../../services/savingsService';

interface RewardChoiceModalProps {
  isOpen: boolean;
  onClose: () => void;
  db: Firestore;
  plan: SavingsPlan;
  user: UserProfile;
  hasOverdueLoan: boolean;
  addToast: (title: string, message: string, type?: 'success' | 'info' | 'warning') => void;
  dispatchSavingsEvent?: (eventType: string, payload: any) => Promise<void>;
}

export const RewardChoiceModal: React.FC<RewardChoiceModalProps> = ({
  isOpen,
  onClose,
  db,
  plan,
  user,
  hasOverdueLoan,
  addToast
}) => {
  const bracket = resolveRewardBracket(plan.durationWeeks);
  const initialChoice: 'limit_increase' | 'subscription_discount' =
    plan.rewardChoiceSelected === 'subscription_discount' || plan.rewardChoiceSelected === 'limit_increase'
      ? plan.rewardChoiceSelected
      : hasOverdueLoan
        ? 'subscription_discount'
        : 'limit_increase';
  const [selected, setSelected] = useState<'limit_increase' | 'subscription_discount'>(initialChoice);
  const [saving, setSaving] = useState(false);

  if (!isOpen) return null;

  const isDeferredUnlockOnly = plan.rewardStatus === 'deferred_overdue';

  const handleConfirm = async () => {
    setSaving(true);
    try {
      const choice: RewardChoiceSelection = isDeferredUnlockOnly
        ? plan.rewardChoiceType === 'both'
          ? 'both'
          : 'limit_increase'
        : selected;
      const res = await selectOrActivateSavingsReward(db, {
        plan,
        user,
        choice,
        hasOverdueLoan
      });

      addToast('Reward Preference Saved', res.note, res.appliedStatus === 'deferred_overdue' ? 'warning' : 'success');
      onClose();
    } catch (err: any) {
      addToast('Could Not Save Preference', formatSavingsError(err, 'Unable to save reward preference.'), 'warning');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[150] flex items-center justify-center p-4 bg-[#020612]/85 backdrop-blur-md animate-in fade-in duration-200"
      role="dialog"
      aria-modal="true"
      aria-label="Choose Your Reward Preference"
    >
      <div className="w-full max-w-md rounded-[28px] bg-gradient-to-b from-[#111A36] to-[#060C1C] border border-amber-400/35 shadow-2xl overflow-hidden">
        <div className="p-6 space-y-5">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="w-11 h-11 rounded-2xl bg-amber-400/20 border border-amber-300/40 flex items-center justify-center text-amber-300">
                <Award className="w-6 h-6" />
              </div>
              <div>
                <h3 className="text-lg font-bold text-white">
                  {isDeferredUnlockOnly ? 'Reserved Limit Boost' : 'Choose Reward Preference'}
                </h3>
                <p className="text-xs text-slate-400">
                  {plan.title} · {bracket.tier.toUpperCase()} {bracket.tierDays}d included
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="w-8 h-8 rounded-full bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 flex items-center justify-center text-slate-300 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {hasOverdueLoan && (
            <div className="p-3.5 rounded-2xl bg-amber-500/12 border border-amber-400/35 flex items-start gap-2.5 text-xs text-amber-200">
              <ShieldAlert className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
              <span>
                You currently have an overdue loan repayment. Borrow limit increases remain locked until the overdue loan is settled (Subscription Discount can be requested now).
              </span>
            </div>
          )}

          {!isDeferredUnlockOnly ? (
            <div className="space-y-3">
              <button
                type="button"
                onClick={() => setSelected('limit_increase')}
                className={`w-full text-left rounded-2xl p-4 border transition-all cursor-pointer ${
                  selected === 'limit_increase'
                    ? 'bg-emerald-500/15 border-emerald-400/65'
                    : 'bg-white/[0.03] border-white/10 hover:border-white/25'
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-start gap-3">
                    <div className="w-10 h-10 rounded-xl bg-emerald-400/15 border border-emerald-300/30 flex items-center justify-center text-emerald-300 shrink-0">
                      <TrendingUp className="w-5 h-5" />
                    </div>
                    <div>
                      <div className="text-sm font-bold text-white">
                        +৳{bracket.limitIncreaseAmount.toLocaleString()} Borrowing Limit Boost
                      </div>
                      <p className="text-xs text-slate-300 mt-0.5">
                        Valid for {bracket.limitIncreaseDays || 30} days. {hasOverdueLoan ? 'Reserved until overdue loan is cleared.' : 'Applied by Admin upon verification.'}
                      </p>
                    </div>
                  </div>
                  <div
                    className={`w-5 h-5 rounded-full border flex items-center justify-center shrink-0 mt-1 ${
                      selected === 'limit_increase' ? 'bg-emerald-400 border-emerald-300 text-slate-950' : 'border-white/25'
                    }`}
                  >
                    {selected === 'limit_increase' && <Check className="w-3 h-3 stroke-[3]" />}
                  </div>
                </div>
              </button>

              <button
                type="button"
                onClick={() => setSelected('subscription_discount')}
                className={`w-full text-left rounded-2xl p-4 border transition-all cursor-pointer ${
                  selected === 'subscription_discount'
                    ? 'bg-amber-500/15 border-amber-400/65'
                    : 'bg-white/[0.03] border-white/10 hover:border-white/25'
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-start gap-3">
                    <div className="w-10 h-10 rounded-xl bg-amber-400/15 border border-amber-300/30 flex items-center justify-center text-amber-300 shrink-0">
                      <Gift className="w-5 h-5" />
                    </div>
                    <div>
                      <div className="text-sm font-bold text-white">
                        {bracket.discountPercent}% Subscription Discount Voucher
                      </div>
                      <p className="text-xs text-slate-300 mt-0.5">
                        Apply toward your next Silver/Gold renewal. Valid for {bracket.discountExpiryDays || 60} days after Admin approval.
                      </p>
                    </div>
                  </div>
                  <div
                    className={`w-5 h-5 rounded-full border flex items-center justify-center shrink-0 mt-1 ${
                      selected === 'subscription_discount' ? 'bg-amber-400 border-amber-300 text-slate-950' : 'border-white/25'
                    }`}
                  >
                    {selected === 'subscription_discount' && <Check className="w-3 h-3 stroke-[3]" />}
                  </div>
                </div>
              </button>
            </div>
          ) : (
            <div className="p-4 rounded-2xl bg-emerald-500/12 border border-emerald-400/35 text-xs text-emerald-100 leading-relaxed">
              Once your overdue loan is cleared, Admin will review and activate your reserved{' '}
              <strong>+৳{bracket.limitIncreaseAmount.toLocaleString()}</strong> borrowing limit boost for 30 days.
            </div>
          )}

          <p className="text-[11px] text-center text-slate-400">
            {SHARIAH_REWARD_DISCLAIMER}
          </p>

          <button
            type="button"
            disabled={saving || isDeferredUnlockOnly}
            onClick={handleConfirm}
            className="w-full py-3.5 px-4 rounded-2xl bg-gradient-to-r from-amber-400 to-amber-500 hover:from-amber-300 hover:to-amber-400 disabled:opacity-45 text-slate-950 font-extrabold text-sm flex items-center justify-center gap-2 cursor-pointer"
          >
            {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
            {isDeferredUnlockOnly ? 'Awaiting Admin Activation' : 'Save Reward Preference'}
          </button>
        </div>
      </div>
    </div>
  );
};
