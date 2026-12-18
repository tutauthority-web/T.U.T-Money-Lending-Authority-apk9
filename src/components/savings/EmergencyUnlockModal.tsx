import React, { useEffect, useState } from 'react';
import {
  AlertOctagon,
  Clock,
  ExternalLink,
  Eye,
  KeyRound,
  Loader2,
  MessageCircle,
  ShieldAlert,
  ShieldCheck,
  X,
  XCircle
} from 'lucide-react';
import type { Firestore } from 'firebase/firestore';
import type {
  EmergencyReasonCode,
  SavingsEmergencyRequest,
  SavingsPlan
} from '../../types/savings';
import type { UserProfile } from '../../App';
import { buildEmergencyWhatsAppUrl } from '../../utils/savingsEngine';
import {
  cancelEmergencyUnlockRequest,
  revealEmergencyOtpViaApi,
  submitEmergencyUnlockRequest,
  verifyEmergencyOtpViaApi
} from '../../services/savingsService';

interface EmergencyUnlockModalProps {
  isOpen: boolean;
  onClose: () => void;
  db: Firestore;
  plan: SavingsPlan;
  user: UserProfile;
  hasOverdueLoan: boolean;
  existingRequest?: SavingsEmergencyRequest | null;
  onOpenLoansTab?: () => void;
  addToast: (title: string, message: string, type?: 'success' | 'info' | 'warning') => void;
  dispatchSavingsEvent?: (eventType: string, payload: any) => Promise<void>;
}

const EMERGENCY_REASONS: { code: EmergencyReasonCode; label: string; desc: string }[] = [
  { code: 'medical', label: 'Medical Emergency', desc: 'Urgent hospital, clinic, or medicine expense' },
  { code: 'family_emergency', label: 'Family Emergency', desc: 'Immediate household or family crisis' },
  { code: 'income_stopped', label: 'Income Stopped', desc: 'Sudden job/income interruption' },
  { code: 'education', label: 'Urgent Education Fee', desc: 'Time-sensitive exam or registration deadline' },
  { code: 'other', label: 'Other Valid Emergency', desc: 'Explain briefly for Admin verification' }
];

export const EmergencyUnlockModal: React.FC<EmergencyUnlockModalProps> = ({
  isOpen,
  onClose,
  db,
  plan,
  user,
  hasOverdueLoan,
  existingRequest,
  onOpenLoansTab,
  addToast,
  dispatchSavingsEvent
}) => {
  const availableSaved = Math.max(0, Math.round((plan.savedAmount || 0) - (plan.releasedAmount || 0)));

  const [reasonCode, setReasonCode] = useState<EmergencyReasonCode>('medical');
  const [releaseType, setReleaseType] = useState<'full' | 'partial'>('full');
  const [customAmt, setCustomAmt] = useState<string>(String(availableSaved));
  const [note, setNote] = useState('');
  const [proofUrl, setProofUrl] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // OTP state
  const [otpInput, setOtpInput] = useState('');
  const [revealedOtp, setRevealedOtp] = useState<string | null>(null);
  const [revealing, setRevealing] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setErrorMsg(null);
    setOtpInput('');
    setRevealedOtp(null);
    setCustomAmt(String(availableSaved));
  }, [isOpen, availableSaved]);

  useEffect(() => {
    if (!isOpen) return;
    const t = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(t);
  }, [isOpen]);

  if (!isOpen) return null;

  const activeReq =
    existingRequest &&
    existingRequest.status !== 'cancelled' &&
    existingRequest.status !== 'rejected' &&
    existingRequest.status !== 'completed' &&
    existingRequest.status !== 'expired'
      ? existingRequest
      : null;

  const isVerificationWait = activeReq?.status === 'verification';
  const isCodeIssued = activeReq?.status === 'approved_code_issued';
  const isLockedAttempts = activeReq?.status === 'locked_attempts';

  const codeExpiresAtMs = Number(activeReq?.codeExpiresAtMs || 0);
  const secondsLeft = codeExpiresAtMs > 0 ? Math.max(0, Math.floor((codeExpiresAtMs - nowMs) / 1000)) : 0;
  const minsLeft = Math.floor(secondsLeft / 60);
  const secsRem = secondsLeft % 60;
  const countdownText = `${String(minsLeft).padStart(2, '0')}:${String(secsRem).padStart(2, '0')}`;

  const handleSubmitRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    const amountNum = releaseType === 'full' ? availableSaved : Math.round(Number(customAmt) || 0);
    if (amountNum <= 0 || amountNum > availableSaved) {
      setErrorMsg(`Enter an amount between ৳1 and ৳${availableSaved.toLocaleString()}.`);
      return;
    }

    const chosenReason = EMERGENCY_REASONS.find((r) => r.code === reasonCode) || EMERGENCY_REASONS[0];

    setSubmitting(true);
    try {
      const req = await submitEmergencyUnlockRequest(db, {
        plan,
        user,
        hasOverdueLoan,
        reasonCode,
        reasonLabel: chosenReason.label,
        requestedAmount: amountNum,
        note,
        proofUrl
      });

      await dispatchSavingsEvent?.('savings_emergency_requested', {
        user: { uid: user.uid, name: user.name, email: user.email, memberId: user.memberId },
        loanId: plan.id,
        tx: {
          id: req.id,
          amount: amountNum,
          memoId: req.requestNumber,
          loanReason: plan.title
        },
        customNotes: `${chosenReason.label}${note ? ` — ${note}` : ''}`
      });

      addToast(
        'Emergency Request Submitted',
        `Request ${req.requestNumber} is under verification (up to 24h SLA). Rewards on this plan are forfeited once redeemed.`,
        'info'
      );
    } catch (err: any) {
      setErrorMsg(err?.message || 'Unable to submit emergency unlock request.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCancelRequest = async () => {
    if (!activeReq) return;
    setSubmitting(true);
    setErrorMsg(null);
    try {
      await cancelEmergencyUnlockRequest(db, activeReq);
      addToast('Request Cancelled', `${activeReq.requestNumber} cancelled. Your plan remains active.`, 'info');
      onClose();
    } catch (err: any) {
      setErrorMsg(err?.message || 'Could not cancel request.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleRevealCode = async () => {
    if (!activeReq) return;
    setRevealing(true);
    setErrorMsg(null);
    try {
      const res = await revealEmergencyOtpViaApi(activeReq.id);
      setRevealedOtp(res.otp);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Could not reveal unlock code.');
    } finally {
      setRevealing(false);
    }
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeReq) return;
    setErrorMsg(null);
    if (!/^\d{6}$/.test(otpInput.trim())) {
      setErrorMsg('Enter the exact 6-digit numeric unlock code.');
      return;
    }

    setVerifying(true);
    try {
      const res = await verifyEmergencyOtpViaApi(activeReq.id, otpInput.trim());

      await dispatchSavingsEvent?.('savings_emergency_completed', {
        user: { uid: user.uid, name: user.name, email: user.email, memberId: user.memberId },
        loanId: plan.id,
        tx: {
          id: activeReq.id,
          amount: res.releasedAmount,
          memoId: res.requestNumber,
          loanReason: plan.title
        }
      });

      addToast(
        'Emergency Funds Released',
        `৳${res.releasedAmount.toLocaleString()} moved from "${plan.title}" to your Flexible Balance.`,
        'success'
      );
      onClose();
    } catch (err: any) {
      setErrorMsg(err?.message || 'Invalid or expired unlock code.');
    } finally {
      setVerifying(false);
    }
  };

  const waUrl = activeReq
    ? buildEmergencyWhatsAppUrl({
        memberName: user.name,
        requestNumber: activeReq.requestNumber,
        goalName: plan.title,
        amount: activeReq.requestedAmount
      })
    : '';

  return (
    <div
      className="fixed inset-0 z-[150] flex items-end sm:items-center justify-center p-0 sm:p-4 bg-[#020612]/90 backdrop-blur-md animate-in fade-in duration-200"
      role="dialog"
      aria-modal="true"
      aria-label="Emergency Unlock"
    >
      <div className="w-full max-w-md rounded-t-[28px] sm:rounded-[28px] bg-gradient-to-b from-[#151D38] via-[#091124] to-[#050A17] border border-amber-400/35 shadow-2xl overflow-hidden max-h-[92vh] overflow-y-auto">
        <div className="p-5 sm:p-6 space-y-4">
          {/* Header */}
          <div className="flex items-start justify-between gap-3">
            <div>
              <span className="inline-flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-[0.16em] text-amber-300">
                <ShieldAlert className="w-3.5 h-3.5" /> Verified Exception Access
              </span>
              <h3 className="text-xl font-bold text-white mt-0.5">Emergency Unlock</h3>
              <p className="text-xs text-slate-400 mt-0.5">
                {plan.title} · Available ৳{availableSaved.toLocaleString()}
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="w-8 h-8 rounded-full bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 flex items-center justify-center text-slate-300 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Hard Blocker 1: Overdue Loan */}
          {hasOverdueLoan ? (
            <div className="space-y-4">
              <div className="p-4 rounded-2xl bg-rose-500/15 border border-rose-400/40 space-y-2.5">
                <div className="flex items-center gap-2 text-sm font-bold text-rose-200">
                  <AlertOctagon className="w-5 h-5 text-rose-400" />
                  Overdue Loan Detected
                </div>
                <p className="text-xs text-rose-100/85 leading-relaxed">
                  Emergency Unlock is blocked while you have an overdue loan repayment. Please clear your overdue balance first to re-enable emergency access.
                </p>
              </div>
              {onOpenLoansTab && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenLoansTab();
                  }}
                  className="w-full py-3.5 rounded-2xl bg-gradient-to-r from-amber-400 to-amber-500 text-slate-950 font-extrabold text-sm cursor-pointer"
                >
                  Pay Overdue Loan
                </button>
              )}
            </div>
          ) : plan.emergencyUnlockUsed ? (
            <div className="p-4 rounded-2xl bg-amber-500/12 border border-amber-400/35 text-xs text-amber-100 leading-relaxed">
              Emergency Unlock can only be redeemed <strong>once per savings plan</strong>. It has already been used on "{plan.title}".
            </div>
          ) : isLockedAttempts && activeReq ? (
            <div className="space-y-4">
              <div className="p-4 rounded-2xl bg-rose-500/15 border border-rose-400/40 space-y-2">
                <div className="flex items-center gap-2 text-sm font-bold text-rose-200">
                  <XCircle className="w-5 h-5 text-rose-400" />
                  Unlock Code Locked ({activeReq.requestNumber})
                </div>
                <p className="text-xs text-rose-100/85 leading-relaxed">
                  3 wrong attempts reached. This code is permanently locked for security. Cancel this request or ask Admin to issue a fresh approval.
                </p>
              </div>
              <button
                type="button"
                disabled={submitting}
                onClick={handleCancelRequest}
                className="w-full py-3 rounded-2xl bg-white/[0.08] hover:bg-white/[0.15] border border-white/15 text-white font-bold text-sm cursor-pointer"
              >
                Close & Cancel Locked Request
              </button>
            </div>
          ) : isCodeIssued && activeReq ? (
            /* OTP Entry Screen (10-minute live countdown, max 3 wrong tries) */
            <form onSubmit={handleVerifyOtp} className="space-y-4">
              <div className="p-4 rounded-2xl bg-emerald-500/12 border border-emerald-400/40 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-extrabold uppercase tracking-wider text-emerald-300">
                    Approved · {activeReq.requestNumber}
                  </span>
                  <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-amber-400/20 border border-amber-300/40 text-xs font-mono font-bold text-amber-200">
                    <Clock className="w-3.5 h-3.5" />
                    {secondsLeft > 0 ? countdownText : 'EXPIRED'}
                  </span>
                </div>
                <p className="text-xs text-slate-200">
                  Release Amount: <strong className="text-white">৳{activeReq.requestedAmount.toLocaleString()}</strong> → Flexible Balance
                </p>
                <p className="text-[11px] text-slate-400">
                  Attempts remaining: <strong>{Math.max(0, 3 - (activeReq.attemptsUsed || 0))} of 3</strong>
                </p>
              </div>

              {/* Reveal Code inside App */}
              <div className="p-3.5 rounded-2xl bg-[#071024] border border-white/10 flex items-center justify-between gap-3">
                <div>
                  <div className="text-[11px] text-slate-400">Your In-App Verification Code</div>
                  <div className="text-lg font-mono font-extrabold tracking-[0.25em] text-amber-300 mt-0.5">
                    {revealedOtp || '••••••'}
                  </div>
                </div>
                <button
                  type="button"
                  disabled={revealing || secondsLeft === 0}
                  onClick={handleRevealCode}
                  className="px-3 py-2 rounded-xl bg-amber-400/20 hover:bg-amber-400/30 border border-amber-300/40 text-amber-200 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-40"
                >
                  {revealing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Eye className="w-3.5 h-3.5" />}
                  {revealedOtp ? 'Refresh' : 'Reveal Code'}
                </button>
              </div>

              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-400 mb-1.5">
                  Enter 6-Digit Unlock Code
                </label>
                <div className="relative">
                  <KeyRound className="w-4 h-4 text-amber-300 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={6}
                    value={otpInput}
                    onChange={(e) => setOtpInput(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    placeholder="000000"
                    className="w-full pl-10 pr-4 py-3 rounded-2xl bg-[#050B18] border border-white/15 text-lg font-mono font-extrabold tracking-[0.35em] text-white placeholder:text-slate-600 focus:outline-none focus:border-emerald-400"
                  />
                </div>
              </div>

              {errorMsg && (
                <div className="p-3 rounded-xl bg-rose-500/15 border border-rose-400/35 text-xs text-rose-200">
                  {errorMsg}
                </div>
              )}

              <button
                type="submit"
                disabled={verifying || secondsLeft === 0 || otpInput.length !== 6}
                className="w-full py-3.5 rounded-2xl bg-gradient-to-r from-emerald-500 to-emerald-400 hover:from-emerald-400 hover:to-emerald-300 disabled:opacity-45 text-slate-950 font-extrabold text-sm flex items-center justify-center gap-2 cursor-pointer"
              >
                {verifying ? <Loader2 className="w-4 h-4 animate-spin" /> : <ShieldCheck className="w-4 h-4" />}
                Verify Code & Release ৳{activeReq.requestedAmount.toLocaleString()}
              </button>
            </form>
          ) : isVerificationWait && activeReq ? (
            /* Verification Waiting Status + WhatsApp CTA (strictly NO OTP) */
            <div className="space-y-4">
              <div className="p-4 rounded-2xl bg-amber-500/12 border border-amber-400/35 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="px-2.5 py-1 rounded-full bg-amber-400/20 text-amber-200 text-[11px] font-extrabold">
                    In Verification · {activeReq.requestNumber}
                  </span>
                  <span className="text-[11px] text-slate-400">
                    {activeReq.waiveWait24h ? 'Priority Review' : 'Up to 24h SLA'}
                  </span>
                </div>
                <div className="text-sm font-bold text-white">
                  Requested Release: ৳{activeReq.requestedAmount.toLocaleString()}
                </div>
                <p className="text-xs text-slate-300 leading-relaxed">
                  Reason: {activeReq.reasonLabel}. Once verified by Admin, your 6-digit single-use unlock code will appear directly inside your app & urgent notification.
                </p>
              </div>

              <a
                href={waUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="w-full py-3.5 px-4 rounded-2xl bg-[#25D366] hover:bg-[#20bd5a] text-slate-950 font-extrabold text-sm flex items-center justify-center gap-2 shadow-[0_10px_28px_rgba(37,211,102,0.28)] transition-colors"
              >
                <MessageCircle className="w-4 h-4" />
                Contact Owner on WhatsApp
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
              <p className="text-[10px] text-center text-slate-400">
                WhatsApp notifies the authority of your request number ({activeReq.requestNumber}) for faster review.
              </p>

              {errorMsg && (
                <div className="p-3 rounded-xl bg-rose-500/15 border border-rose-400/35 text-xs text-rose-200">
                  {errorMsg}
                </div>
              )}

              <button
                type="button"
                disabled={submitting}
                onClick={handleCancelRequest}
                className="w-full py-3 rounded-2xl bg-white/[0.06] hover:bg-white/[0.12] border border-white/15 text-slate-200 font-bold text-xs cursor-pointer"
              >
                Cancel Emergency Request
              </button>
            </div>
          ) : (
            /* New Emergency Unlock Form */
            <form onSubmit={handleSubmitRequest} className="space-y-4">
              <div className="p-3 rounded-2xl bg-amber-500/12 border border-amber-400/35 text-xs text-amber-100 leading-relaxed">
                <strong>Important:</strong> Using Emergency Unlock sends a verification request (up to 24h SLA), revokes plan loyalty rewards, and can only be used <strong>once per plan</strong>.
              </div>

              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-400 mb-2">
                  Emergency Reason
                </label>
                <div className="space-y-1.5">
                  {EMERGENCY_REASONS.map((r) => (
                    <button
                      key={r.code}
                      type="button"
                      onClick={() => setReasonCode(r.code)}
                      className={`w-full text-left px-3.5 py-2.5 rounded-xl border transition-all cursor-pointer ${
                        reasonCode === r.code
                          ? 'bg-amber-400/15 border-amber-400/60'
                          : 'bg-white/[0.03] border-white/10 hover:border-white/25'
                      }`}
                    >
                      <div className="text-xs font-bold text-white">{r.label}</div>
                      <div className="text-[11px] text-slate-400">{r.desc}</div>
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-400 mb-2">
                  Amount to Release to Flexible Balance
                </label>
                <div className="grid grid-cols-2 gap-2 mb-2">
                  <button
                    type="button"
                    onClick={() => setReleaseType('full')}
                    className={`py-2.5 px-3 rounded-xl border text-xs font-bold cursor-pointer ${
                      releaseType === 'full'
                        ? 'bg-emerald-500/15 border-emerald-400/60 text-emerald-200'
                        : 'bg-white/[0.03] border-white/10 text-slate-300'
                    }`}
                  >
                    Full (৳{availableSaved.toLocaleString()})
                  </button>
                  <button
                    type="button"
                    onClick={() => setReleaseType('partial')}
                    className={`py-2.5 px-3 rounded-xl border text-xs font-bold cursor-pointer ${
                      releaseType === 'partial'
                        ? 'bg-emerald-500/15 border-emerald-400/60 text-emerald-200'
                        : 'bg-white/[0.03] border-white/10 text-slate-300'
                    }`}
                  >
                    Partial Amount
                  </button>
                </div>
                {releaseType === 'partial' && (
                  <div className="relative">
                    <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-amber-300 font-bold">৳</span>
                    <input
                      type="number"
                      min={1}
                      max={availableSaved}
                      value={customAmt}
                      onChange={(e) => setCustomAmt(e.target.value)}
                      className="w-full pl-8 pr-4 py-2.5 rounded-xl bg-[#050B18] border border-white/15 text-sm font-bold text-white tabular-nums focus:outline-none focus:border-amber-400"
                    />
                  </div>
                )}
              </div>

              <div className="space-y-2">
                <input
                  type="text"
                  maxLength={300}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="Optional brief note for Admin verification"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#050B18] border border-white/15 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-amber-400"
                />
                <input
                  type="url"
                  maxLength={300}
                  value={proofUrl}
                  onChange={(e) => setProofUrl(e.target.value)}
                  placeholder="Optional proof photo/document link (https://...)"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#050B18] border border-white/15 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-amber-400"
                />
              </div>

              {errorMsg && (
                <div className="p-3 rounded-xl bg-rose-500/15 border border-rose-400/35 text-xs text-rose-200">
                  {errorMsg}
                </div>
              )}

              <button
                type="submit"
                disabled={submitting || availableSaved <= 0}
                className="w-full py-3.5 rounded-2xl bg-gradient-to-r from-amber-400 to-amber-500 hover:from-amber-300 hover:to-amber-400 disabled:opacity-45 text-slate-950 font-extrabold text-sm flex items-center justify-center gap-2 cursor-pointer"
              >
                {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
                Submit Emergency Unlock Request
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};
