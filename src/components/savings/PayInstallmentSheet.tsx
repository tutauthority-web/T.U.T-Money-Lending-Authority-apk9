import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Banknote,
  Check,
  CheckCircle2,
  Copy,
  Loader2,
  ShieldCheck,
  Smartphone,
  Wallet,
  X
} from 'lucide-react';
import type { Firestore } from 'firebase/firestore';
import type { SavingsInstallmentMethod, SavingsPlan } from '../../types/savings';
import type { UserProfile } from '../../App';
import {
  formatSavingsError,
  paySavingsInstallmentWithBalance,
  submitExternalSavingsPayment
} from '../../services/savingsService';

interface PayInstallmentSheetProps {
  isOpen: boolean;
  onClose: () => void;
  db: Firestore;
  plan: SavingsPlan;
  user: UserProfile;
  weekIndex: number;
  mode: 'installment' | 'extra_deposit';
  hasOverdueLoan: boolean;
  addToast: (title: string, message: string, type?: 'success' | 'info' | 'warning') => void;
  onSuccess: (info: { method: SavingsInstallmentMethod; amount: number; completedNow?: boolean }) => void;
  dispatchSavingsEvent?: (eventType: string, payload: any) => Promise<void>;
}

const BKASH_MERCHANT = '01713710607';
const NAGAD_MERCHANT = '01921801100';

export const PayInstallmentSheet: React.FC<PayInstallmentSheetProps> = ({
  isOpen,
  onClose,
  db,
  plan,
  user,
  weekIndex,
  mode,
  hasOverdueLoan,
  addToast,
  onSuccess,
  dispatchSavingsEvent
}) => {
  const remainingToGoal = Math.max(0, Math.round(plan.targetAmount - plan.savedAmount));
  const defaultAmt =
    mode === 'installment'
      ? Math.min(plan.weeklyAmount, Math.max(1, remainingToGoal))
      : Math.min(Math.max(plan.weeklyAmount, 50), Math.max(1, remainingToGoal));

  const flexibleBalance = Math.max(0, Number(user.totalDeposit) || 0);
  const [source, setSource] = useState<'balance' | 'external'>(
    flexibleBalance >= defaultAmt ? 'balance' : 'external'
  );
  const [extMethod, setExtMethod] = useState<'Bkash' | 'Nagad' | 'Cash'>('Bkash');
  const [customAmount, setCustomAmount] = useState<string>(String(defaultAmt));
  const [accountNumber, setAccountNumber] = useState<string>(user.phone || '');
  const [trxId, setTrxId] = useState<string>('');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    const liveBal = Math.max(0, Number(user.totalDeposit) || 0);
    setSource(liveBal >= defaultAmt ? 'balance' : 'external');
    setExtMethod('Bkash');
    setCustomAmount(String(defaultAmt));
    setAccountNumber(user.phone || '');
    setTrxId('');
    setErrorMsg(null);
  }, [isOpen, plan.id, mode, defaultAmt, user.phone, user.totalDeposit]);

  if (!isOpen) return null;

  const amountNum = mode === 'installment' ? defaultAmt : Math.round(Number(customAmount) || 0);
  const shortfall = Math.max(0, amountNum - flexibleBalance);
  const insufficientBalance = source === 'balance' && amountNum > flexibleBalance;

  const handleCopy = (val: string, key: string) => {
    navigator.clipboard.writeText(val).catch(() => {});
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 1600);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (amountNum <= 0) {
      setErrorMsg('Please enter a valid positive amount.');
      return;
    }

    if (source === 'balance') {
      if (insufficientBalance) {
        setErrorMsg(
          `Insufficient Flexible Balance (short by ৳${shortfall.toLocaleString()}). Choose External Payment or top up Flexible Balance first.`
        );
        return;
      }
      setSubmitting(true);
      try {
        const res = await paySavingsInstallmentWithBalance(db, {
          plan,
          user,
          amount: amountNum,
          weekIndex: mode === 'installment' ? weekIndex : 0,
          kind: mode,
          hasOverdueLoan
        });

        await dispatchSavingsEvent?.('savings_installment_paid_balance', {
          user: { uid: user.uid, name: user.name, email: user.email, memberId: user.memberId },
          loanId: plan.id,
          tx: { id: res.txId, amount: amountNum, method: 'Account Balance', memoId: res.memoId, loanReason: plan.title }
        });

        if (res.completedNow) {
          await dispatchSavingsEvent?.('savings_goal_completed', {
            user: { uid: user.uid, name: user.name, email: user.email, memberId: user.memberId },
            loanId: plan.id,
            tx: { id: res.txId, amount: res.newSavedAmount, memoId: res.memoId, loanReason: plan.title }
          });
        }

        addToast(
          res.completedNow ? 'Goal 100% Completed!' : 'Installment Paid',
          `৳${amountNum.toLocaleString()} moved from Flexible Balance into "${plan.title}".`,
          'success'
        );
        onSuccess({ method: 'Account Balance', amount: amountNum, completedNow: res.completedNow });
        onClose();
      } catch (err: any) {
        setErrorMsg(formatSavingsError(err, 'Could not process Flexible Balance payment.'));
      } finally {
        setSubmitting(false);
      }
    } else {
      const isMobile = extMethod === 'Bkash' || extMethod === 'Nagad';
      if (isMobile && (!accountNumber.trim() || !trxId.trim())) {
        setErrorMsg('Please enter your sender mobile number and bKash/Nagad Transaction ID.');
        return;
      }
      setSubmitting(true);
      try {
        const res = await submitExternalSavingsPayment(db, {
          plan,
          user,
          amount: amountNum,
          weekIndex: mode === 'installment' ? weekIndex : 0,
          kind: mode,
          method: extMethod,
          accountNumber: isMobile ? accountNumber.trim() : accountNumber.trim(),
          transactionId: isMobile ? trxId.trim() : trxId.trim()
        });

        await dispatchSavingsEvent?.('savings_deposit_submitted', {
          user: { uid: user.uid, name: user.name, email: user.email, memberId: user.memberId },
          loanId: plan.id,
          tx: {
            id: res.txId,
            amount: amountNum,
            method: extMethod,
            memoId: res.memoId,
            ...(trxId.trim() ? { transactionId: trxId.trim() } : {}),
            loanReason: plan.title
          }
        });

        addToast(
          'Submitted for Verification',
          `Your ৳${amountNum.toLocaleString()} ${extMethod} payment is awaiting Admin confirmation. It will count toward your progress once verified.`,
          'info'
        );
        onSuccess({ method: extMethod, amount: amountNum });
        onClose();
      } catch (err: any) {
        setErrorMsg(formatSavingsError(err, 'Failed to submit external savings payment.'));
      } finally {
        setSubmitting(false);
      }
    }
  };

  return (
    <div
      className="fixed inset-0 z-[140] flex items-end sm:items-center justify-center p-0 sm:p-4 bg-[#020612]/85 backdrop-blur-md animate-in fade-in duration-200"
      role="dialog"
      aria-modal="true"
      aria-label="Pay Savings Installment"
    >
      <div className="w-full max-w-md rounded-t-[28px] sm:rounded-[28px] bg-gradient-to-b from-[#0D1833] to-[#060C1B] border border-white/15 shadow-2xl overflow-hidden max-h-[92vh] overflow-y-auto">
        <div className="p-5 sm:p-6 space-y-4">
          {/* Header */}
          <div className="flex items-start justify-between gap-3">
            <div>
              <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-[0.16em] text-amber-300">
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" /> 0% Interest · Amanah Savings
              </span>
              <h3 className="text-xl font-bold text-white mt-0.5">
                {mode === 'installment' ? `Pay Week ${weekIndex} Installment` : 'Add Extra Deposit'}
              </h3>
              <p className="text-xs text-slate-400 mt-0.5">{plan.title}</p>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="w-8 h-8 rounded-full bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 flex items-center justify-center text-slate-300 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            {/* Amount Box */}
            <div className="rounded-2xl p-4 bg-[#091228] border border-white/10 flex items-center justify-between gap-3">
              <div>
                <div className="text-[11px] uppercase tracking-wider text-slate-400 font-semibold">
                  {mode === 'installment' ? 'Scheduled Amount' : 'Extra Deposit Amount (BDT)'}
                </div>
                {mode === 'installment' ? (
                  <div className="text-2xl font-extrabold text-white tabular-nums mt-0.5">
                    ৳{amountNum.toLocaleString()}
                  </div>
                ) : (
                  <div className="flex items-center gap-1 mt-1">
                    <span className="text-xl font-bold text-amber-300">৳</span>
                    <input
                      type="number"
                      min={1}
                      max={Math.max(1, remainingToGoal)}
                      value={customAmount}
                      onChange={(e) => setCustomAmount(e.target.value)}
                      className="w-32 bg-white/[0.06] border border-white/15 rounded-xl px-3 py-1.5 text-lg font-extrabold text-white tabular-nums focus:outline-none focus:border-emerald-400"
                    />
                  </div>
                )}
              </div>
              <div className="text-right">
                <div className="text-[10px] text-slate-400">Remaining Goal</div>
                <div className="text-xs font-bold text-amber-300 tabular-nums">
                  ৳{remainingToGoal.toLocaleString()}
                </div>
              </div>
            </div>

            {/* Source Selector */}
            <div className="space-y-2.5">
              <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                Select Payment Method
              </div>

              {/* Method 1: Flexible Balance */}
              <button
                type="button"
                onClick={() => {
                  setSource('balance');
                  setErrorMsg(null);
                }}
                className={`w-full text-left rounded-2xl p-3.5 border transition-all cursor-pointer ${
                  source === 'balance'
                    ? 'bg-emerald-500/12 border-emerald-400/60 shadow-[0_0_24px_rgba(16,185,129,0.12)]'
                    : 'bg-white/[0.03] border-white/10 hover:border-white/25'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-xl bg-emerald-500/15 border border-emerald-400/30 flex items-center justify-center text-emerald-300">
                      <Wallet className="w-5 h-5" />
                    </div>
                    <div>
                      <div className="text-sm font-bold text-white flex items-center gap-2">
                        Flexible Balance
                        <span className="px-1.5 py-0.5 rounded bg-emerald-400/20 text-emerald-300 text-[9px] font-extrabold uppercase">
                          Instant
                        </span>
                      </div>
                      <div className="text-xs text-slate-400 mt-0.5 tabular-nums">
                        Available: <strong className="text-slate-200">৳{flexibleBalance.toLocaleString()}</strong>
                      </div>
                    </div>
                  </div>
                  <div
                    className={`w-5 h-5 rounded-full border flex items-center justify-center ${
                      source === 'balance'
                        ? 'bg-emerald-400 border-emerald-300 text-slate-950'
                        : 'border-white/25'
                    }`}
                  >
                    {source === 'balance' && <Check className="w-3 h-3 stroke-[3]" />}
                  </div>
                </div>
                {source === 'balance' && insufficientBalance && (
                  <div className="mt-2.5 p-2.5 rounded-xl bg-rose-500/12 border border-rose-400/30 flex items-start gap-2 text-xs text-rose-200">
                    <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                    <span>
                      Short by <strong>৳{shortfall.toLocaleString()}</strong>. No partial deduction will happen. Use External Payment below or add funds to Flexible Deposit first.
                    </span>
                  </div>
                )}
              </button>

              {/* Method 2: External Payment */}
              <button
                type="button"
                onClick={() => {
                  setSource('external');
                  setErrorMsg(null);
                }}
                className={`w-full text-left rounded-2xl p-3.5 border transition-all cursor-pointer ${
                  source === 'external'
                    ? 'bg-amber-500/12 border-amber-400/60 shadow-[0_0_24px_rgba(245,158,11,0.12)]'
                    : 'bg-white/[0.03] border-white/10 hover:border-white/25'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-xl bg-amber-500/15 border border-amber-400/30 flex items-center justify-center text-amber-300">
                      <Smartphone className="w-5 h-5" />
                    </div>
                    <div>
                      <div className="text-sm font-bold text-white flex items-center gap-2">
                        External Payment
                        <span className="px-1.5 py-0.5 rounded bg-amber-400/20 text-amber-200 text-[9px] font-extrabold uppercase">
                          Admin Verified
                        </span>
                      </div>
                      <div className="text-xs text-slate-400 mt-0.5">
                        bKash · Nagad · Cash Desk
                      </div>
                    </div>
                  </div>
                  <div
                    className={`w-5 h-5 rounded-full border flex items-center justify-center ${
                      source === 'external'
                        ? 'bg-amber-400 border-amber-300 text-slate-950'
                        : 'border-white/25'
                    }`}
                  >
                    {source === 'external' && <Check className="w-3 h-3 stroke-[3]" />}
                  </div>
                </div>
              </button>
            </div>

            {/* External Payment Form Details */}
            {source === 'external' && (
              <div className="rounded-2xl p-4 bg-[#091228] border border-amber-400/25 space-y-3 animate-in fade-in duration-150">
                <div className="grid grid-cols-3 gap-2">
                  {(['Bkash', 'Nagad', 'Cash'] as const).map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setExtMethod(m)}
                      className={`py-2 px-2 rounded-xl text-xs font-bold border flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                        extMethod === m
                          ? 'bg-amber-400/20 border-amber-400 text-amber-200'
                          : 'bg-white/[0.03] border-white/10 text-slate-400 hover:text-white'
                      }`}
                    >
                      {m === 'Cash' ? <Banknote className="w-3.5 h-3.5" /> : <Smartphone className="w-3.5 h-3.5" />}
                      {m === 'Bkash' ? 'bKash' : m}
                    </button>
                  ))}
                </div>

                {extMethod !== 'Cash' ? (
                  <div className="p-3 rounded-xl bg-white/[0.04] border border-white/10 flex items-center justify-between gap-2">
                    <div>
                      <div className="text-[10px] uppercase tracking-wider text-slate-400 font-semibold">
                        Send Money ({extMethod === 'Bkash' ? 'bKash' : 'Nagad'} Personal)
                      </div>
                      <div className="text-sm font-mono font-bold text-amber-300 mt-0.5">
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
                      className="px-2.5 py-1.5 rounded-lg bg-white/[0.08] hover:bg-white/[0.15] text-xs font-semibold text-white inline-flex items-center gap-1 cursor-pointer"
                    >
                      {copiedKey === extMethod ? (
                        <>
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" /> Copied
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5" /> Copy
                        </>
                      )}
                    </button>
                  </div>
                ) : (
                  <div className="p-3 rounded-xl bg-white/[0.04] border border-white/10 text-xs text-slate-300">
                    Hand cash to the T.U.T. Operations Desk. Contact number and receipt note are optional.
                  </div>
                )}

                <div className="space-y-2.5">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-300 mb-1">
                      {extMethod === 'Cash' ? 'Payer Contact Number (optional)' : `Your ${extMethod === 'Bkash' ? 'bKash' : 'Nagad'} Number`}
                    </label>
                    <input
                      type="text"
                      value={accountNumber}
                      onChange={(e) => setAccountNumber(e.target.value)}
                      placeholder="01XXXXXXXXX"
                      className="w-full px-3.5 py-2.5 rounded-xl bg-[#050B18] border border-white/15 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-amber-400"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-300 mb-1">
                      {extMethod === 'Cash' ? 'Desk Reference / Slip Note (optional)' : 'Transaction ID (TrxID)'}
                    </label>
                    <input
                      type="text"
                      value={trxId}
                      onChange={(e) => setTrxId(e.target.value)}
                      placeholder={extMethod === 'Cash' ? 'e.g. Cash handed to Treasurer' : 'e.g. BGD8A7X91K'}
                      className="w-full px-3.5 py-2.5 rounded-xl bg-[#050B18] border border-white/15 text-sm font-mono text-white placeholder:text-slate-500 focus:outline-none focus:border-amber-400"
                    />
                  </div>
                </div>

                <p className="text-[11px] text-amber-200/80 leading-relaxed">
                  Status starts as <strong>Pending Verification</strong> and will count toward your goal progress immediately after Admin confirmation.
                </p>
              </div>
            )}

            {errorMsg && (
              <div className="p-3 rounded-xl bg-rose-500/12 border border-rose-400/35 text-xs text-rose-200">
                {errorMsg}
              </div>
            )}

            <button
              type="submit"
              disabled={submitting || insufficientBalance}
              className="w-full py-3.5 px-4 rounded-2xl bg-gradient-to-r from-emerald-500 to-emerald-400 hover:from-emerald-400 hover:to-emerald-300 disabled:opacity-45 disabled:cursor-not-allowed text-slate-950 font-extrabold text-sm shadow-[0_10px_28px_rgba(16,185,129,0.28)] flex items-center justify-center gap-2 transition-all cursor-pointer"
            >
              {submitting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" /> Processing...
                </>
              ) : source === 'balance' ? (
                `Pay ৳${amountNum.toLocaleString()} from Flexible Balance`
              ) : (
                `Submit ৳${amountNum.toLocaleString()} for Verification`
              )}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
};
