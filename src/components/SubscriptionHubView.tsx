/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */
import React, { useState, useMemo, useEffect, useRef } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { 
  ShieldCheck, 
  Sparkles, 
  CheckCircle2, 
  Clock, 
  ArrowLeft, 
  Copy, 
  Check, 
  CreditCard, 
  Wallet, 
  ChevronRight, 
  AlertCircle, 
  Zap, 
  FileText, 
  Award,
  ChevronDown,
  Lock,
  ArrowRight,
  RefreshCw,
  Building2,
  Info,
  X,
  Shield,
  Layers,
  CheckCheck,
  Trophy,
  HeartHandshake,
  TrendingUp,
  Target
} from 'lucide-react';
import { format } from 'date-fns';
import { 
  doc, 
  updateDoc, 
  serverTimestamp
} from 'firebase/firestore';
import { db, auth } from '../firebase';
import { BankingTierCard } from './BankingTierCard';
import { TierEmblem } from './TierEmblems';
import { BkashLogo, NagadLogo } from './PaymentBrandLogos';
import type { UserProfile, Transaction } from '../App';
import {
  fetchMemberContributionOverview,
  purchaseSubscriptionWithBalanceViaApi,
  submitExternalSubscriptionSlipViaApi,
  type MemberContributionOverviewResponse
} from '../utils/contributionApi';
import {
  DEFAULT_CONTRIBUTION_POLICY,
  calculateAllocationSplit
} from '../utils/contributionTypes';

interface SubscriptionHubViewProps {
  profile: UserProfile;
  transactions: Transaction[];
  onBack: () => void;
  addToast: (title: string, msg: string, type: 'success' | 'warning' | 'danger' | 'info') => void;
  sendWorkflowNotification?: (type: string, email?: string, name?: string, meta?: any) => Promise<void>;
  onRequestAction?: (type: 'deposit') => void;
  onOpenContributions?: () => void;
  initialTier?: 'bronze' | 'silver' | 'gold';
}

interface TierCatalogItem {
  id: 'bronze' | 'silver' | 'gold';
  name: string;
  tier: string;
  short: string;
  limit: number;
  monthly: number;
  color: string;
  accent: string;
  glow: string;
  buttonGradient: string;
  badge: string;
  buttonLabel: string;
  features: string[];
}

const TIER_CATALOG: TierCatalogItem[] = [
  {
    id: "bronze",
    name: "Bronze Basic",
    tier: "BRONZE RESERVE",
    short: "BRONZE",
    limit: 500,
    monthly: 0,
    color: "#B67C52",
    accent: "#E2B794",
    glow: "rgba(182,124,82,0.20)",
    buttonGradient: "linear-gradient(135deg, #DFB391, #BA835A)",
    badge: "FREE MEMBERSHIP",
    buttonLabel: "Select Bronze Reserve",
    features: [
      "৳500 / month maximum zero-usury borrowing",
      "Standard 24-hr ledger clearing queue",
      "100% Free membership unlocked for all verified members",
      "Digital Bronze Reserve membership pass"
    ]
  },
  {
    id: "silver",
    name: "Silver Executive",
    tier: "EXECUTIVE SILVER",
    short: "SILVER",
    limit: 1500,
    monthly: 50,
    color: "#94A3B8",
    accent: "#E2E8F0",
    glow: "rgba(203,213,225,0.18)",
    buttonGradient: "linear-gradient(135deg, #F1F5F9, #CBD5E1)",
    badge: "RECOMMENDED",
    buttonLabel: "Select Silver Executive",
    features: [
      "৳1,500 / month maximum zero-usury borrowing",
      "Priority fast-track clearing queue (<4 hours)",
      "Titanium Executive digital card with credentials",
      "Eligible for 50% clean ledger no-loan rebate"
    ]
  },
  {
    id: "gold",
    name: "Gold Sovereign Elite",
    tier: "SOVEREIGN GOLD",
    short: "GOLD",
    limit: 2500,
    monthly: 100,
    color: "#C59F52",
    accent: "#EAD39C",
    glow: "rgba(197,159,82,0.22)",
    buttonGradient: "linear-gradient(135deg, #EFE0B8, #C9A55A)",
    badge: "SOVEREIGN TIER",
    buttonLabel: "Select Gold Sovereign",
    features: [
      "৳2,500 / month maximum zero-usury borrowing",
      "Instant priority clearing (<60 minutes guarantee)",
      "18K Satin Champagne digital card with sovereign crest",
      "Eligible for 100% clean ledger no-loan rebate"
    ]
  }
];

interface DurationOption {
  dur: number;
  name: string;
  off: number;
}

const DURATION_OPTIONS: DurationOption[] = [
  { dur: 1, name: 'Monthly', off: 0 },
  { dur: 3, name: 'Quarter', off: 10 },
  { dur: 6, name: 'Semi Annual', off: 15 },
  { dur: 12, name: 'Annual', off: 20 }
];

const TIER_SURFACE_THEMES: Record<'bronze' | 'silver' | 'gold', {
  shellBg: string;
  shellBorder: string;
  shellRim: string;
  ambientGlow: string;
  selectedCardBg: string;
  selectedCardShadow: string;
  rimHighlight: string;
  etchColor: string;
  ctaTextColor: string;
  badgeTint: string;
}> = {
  bronze: {
    shellBg: 'linear-gradient(165deg, #0E0B0B 0%, #090A12 48%, #060810 100%)',
    shellBorder: 'rgba(211, 157, 115, 0.24)',
    shellRim: 'linear-gradient(90deg, transparent 8%, rgba(230, 191, 160, 0.5) 50%, transparent 92%)',
    ambientGlow: 'radial-gradient(ellipse 80% 50% at 85% 0%, rgba(182, 124, 82, 0.16) 0%, transparent 70%)',
    selectedCardBg: 'linear-gradient(142deg, #271B15 0%, #18120F 54%, #0D0D14 100%)',
    selectedCardShadow: '0 14px 30px -12px rgba(182, 124, 82, 0.42), inset 0 1px 0 rgba(242, 210, 184, 0.32)',
    rimHighlight: 'linear-gradient(90deg, transparent 5%, rgba(226, 183, 148, 0.65) 50%, transparent 95%)',
    etchColor: '#D39D73',
    ctaTextColor: '#261409',
    badgeTint: 'rgba(211, 157, 115, 0.14)'
  },
  silver: {
    shellBg: 'linear-gradient(165deg, #0A0F1A 0%, #070B14 52%, #050810 100%)',
    shellBorder: 'rgba(203, 213, 225, 0.22)',
    shellRim: 'linear-gradient(90deg, transparent 8%, rgba(226, 232, 240, 0.48) 50%, transparent 92%)',
    ambientGlow: 'radial-gradient(ellipse 80% 50% at 85% 0%, rgba(148, 163, 184, 0.15) 0%, transparent 70%)',
    selectedCardBg: 'linear-gradient(142deg, #1E2838 0%, #131B28 54%, #0A0F1A 100%)',
    selectedCardShadow: '0 14px 30px -12px rgba(148, 163, 184, 0.34), inset 0 1px 0 rgba(241, 245, 249, 0.34)',
    rimHighlight: 'linear-gradient(90deg, transparent 5%, rgba(226, 232, 240, 0.65) 50%, transparent 95%)',
    etchColor: '#CBD5E1',
    ctaTextColor: '#0F172A',
    badgeTint: 'rgba(203, 213, 225, 0.12)'
  },
  gold: {
    shellBg: 'linear-gradient(165deg, #100E0A 0%, #090B14 50%, #05070F 100%)',
    shellBorder: 'rgba(223, 192, 124, 0.28)',
    shellRim: 'linear-gradient(90deg, transparent 8%, rgba(246, 232, 198, 0.56) 50%, transparent 92%)',
    ambientGlow: 'radial-gradient(ellipse 80% 50% at 85% 0%, rgba(197, 159, 82, 0.18) 0%, transparent 70%)',
    selectedCardBg: 'linear-gradient(142deg, #272014 0%, #19150E 54%, #0C0E17 100%)',
    selectedCardShadow: '0 14px 32px -12px rgba(197, 159, 82, 0.44), inset 0 1px 0 rgba(246, 232, 198, 0.36)',
    rimHighlight: 'linear-gradient(90deg, transparent 5%, rgba(234, 211, 156, 0.7) 50%, transparent 95%)',
    etchColor: '#EAD39C',
    ctaTextColor: '#1A1405',
    badgeTint: 'rgba(234, 211, 156, 0.14)'
  }
};

export const SubscriptionHubView: React.FC<SubscriptionHubViewProps> = ({
  profile,
  transactions,
  onBack,
  addToast,
  sendWorkflowNotification,
  onRequestAction,
  onOpenContributions,
  initialTier
}) => {
  // Subscription page ALWAYS opens on its main catalog page ("Update Tier")
  const [selectedPackage, setSelectedPackage] = useState<TierCatalogItem | null>(null);

  // Flow step: 1 = Duration, 2 = Review / Invoice Summary, 3 = Payment
  const [purchaseStep, setPurchaseStep] = useState<1 | 2 | 3>(1);

  // Scroll container ref to ensure top-of-page opening on all transitions
  const scrollContainerRef = useRef<HTMLDivElement>(null);

  // Scroll window and container to top on mount, package change, or step change
  useEffect(() => {
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' as ScrollBehavior });
    const mainEl = document.querySelector('main') || document.documentElement || document.body;
    if (mainEl) mainEl.scrollTop = 0;
    if (scrollContainerRef.current) {
      scrollContainerRef.current.scrollTop = 0;
    }
  }, [selectedPackage, purchaseStep]);

  // Contribution overview & allocation policy
  const [contribOverview, setContribOverview] = useState<MemberContributionOverviewResponse | null>(null);
  const [contribLoading, setContribLoading] = useState<boolean>(true);
  const [contribError, setContribError] = useState<string | null>(null);

  const loadContributionOverview = async () => {
    if (!auth.currentUser) {
      setContribLoading(false);
      return;
    }
    setContribLoading(true);
    setContribError(null);
    try {
      const data = await fetchMemberContributionOverview();
      setContribOverview(data);
    } catch (err: any) {
      setContribError(err?.message || 'Unable to load contribution summary.');
    } finally {
      setContribLoading(false);
    }
  };

  useEffect(() => {
    loadContributionOverview();
  }, [profile?.uid]);

  // Duration selection
  const [durationMonths, setDurationMonths] = useState<number>(1);

  // Terms & Conditions agreement system
  const [termsAgreed, setTermsAgreed] = useState<boolean>(true);
  const [showTermsModal, setShowTermsModal] = useState<boolean>(false);

  // Payment gateway: balance | bkash | nagad | desk
  const [paymentMethod, setPaymentMethod] = useState<'balance' | 'bkash' | 'nagad' | 'desk'>('bkash');

  // Input states
  const [senderPhone, setSenderPhone] = useState<string>(profile.phone || '');
  const [trxId, setTrxId] = useState<string>('');
  const [cashPayerName, setCashPayerName] = useState<string>(profile.name || '');
  const [cashPayerPhone, setCashPayerPhone] = useState<string>(profile.phone || '');

  // UI state
  const [copiedText, setCopiedText] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [isSuccessScreen, setIsSuccessScreen] = useState<boolean>(false);
  const [receiptVerifiedImmediately, setReceiptVerifiedImmediately] = useState<boolean>(false);
  const [submittedMemoId, setSubmittedMemoId] = useState<string>('');
  const [purchaseIdempotencyKey, setPurchaseIdempotencyKey] = useState<string>(() =>
    `SUB_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`
  );

  // Official Gateway Accounts
  const gatewayAccounts = {
    bkash: { number: '01713710607', type: 'Personal', title: 'bKash Official' },
    nagad: { number: '01921801100', type: 'Personal', title: 'Nagad Official' },
    desk: { counter: 'Counter #2', branch: 'T.U.T. Head Office Cashier', hours: '10:00 AM - 6:00 PM' }
  };

  // Financial Calculations
  const calculations = useMemo(() => {
    if (!selectedPackage) return { baseRateTotal: 0, discountPercent: 0, discountAmount: 0, lateBuffer: 0, netReserveContribution: 0, finalPayable: 0 };
    
    if (selectedPackage.id === 'bronze') {
      return {
        baseRateTotal: 0,
        discountPercent: 0,
        discountAmount: 0,
        lateBuffer: 0,
        netReserveContribution: 0,
        finalPayable: 0
      };
    }

    const durOpt = DURATION_OPTIONS.find(d => d.dur === durationMonths) || DURATION_OPTIONS[0];
    const baseRateTotal = selectedPackage.monthly * durationMonths;
    const discountPercent = durOpt.off;
    const discountAmount = Math.round(baseRateTotal * (discountPercent / 100));
    const lateBuffer = 10; // Refundable late renewal buffer
    const netReserveContribution = Math.max(0, baseRateTotal - discountAmount);
    const finalPayable = Math.max(0, netReserveContribution + lateBuffer);

    return {
      baseRateTotal,
      discountPercent,
      discountAmount,
      lateBuffer,
      netReserveContribution,
      finalPayable
    };
  }, [selectedPackage, durationMonths]);

  const activePolicy = contribOverview?.policy || DEFAULT_CONTRIBUTION_POLICY;

  const allocationPreview = useMemo(() => {
    if (!selectedPackage || selectedPackage.id === 'bronze') {
      return { contributableAmount: 0, bronzeSupportAmount: 0, lendingPoolAmount: 0, allocationPercent: activePolicy.bronzeSupportAllocationPercent };
    }
    const contributableAmount = activePolicy.lateBufferIncludedInContribution
      ? calculations.finalPayable
      : calculations.netReserveContribution;
    const split = calculateAllocationSplit(contributableAmount, activePolicy);
    return {
      contributableAmount,
      bronzeSupportAmount: split.bronzeSupportAmount,
      lendingPoolAmount: Math.max(0, Math.round((calculations.finalPayable - split.bronzeSupportAmount) * 100) / 100),
      allocationPercent: split.allocationPercent
    };
  }, [selectedPackage, calculations, activePolicy]);

  const canPayWithBalance = (profile.totalDeposit || 0) >= calculations.finalPayable;

  const handleCopy = (text: string) => {
    navigator.clipboard.writeText(text);
    setCopiedText(text);
    addToast('Copied', `Number ${text} copied to clipboard`, 'info');
    setTimeout(() => setCopiedText(null), 2500);
  };

  const handleSelectPackage = (pkg: TierCatalogItem) => {
    setSelectedPackage(pkg);
    setPurchaseStep(1);
    setIsSuccessScreen(false);
    setReceiptVerifiedImmediately(false);
    setPurchaseIdempotencyKey(`SUB_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`);
  };

  const handleBackToCatalog = () => {
    setSelectedPackage(null);
    setPurchaseStep(1);
    setIsSuccessScreen(false);
    setReceiptVerifiedImmediately(false);
  };

  // Submit Handler (Server-authoritative, Idempotent, Segregated Reserve)
  const handleConfirmAndPay = async () => {
    if (!selectedPackage || !auth.currentUser) return;

    if (selectedPackage.id !== 'bronze' && !termsAgreed) {
      addToast('Agreement Required', 'Please agree to the Terms and Conditions to proceed.', 'warning');
      return;
    }

    const fallbackMemoId = `TUT-${Date.now().toString().slice(-6)}`;
    const safeUserEmail = profile?.email || auth.currentUser.email || undefined;
    const safeUserName = profile?.name || auth.currentUser.displayName || 'T.U.T. Member';

    // 1. Free Bronze Activation (৳0 contribution — never creates reserve funds)
    if (selectedPackage.id === 'bronze') {
      setIsSubmitting(true);
      try {
        const userRef = doc(db, 'users', auth.currentUser.uid);
        await updateDoc(userRef, {
          subscriptionTier: 'bronze',
          subscriptionStatus: 'active',
          borrowingLimit: 500,
          updatedAt: serverTimestamp()
        });
        if (sendWorkflowNotification) {
          sendWorkflowNotification('subscription_confirmed', safeUserEmail, safeUserName, {
            uid: auth.currentUser.uid,
            memberId: profile?.memberId,
            type: 'subscription',
            tier: 'bronze',
            amount: 0,
            method: 'Free Tier',
            transactionId: fallbackMemoId,
            memoId: fallbackMemoId,
            subscriptionMonths: 1
          }).catch(() => {});
        }
        setSubmittedMemoId(fallbackMemoId);
        setReceiptVerifiedImmediately(true);
        addToast('Bronze Activated', 'Free Bronze Basic charter unlocked (৳500 limit).', 'success');
        setIsSuccessScreen(true);
      } catch (err: any) {
        addToast('Error', err?.message || 'Failed to activate tier', 'danger');
      } finally {
        setIsSubmitting(false);
      }
      return;
    }

    // 2. Account Balance Payment (Verified & Allocated Atomically Server-Side)
    if (paymentMethod === 'balance') {
      if (!canPayWithBalance) {
        addToast(
          'Insufficient Balance',
          `Your deposit balance is ৳${(profile?.totalDeposit || 0).toLocaleString()} BDT. Required ৳${calculations.finalPayable.toLocaleString()} BDT. Choose bKash or Nagad.`,
          'danger'
        );
        return;
      }

      setIsSubmitting(true);
      try {
        const result = await purchaseSubscriptionWithBalanceViaApi({
          tier: selectedPackage.id,
          durationMonths,
          idempotencyKey: purchaseIdempotencyKey
        });

        setSubmittedMemoId(result.memoId || fallbackMemoId);
        setReceiptVerifiedImmediately(true);

        if (sendWorkflowNotification) {
          sendWorkflowNotification('subscription_confirmed', safeUserEmail, safeUserName, {
            uid: auth.currentUser.uid,
            memberId: profile?.memberId,
            type: 'subscription',
            tier: selectedPackage.id,
            amount: calculations.finalPayable,
            method: 'Account Balance',
            transactionId: result.transactionRef,
            memoId: result.memoId,
            subscriptionMonths: durationMonths
          }).catch(() => {});
        }

        await loadContributionOverview();
        addToast(
          'Charter Activated & Contribution Recorded',
          `${selectedPackage.name} verified! ৳${result.record.bronzeSupportAmount.toLocaleString()} allocated to Bronze Support Reserve.`,
          'success'
        );
        setIsSuccessScreen(true);
      } catch (err: any) {
        console.error('Balance subscription error:', err);
        addToast('Activation Error', err?.message || 'Payment failed', 'danger');
      } finally {
        setIsSubmitting(false);
      }
      return;
    }

    // 3. External Payment (bKash, Nagad, Cash Desk) -> Pending Admin Verification ONLY
    if (paymentMethod === 'bkash' || paymentMethod === 'nagad') {
      if (!senderPhone || senderPhone.trim().length < 11) {
        addToast('Missing Details', 'Please enter a valid 11-digit sender mobile number.', 'warning');
        return;
      }
      if (!trxId || trxId.trim().length < 4) {
        addToast('Missing Details', 'Please enter your Transaction ID (TrxID).', 'warning');
        return;
      }

      setIsSubmitting(true);
      try {
        const res = await submitExternalSubscriptionSlipViaApi({
          tier: selectedPackage.id,
          durationMonths,
          paymentMethod,
          accountNumber: senderPhone.trim(),
          transactionId: trxId.trim().toUpperCase()
        });

        setSubmittedMemoId(res.memoId);
        setReceiptVerifiedImmediately(false);

        if (sendWorkflowNotification) {
          sendWorkflowNotification('subscription_request', safeUserEmail, safeUserName, {
            uid: auth.currentUser.uid,
            memberId: profile?.memberId,
            type: 'subscription',
            tier: selectedPackage.id,
            amount: res.amount,
            method: paymentMethod === 'bkash' ? 'Bkash' : 'Nagad',
            accountNumber: senderPhone.trim(),
            transactionId: res.transactionId,
            memoId: res.memoId,
            subscriptionMonths: durationMonths
          }).catch(() => {});
        }

        addToast(
          'Slip Submitted for Verification',
          `Pending Clearing Desk approval. Contribution & Bronze Reserve credit once verified.`,
          'info'
        );
        setIsSuccessScreen(true);
      } catch (err: any) {
        console.error('Mobile banking subscription error:', err);
        addToast('Submission Error', err?.message || 'Failed to submit slip', 'danger');
      } finally {
        setIsSubmitting(false);
      }
      return;
    }

    if (paymentMethod === 'desk') {
      if (!cashPayerName || !cashPayerPhone) {
        addToast('Missing Details', 'Please enter payer name and contact phone.', 'warning');
        return;
      }

      setIsSubmitting(true);
      try {
        const cashTrx = `CASH-${Date.now().toString().slice(-6)}`;
        const res = await submitExternalSubscriptionSlipViaApi({
          tier: selectedPackage.id,
          durationMonths,
          paymentMethod: 'Cash',
          accountNumber: cashPayerPhone.trim(),
          transactionId: cashTrx
        });

        setSubmittedMemoId(res.memoId);
        setReceiptVerifiedImmediately(false);

        if (sendWorkflowNotification) {
          sendWorkflowNotification('subscription_request', safeUserEmail, safeUserName, {
            uid: auth.currentUser.uid,
            memberId: profile?.memberId,
            type: 'subscription',
            tier: selectedPackage.id,
            amount: res.amount,
            method: 'Cash',
            accountNumber: cashPayerPhone.trim(),
            transactionId: res.transactionId,
            memoId: res.memoId,
            subscriptionMonths: durationMonths
          }).catch(() => {});
        }

        addToast(
          'Cash Slip Registered',
          'Present your reference at Counter #2. Contribution activates upon Clearing Desk verification.',
          'info'
        );
        setIsSuccessScreen(true);
      } catch (err: any) {
        console.error('Desk cash subscription error:', err);
        addToast('Submission Error', err?.message || 'Failed to register memo', 'danger');
      } finally {
        setIsSubmitting(false);
      }
    }
  };

  // Helper to calculate total for any duration option
  const getDurationTotal = (dur: number) => {
    if (!selectedPackage || selectedPackage.id === 'bronze') return 0;
    const durOpt = DURATION_OPTIONS.find(d => d.dur === dur) || DURATION_OPTIONS[0];
    const base = selectedPackage.monthly * dur;
    const disc = Math.round(base * (durOpt.off / 100));
    return Math.max(0, base - disc + 10);
  };

  // =========================================================================
  // VIEW A: SUCCESS SCREEN / RECEIPT SLIP (From Meta AI design)
  // =========================================================================
  if (isSuccessScreen && selectedPackage) {
    const isGold = selectedPackage.id === 'gold';
    const receiptTheme = TIER_SURFACE_THEMES[selectedPackage.id];
    return (
      <div className="w-full max-w-lg md:max-w-xl mx-auto py-4 pb-24 md:pb-10 px-2 sm:px-4 text-left animate-fade-in">
        <div className="flex flex-col items-center pt-2">
          {/* Animated Green Checkmark Ring */}
          <div className="w-16 h-16 sm:w-20 sm:h-20 rounded-full bg-emerald-500/12 border border-emerald-400/35 flex items-center justify-center shadow-[0_0_36px_rgba(16,185,129,0.28),inset_0_1px_0_rgba(255,255,255,0.2)] animate-[popCheck_0.5s_ease]">
            <svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="#34d399" strokeWidth="2.5">
              <path d="M5 12l5 5l10 -10" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </div>

          <h2 className="text-[17px] sm:text-[19px] font-bold mt-4 text-center tracking-tight text-white">
            {receiptVerifiedImmediately
              ? selectedPackage.id === 'bronze'
                ? 'Bronze Charter Activated'
                : 'Verified & Contribution Recorded'
              : 'Slip Submitted to Clearing Desk'}
          </h2>
          <p className="text-[11px] sm:text-[12px] text-slate-300/80 mt-1.5 text-center leading-[1.5] max-w-[360px]">
            {receiptVerifiedImmediately ? (
              <>
                Your <strong className="text-white">{selectedPackage.name}</strong> • {durationMonths} Month{durationMonths > 1 ? 's' : ''} charter for <span className="text-white font-bold font-mono tabular-nums">৳{calculations.finalPayable.toLocaleString()} BDT</span> is verified and active.
              </>
            ) : (
              <>
                Your <strong className="text-white">{selectedPackage.name}</strong> • {durationMonths} Month{durationMonths > 1 ? 's' : ''} payment slip for <span className="text-white font-bold font-mono tabular-nums">৳{calculations.finalPayable.toLocaleString()} BDT</span> is pending Admin verification. Your contribution and reserve allocation will credit only after approval.
              </>
            )}
          </p>

          {/* Detailed Receipt Card */}
          <div
            className="mt-5 w-full rounded-[20px] p-4 sm:p-5 backdrop-blur-xl shadow-2xl space-y-2.5 text-xs relative overflow-hidden border"
            style={{
              background: receiptTheme.shellBg,
              borderColor: receiptTheme.shellBorder,
              boxShadow: '0 22px 45px -16px rgba(0, 0, 0, 0.85), inset 0 1px 0 rgba(255,255,255,0.08)'
            }}
          >
            <div className="pointer-events-none absolute top-0 inset-x-0 h-px" style={{ background: receiptTheme.shellRim }} />
            <div className="pointer-events-none absolute inset-0 opacity-40" style={{ background: receiptTheme.ambientGlow }} />

            <div className="relative z-10 flex justify-between items-center text-[11px] text-slate-400 pb-2 border-b border-white/[0.07] font-mono">
              <span>TIER</span>
              <span className="font-semibold text-white tabular-nums">
                {selectedPackage.name} • {durationMonths}mo • ৳{selectedPackage.limit.toLocaleString()} limit
              </span>
            </div>

            <div className="relative z-10 flex justify-between items-center text-[11px] text-slate-400 font-mono">
              <span>BASE RATE</span>
              <span className="font-semibold text-white tabular-nums">
                ৳{selectedPackage.monthly} × {durationMonths} = ৳{calculations.baseRateTotal}
              </span>
            </div>

            <div className="relative z-10 flex justify-between items-center text-[11px] text-slate-400 font-mono">
              <span>DISCOUNT</span>
              <span className="font-semibold text-emerald-300 tabular-nums">
                {calculations.discountAmount > 0 
                  ? `-৳${calculations.discountAmount} (${calculations.discountPercent}% OFF)` 
                  : '—'}
              </span>
            </div>

            <div className="relative z-10 flex justify-between items-center text-[11px] text-slate-400 font-mono">
              <span>LATE BUFFER</span>
              <span className="font-semibold text-amber-200 tabular-nums">
                {calculations.lateBuffer > 0 ? `+৳${calculations.lateBuffer}` : '৳0'}
              </span>
            </div>

            <div className="relative z-10 flex justify-between items-center text-[11px] text-slate-400 font-mono">
              <span>BRONZE SUPPORT ({allocationPreview.allocationPercent}%)</span>
              <span className="font-semibold text-amber-300 tabular-nums">
                ৳{allocationPreview.bronzeSupportAmount.toLocaleString()} BDT
              </span>
            </div>

            <div className="relative z-10 flex justify-between items-center text-[11px] text-slate-400 font-mono">
              <span>LENDING POOL SHARE</span>
              <span className="font-semibold text-white tabular-nums">
                ৳{allocationPreview.lendingPoolAmount.toLocaleString()} BDT
              </span>
            </div>

            <div className="relative z-10 flex justify-between items-center text-[11px] text-slate-400 font-mono">
              <span>METHOD</span>
              <span className="font-semibold text-white capitalize">
                {selectedPackage.id === 'bronze'
                  ? 'Free Tier'
                  : paymentMethod === 'bkash'
                  ? 'bKash 01713710607'
                  : paymentMethod === 'nagad'
                  ? 'Nagad 01921801100'
                  : paymentMethod === 'balance'
                  ? 'Account Balance'
                  : 'Desk Cash Counter #2'}
              </span>
            </div>

            <div className="relative z-10 flex justify-between items-center text-[11px] text-slate-400 font-mono">
              <span>STATUS</span>
              <span className={`font-semibold ${receiptVerifiedImmediately ? 'text-emerald-400' : 'text-amber-300'}`}>
                {receiptVerifiedImmediately ? 'VERIFIED' : 'PENDING ADMIN VERIFICATION'}
              </span>
            </div>

            <div className="relative z-10 h-2 ticket-divider my-1.5" />

            <div className="relative z-10 flex justify-between items-center pt-0.5">
              <span className="text-[12px] font-bold text-white tracking-wide">TOTAL PAYABLE</span>
              <span className="text-[18px] font-black text-white font-mono tabular-nums" style={{ color: isGold ? '#EAD39C' : '#34d399' }}>
                ৳{calculations.finalPayable.toLocaleString()} BDT
              </span>
            </div>
          </div>

          {/* Transparent Allocation Policy Box */}
          <div className="mt-3.5 w-full rounded-[14px] bg-emerald-950/35 border border-emerald-500/20 p-3 text-[11px] leading-[1.5] text-emerald-200/90 shadow-[inset_0_1px_0_rgba(255,255,255,0.04)]">
            <div>
              Allocation Policy: <strong className="text-white">{activePolicy.bronzeSupportAllocationPercent}%</strong> of verified contribution funds the separate <strong className="text-white">Bronze Support Reserve</strong> (free Bronze membership support) and <strong className="text-white">{activePolicy.lendingPoolAllocationPercent}%</strong> supports the Zero-Usury Lending Pool. Failed, pending, cancelled, or refunded payments do not count.
            </div>
            <div className="mt-2 text-[10px] text-white/40 font-mono">
              Ref: {submittedMemoId || `TUT-${Date.now().toString().slice(-6)}`} • Member {profile.memberId || 'Verified Member'} • {selectedPackage.id.toUpperCase()} • {durationMonths}MO
            </div>
          </div>

          {/* Action Buttons */}
          <div className="w-full space-y-2 mt-4">
            {onOpenContributions && (
              <button
                type="button"
                onClick={onOpenContributions}
                className="w-full h-[46px] rounded-[24px] bg-[#EAD39C] text-[#141106] font-bold text-[12.5px] hover:brightness-105 transition shadow-lg cursor-pointer"
              >
                View Contribution &amp; Recognition Hub →
              </button>
            )}
            <button
              type="button"
              onClick={onBack}
              className="w-full h-[46px] rounded-[24px] bg-white text-black font-bold text-[12.5px] hover:bg-white/90 transition shadow-lg cursor-pointer"
            >
              Return to Dashboard →
            </button>
            <button
              type="button"
              onClick={handleBackToCatalog}
              className="w-full h-[44px] rounded-[24px] bg-white/[0.05] border border-white/10 font-semibold text-[11.5px] text-white/70 hover:bg-white/10 transition cursor-pointer"
            >
              View Tier Packages
            </button>
          </div>
        </div>
      </div>
    );
  }

  // =========================================================================
  // VIEW B: FULL-PAGE 3-STEP FLOW (Duration -> Review -> Payment)
  // Restores all details from the design, gracefully resized!
  // =========================================================================
  if (selectedPackage) {
    const isGold = selectedPackage.id === 'gold';
    const tierTheme = TIER_SURFACE_THEMES[selectedPackage.id];

    return (
      <div
        className="w-full max-w-xl md:max-w-2xl mx-auto flex flex-col min-h-[82vh] justify-between text-left animate-fade-in rounded-[28px] overflow-hidden shadow-[0_28px_70px_-18px_rgba(0,0,0,0.88)] relative mb-16 md:mb-6 border"
        style={{
          background: tierTheme.shellBg,
          borderColor: tierTheme.shellBorder,
          boxShadow: `0 28px 70px -18px rgba(0, 0, 0, 0.9), inset 0 1px 0 rgba(255, 255, 255, 0.12)`
        }}
      >
        {/* Top Precision Metallic Chamfer Catchlight */}
        <div
          className="pointer-events-none absolute top-0 inset-x-0 h-px z-40"
          style={{ background: tierTheme.shellRim }}
        />

        {/* Ambient Corner Refraction Glow */}
        <div
          className="pointer-events-none absolute inset-0 z-0"
          style={{ background: tierTheme.ambientGlow }}
        />

        {/* Subtle Brushed Foil + Micro-Etched Security Matrix Overlay */}
        <svg
          className="pointer-events-none absolute inset-0 w-full h-full z-0"
          xmlns="http://www.w3.org/2000/svg"
          preserveAspectRatio="none"
        >
          <defs>
            <pattern id={`sub-brush-${selectedPackage.id}`} width="140" height="4" patternUnits="userSpaceOnUse" patternTransform="rotate(24)">
              <line x1="0" y1="0.8" x2="140" y2="0.8" stroke="#FFFFFF" strokeWidth="0.45" opacity="0.028" />
              <line x1="0" y1="2.4" x2="140" y2="2.4" stroke="#000000" strokeWidth="0.35" opacity="0.035" />
            </pattern>
            <pattern id={`sub-dots-${selectedPackage.id}`} width="10" height="10" patternUnits="userSpaceOnUse">
              <circle cx="2" cy="2" r="0.4" fill={tierTheme.etchColor} opacity="0.045" />
            </pattern>
          </defs>
          <rect width="100%" height="100%" fill={`url(#sub-brush-${selectedPackage.id})`} />
          <rect width="100%" height="100%" fill={`url(#sub-dots-${selectedPackage.id})`} />
        </svg>

        {/* Top Sticky Header */}
        <div className="sticky top-0 z-30 bg-[#060913]/85 backdrop-blur-2xl border-b border-white/[0.08] px-4 py-3 flex items-center justify-between gap-2 shrink-0">
          <button
            type="button"
            onClick={() => {
              if (purchaseStep === 3) setPurchaseStep(2);
              else if (purchaseStep === 2) setPurchaseStep(1);
              else handleBackToCatalog();
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white/[0.05] border border-white/10 text-xs font-semibold text-slate-200 hover:text-white hover:bg-white/10 transition cursor-pointer shadow-[inset_0_1px_0_rgba(255,255,255,0.08)] whitespace-nowrap shrink-0"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span className="text-[11px]">
              {purchaseStep === 3 ? 'Summary' : purchaseStep === 2 ? 'Duration' : 'Packages'}
            </span>
          </button>

          {/* Recessed Stepper Track */}
          <div className="flex items-center gap-1 p-1 rounded-full bg-[#04060D] border border-white/[0.07] shadow-[inset_0_2px_5px_rgba(0,0,0,0.85)]">
            {[
              { num: 1, label: 'Duration' },
              { num: 2, label: 'Review' },
              { num: 3, label: 'Payment' }
            ].map(step => (
              <button
                key={step.num}
                type="button"
                onClick={() => {
                  if (step.num < purchaseStep) setPurchaseStep(step.num as any);
                }}
                disabled={step.num > purchaseStep}
                className={`flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-mono font-bold transition-all whitespace-nowrap ${
                  purchaseStep === step.num
                    ? 'shadow-md'
                    : purchaseStep > step.num
                    ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 cursor-pointer hover:bg-emerald-500/25'
                    : 'text-slate-500 pointer-events-none'
                }`}
                style={
                  purchaseStep === step.num
                    ? {
                        background: selectedPackage.buttonGradient,
                        color: tierTheme.ctaTextColor,
                        boxShadow: `0 4px 12px ${selectedPackage.glow}, inset 0 1px 0 rgba(255,255,255,0.45)`
                      }
                    : undefined
                }
              >
                <span>{step.num}.</span>
                <span>{step.label}</span>
              </button>
            ))}
          </div>
        </div>

        {/* Scrollable Step Content Container */}
        <div ref={scrollContainerRef} className="relative z-10 p-4 sm:p-5 flex-1 overflow-y-auto space-y-4">

          {/* ===================================================================
              STEP 1: CHOOSE DURATION (Luxury Anodized Metallic Surface & Contrast)
              =================================================================== */}
          {purchaseStep === 1 && (
            <div className="space-y-4 animate-fade-in">
              <div className="pb-1 border-b border-white/[0.06]">
                <h2 className="text-[18px] sm:text-[20px] font-extrabold tracking-tight text-white">
                  Choose Duration
                </h2>
                <p className="text-[11.5px] text-slate-400 mt-0.5">
                  Smart savings for longer commitment • Cancel anytime
                </p>
              </div>

              {/* 4 Duration Cards */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {DURATION_OPTIONS.map((opt) => {
                  const isSelected = durationMonths === opt.dur;
                  const isBronze = selectedPackage.id === 'bronze';
                  const baseCost = selectedPackage.monthly * opt.dur;
                  const discountAmount = Math.round(baseCost * (opt.off / 100));
                  const fullPrice = isBronze ? 0 : baseCost + 10;
                  const total = getDurationTotal(opt.dur);

                  return (
                    <button
                      key={opt.dur}
                      type="button"
                      onClick={() => setDurationMonths(opt.dur)}
                      className={`group relative overflow-hidden w-full text-left rounded-[18px] p-4 transition-all duration-200 cursor-pointer flex items-center justify-between gap-3 border ${
                        isSelected
                          ? 'scale-[1.01]'
                          : 'border-white/[0.08] hover:border-white/20 hover:-translate-y-[1px]'
                      }`}
                      style={{
                        background: isSelected
                          ? tierTheme.selectedCardBg
                          : 'linear-gradient(155deg, rgba(16, 22, 37, 0.88) 0%, rgba(8, 12, 22, 0.96) 100%)',
                        borderColor: isSelected ? selectedPackage.accent : undefined,
                        boxShadow: isSelected
                          ? tierTheme.selectedCardShadow
                          : '0 8px 20px -12px rgba(0, 0, 0, 0.7), inset 0 1px 0 rgba(255, 255, 255, 0.05)'
                      }}
                    >
                      {/* Top Catchlight Edge on Selected Duration */}
                      {isSelected && (
                        <div
                          className="pointer-events-none absolute top-0 inset-x-0 h-[1.5px]"
                          style={{ background: tierTheme.rimHighlight }}
                        />
                      )}

                      {/* Specular Diagonal Sheen Sweep */}
                      <div
                        className="pointer-events-none absolute inset-0 transition-opacity duration-300"
                        style={{
                          opacity: isSelected ? 1 : 0.35,
                          background: isSelected
                            ? `linear-gradient(125deg, ${selectedPackage.accent}1A 0%, transparent 46%, rgba(255,255,255,0.03) 100%)`
                            : 'linear-gradient(125deg, rgba(255,255,255,0.03) 0%, transparent 45%)'
                        }}
                      />

                      <div className="relative z-10 flex items-center gap-3 min-w-0">
                        {/* Precision Machined Medallion Radio Indicator */}
                        <div
                          className={`w-6 h-6 rounded-full flex items-center justify-center shrink-0 transition-all ${
                            isSelected
                              ? 'shadow-md'
                              : 'border border-white/15 bg-[#050811] text-transparent shadow-[inset_0_2px_4px_rgba(0,0,0,0.85)] group-hover:border-white/30'
                          }`}
                          style={
                            isSelected
                              ? {
                                  background: selectedPackage.buttonGradient,
                                  color: tierTheme.ctaTextColor,
                                  boxShadow: `0 0 12px ${selectedPackage.glow}, inset 0 1px 0 rgba(255,255,255,0.6)`
                                }
                              : undefined
                          }
                        >
                          <Check className="w-3.5 h-3.5 stroke-[3]" />
                        </div>

                        {/* Deal Name, Duration, Available Discount, and Saved Amount */}
                        <div className="min-w-0">
                          <div className="flex items-baseline gap-1.5 flex-wrap">
                            <span className={`text-[14.5px] font-bold tracking-tight ${isSelected ? 'text-white' : 'text-slate-100'}`}>
                              {opt.name}
                            </span>
                            <span className={`text-[11.5px] font-mono font-medium ${isSelected ? 'text-slate-300' : 'text-slate-400'}`}>
                              ({opt.dur} {opt.dur === 1 ? 'Month' : 'Months'})
                            </span>
                          </div>

                          <div className="flex items-center gap-2 mt-1 flex-wrap">
                            <span
                              className="text-[11px] font-semibold tabular-nums"
                              style={{ color: opt.off > 0 ? (isSelected ? selectedPackage.accent : '#6EE7B7') : '#94A3B8' }}
                            >
                              {opt.off}% off
                            </span>
                            {discountAmount > 0 && (
                              <span
                                className="text-[10px] font-bold px-2 py-0.5 rounded-md font-mono tabular-nums border"
                                style={{
                                  background: isSelected ? tierTheme.badgeTint : 'rgba(16, 185, 129, 0.10)',
                                  borderColor: isSelected ? `${selectedPackage.accent}55` : 'rgba(52, 211, 153, 0.28)',
                                  color: isSelected ? selectedPackage.accent : '#6EE7B7'
                                }}
                              >
                                Save ৳{discountAmount}
                              </span>
                            )}
                          </div>
                        </div>
                      </div>

                      {/* Previous / Main Price (Cut, small) & New Balance (Bold Tabular) */}
                      <div className="relative z-10 text-right shrink-0 pl-2 border-l border-white/[0.06]">
                        {discountAmount > 0 && (
                          <div className="line-through text-slate-500 text-[11px] font-mono leading-none mb-1 tabular-nums">
                            ৳{fullPrice.toLocaleString()}
                          </div>
                        )}
                        <div
                          className="text-[18px] sm:text-[19px] font-black font-mono leading-tight tabular-nums"
                          style={{ color: isSelected && isGold ? '#F6E8C6' : '#FFFFFF' }}
                        >
                          ৳{total.toLocaleString()}
                          <span className="text-[9.5px] text-slate-400 font-semibold ml-1 tracking-wider">BDT</span>
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* ===================================================================
              STEP 2: REVIEW / INVOICE SUMMARY
              =================================================================== */}
          {purchaseStep === 2 && (
            <div className="space-y-3.5 animate-fade-in">
              <div className="pb-1 border-b border-white/[0.06]">
                <h2 className="text-[18px] sm:text-[20px] font-extrabold tracking-tight text-white">
                  Invoice Summary
                </h2>
                <p className="text-[11.5px] text-slate-400 mt-0.5">
                  Transparent allocation: {activePolicy.bronzeSupportAllocationPercent}% Bronze Support Reserve • {activePolicy.lendingPoolAllocationPercent}% Lending Pool
                </p>
              </div>

              {/* Smaller Card Size to fit other elements on screen */}
              <div className="max-w-[275px] sm:max-w-[295px] mx-auto w-full transition-transform hover:scale-[1.01]">
                <BankingTierCard
                  tier={selectedPackage.id}
                  status="active"
                  name={profile.name}
                  memberId={profile.memberId || 'TUTH-BR20 2684 91X'}
                  totalDeposit={profile.totalDeposit || 0}
                  remainingDebt={profile.remainingDebt || 0}
                  showDetailsToggle={false}
                  borrowLimit={selectedPackage.limit}
                  isPackageCard={true}
                  className="shadow-xl"
                />
              </div>

              {/* EXACT USER-REQUESTED BENGALI TEXT */}
              <div className="rounded-[14px] bg-gradient-to-r from-[#1D170C]/95 via-[#0E1322]/95 to-[#1D170C]/95 border border-[#DFC07C]/30 p-3 text-center shadow-[inset_0_1px_0_rgba(246,232,198,0.14)]">
                <p className="text-[11.5px] sm:text-[12.5px] font-bold text-[#F3DFB0] leading-relaxed font-sans">
                  "এই অর্থ  ব্যক্তিগত/প্রাতিষ্ঠানিক মুনাফা নয়,বরং শুধুমাত্র ঋণ বিতরণ কার্যেই সীমাবদ্ধ"
                </p>
              </div>

              {/* Apple-Style Billing Breakdown Card with Diagonal Rim Light */}
              <div
                className="rounded-[19px] p-[1px] shadow-xl"
                style={{ background: `linear-gradient(135deg, ${selectedPackage.accent}55 0%, rgba(255,255,255,0.08) 45%, rgba(255,255,255,0.02) 100%)` }}
              >
                <div className="rounded-[18px] bg-[#0B101D]/95 backdrop-blur-xl p-3.5 sm:p-4 space-y-2.5 shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]">
                  <div className="flex items-center justify-between pb-1.5 border-b border-white/[0.07]">
                    <span className="text-[10px] tracking-[0.16em] text-slate-400 font-semibold font-mono uppercase">
                      BILLING BREAKDOWN
                    </span>
                    <span
                      className="text-[10px] px-2.5 py-0.5 rounded-full font-mono font-semibold border"
                      style={{
                        background: tierTheme.badgeTint,
                        borderColor: `${selectedPackage.accent}35`,
                        color: selectedPackage.accent
                      }}
                    >
                      {durationMonths} Month{durationMonths > 1 ? 's' : ''} • {selectedPackage.short}
                    </span>
                  </div>

                  <div className="space-y-1.5 text-[11px]">
                    <div className="flex justify-between items-center py-0.5">
                      <div>
                        <div className="text-[12px] font-medium text-white">Base Rate</div>
                        <div className="text-[10px] text-slate-400 font-mono tabular-nums">৳{selectedPackage.monthly}/mo × {durationMonths}mo</div>
                      </div>
                      <span className="font-mono text-[12.5px] font-semibold text-white tabular-nums">
                        ৳{calculations.baseRateTotal}
                      </span>
                    </div>

                    <div className="flex justify-between items-center py-0.5">
                      <div>
                        <div className="text-[12px] font-medium flex items-center gap-1.5 text-white">
                          <span>Duration Discount</span>
                          {calculations.discountPercent > 0 && (
                            <span className="text-[9px] px-1.5 py-0.5 rounded-md bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 font-bold font-mono">
                              {calculations.discountPercent}% OFF
                            </span>
                          )}
                        </div>
                        <div className="text-[10px] text-slate-400 tabular-nums">
                          {calculations.discountPercent > 0 
                            ? `You save ৳${calculations.discountAmount}` 
                            : 'No discount for 1 month'}
                        </div>
                      </div>
                      <span className={`font-mono text-[12.5px] font-semibold tabular-nums ${calculations.discountAmount > 0 ? 'text-emerald-300' : 'text-slate-500'}`}>
                        {calculations.discountAmount > 0 ? `-৳${calculations.discountAmount}` : '—'}
                      </span>
                    </div>

                    <div className="flex justify-between items-center py-0.5">
                      <div>
                        <div className="text-[12px] font-medium text-white">Late Renewal Buffer</div>
                        <div className="text-[10px] text-slate-400">Refundable if renewed on time</div>
                      </div>
                      <span className="font-mono text-[12.5px] font-semibold text-amber-200 tabular-nums">
                        {calculations.lateBuffer > 0 ? `+৳${calculations.lateBuffer}` : '৳0'}
                      </span>
                    </div>

                    <div className="h-px bg-white/[0.07] my-1.5" />

                    <div className="rounded-xl bg-[#070B14] border border-white/[0.06] p-2.5 space-y-1 text-[10.5px]">
                      <div className="flex justify-between items-center">
                        <span className="text-amber-300/90 font-mono">
                          Bronze Support Reserve ({allocationPreview.allocationPercent}%)
                        </span>
                        <span className="font-mono font-bold text-amber-300 tabular-nums">
                          ৳{allocationPreview.bronzeSupportAmount.toLocaleString()}
                        </span>
                      </div>
                      <div className="flex justify-between items-center">
                        <span className="text-slate-400 font-mono">
                          Zero-Usury Lending Pool ({activePolicy.lendingPoolAllocationPercent}% + Buffer)
                        </span>
                        <span className="font-mono text-slate-200 tabular-nums">
                          ৳{allocationPreview.lendingPoolAmount.toLocaleString()}
                        </span>
                      </div>
                      <p className="text-[9.5px] text-slate-400/80 pt-0.5">
                        Verified paid fees only ({activePolicy.lateBufferIncludedInContribution ? 'Late buffer included' : 'Late buffer excluded from contribution base'}).
                      </p>
                    </div>

                    {/* Recessed Total Bay */}
                    <div className="rounded-[12px] bg-[#050811] border border-white/[0.08] p-3 flex items-center justify-between mt-1.5 shadow-[inset_0_2px_6px_rgba(0,0,0,0.7)]">
                      <div>
                        <div className="text-[10px] font-bold tracking-wider text-slate-200 uppercase">
                          TOTAL PAYABLE
                        </div>
                        <div className="text-[10px] font-mono text-slate-400 mt-0.5">
                          {selectedPackage.name} • {durationMonths}mo • BDT
                        </div>
                      </div>
                      <div className="text-right">
                        <div className="text-[19px] font-black tracking-tight font-mono tabular-nums" style={{ color: isGold ? '#EAD39C' : '#fff' }}>
                          ৳{calculations.finalPayable.toLocaleString()}
                        </div>
                        <div className="text-[8.5px] tracking-[0.16em] text-slate-500 font-mono -mt-0.5 uppercase">
                          BDT
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              {/* Terms and Conditions Agreement System */}
              <div className="rounded-[16px] bg-[#0B111F]/90 border border-white/[0.09] p-3.5 flex gap-3 items-start shadow-[inset_0_1px_0_rgba(255,255,255,0.05)]">
                <button
                  type="button"
                  onClick={() => setTermsAgreed(!termsAgreed)}
                  className={`w-5 h-5 rounded-md border flex items-center justify-center shrink-0 mt-0.5 transition-all cursor-pointer ${
                    termsAgreed 
                      ? 'border-transparent shadow-sm' 
                      : 'border-white/30 bg-[#050811] hover:border-white/50'
                  }`}
                  style={
                    termsAgreed
                      ? { background: selectedPackage.buttonGradient, color: tierTheme.ctaTextColor }
                      : undefined
                  }
                >
                  {termsAgreed && <Check className="w-3.5 h-3.5 stroke-[3]" />}
                </button>

                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between flex-wrap gap-1">
                    <label 
                      onClick={() => setTermsAgreed(!termsAgreed)}
                      className="text-[12px] font-bold text-white cursor-pointer select-none"
                    >
                      I agree to all Terms and Conditions
                    </label>
                    <span className="text-[8.5px] px-2 py-0.5 rounded-md bg-emerald-500/15 text-emerald-300 border border-emerald-500/25 font-bold uppercase font-mono">
                      REQUIRED
                    </span>
                  </div>
                  <p className="text-[10px] leading-[1.45] text-slate-400 mt-0.5">
                    Proceeds split transparently between the Bronze Support Reserve ({activePolicy.bronzeSupportAllocationPercent}%) and the Zero-Usury Lending Pool ({activePolicy.lendingPoolAllocationPercent}%). Only verified payments count as contributions.
                  </p>
                  
                  {/* Option to see all terms and conditions */}
                  <div className="mt-1.5">
                    <button
                      type="button"
                      onClick={() => setShowTermsModal(true)}
                      className="inline-flex items-center gap-1 text-[11px] font-semibold hover:underline underline-offset-2 transition-colors cursor-pointer"
                      style={{ color: selectedPackage.accent }}
                    >
                      <FileText className="w-3 h-3" />
                      <span>View all Terms and Conditions</span>
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* ===================================================================
              STEP 3: SECURE PAYMENT
              =================================================================== */}
          {purchaseStep === 3 && (
            <div className="space-y-3.5 animate-fade-in">
              <div className="pb-1 border-b border-white/[0.06]">
                <h2 className="text-[18px] sm:text-[20px] font-extrabold tracking-tight text-white">
                  Secure Payment
                </h2>
                <p className="text-[11.5px] text-slate-400 mt-0.5">
                  Transfer exactly <span className="text-white font-bold font-mono tabular-nums">৳{calculations.finalPayable.toLocaleString()} BDT</span> • Verified in &lt;60 min
                </p>
              </div>

              {/* 4 Gateway Buttons (Balance, bKash, Nagad, Desk Cash) */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {/* Account Balance Option */}
                <button
                  type="button"
                  onClick={() => setPaymentMethod('balance')}
                  className={`relative overflow-hidden w-full text-left rounded-[18px] p-3.5 transition-all cursor-pointer border ${
                    paymentMethod === 'balance' 
                      ? 'border-emerald-400/80 shadow-[0_10px_26px_-8px_rgba(16,185,129,0.38),inset_0_1px_0_rgba(167,243,208,0.28)] scale-[1.01]' 
                      : 'border-white/[0.08] hover:border-white/20 hover:-translate-y-[1px]'
                  }`}
                  style={{
                    background: paymentMethod === 'balance'
                      ? 'linear-gradient(142deg, #0D2620 0%, #0A1816 55%, #070B13 100%)'
                      : 'linear-gradient(155deg, rgba(16, 22, 37, 0.88) 0%, rgba(8, 12, 22, 0.96) 100%)'
                  }}
                >
                  <div className="flex items-center gap-3">
                    <div className="w-9 h-9 rounded-xl bg-[#070B14] border border-white/10 flex items-center justify-center text-sm text-emerald-400 font-bold shrink-0 shadow-[inset_0_1px_2px_rgba(0,0,0,0.8)]">
                      ◫
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-[13px] font-bold text-white">Account Balance</span>
                        {!canPayWithBalance && calculations.finalPayable > 0 && (
                          <span className="text-[9px] px-1.5 py-0.5 rounded-md bg-rose-500/20 text-rose-300 border border-rose-500/30 font-bold font-mono">
                            INSUFFICIENT
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-slate-300 font-mono mt-0.5 font-medium tabular-nums">
                        Available: ৳{(profile.totalDeposit || 0).toLocaleString()} • Required: ৳{calculations.finalPayable.toLocaleString()}
                      </div>
                    </div>
                    <div className={`w-5 h-5 rounded-full border flex items-center justify-center transition-all shrink-0 ${
                      paymentMethod === 'balance' ? 'border-emerald-400 bg-emerald-400 text-black shadow-[0_0_10px_rgba(52,211,153,0.5)]' : 'border-white/15 bg-[#050811] text-transparent shadow-[inset_0_1px_3px_rgba(0,0,0,0.8)]'
                    }`}>
                      <Check className="w-3 h-3 stroke-[3]" />
                    </div>
                  </div>
                </button>

                {/* bKash Send Money Option */}
                <button
                  type="button"
                  onClick={() => setPaymentMethod('bkash')}
                  className={`relative overflow-hidden w-full text-left rounded-[18px] p-3.5 transition-all cursor-pointer border ${
                    paymentMethod === 'bkash' 
                      ? 'border-[#E2136E]/90 shadow-[0_10px_26px_-8px_rgba(226,19,110,0.42),inset_0_1px_0_rgba(255,133,184,0.28)] scale-[1.01]' 
                      : 'border-white/[0.08] hover:border-white/20 hover:-translate-y-[1px]'
                  }`}
                  style={{
                    background: paymentMethod === 'bkash'
                      ? 'linear-gradient(142deg, #280D1C 0%, #170B14 55%, #090A13 100%)'
                      : 'linear-gradient(155deg, rgba(16, 22, 37, 0.88) 0%, rgba(8, 12, 22, 0.96) 100%)'
                  }}
                >
                  <div className="flex items-center gap-3">
                    <BkashLogo size="md" />
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-[13px] font-bold text-white">bKash</span>
                        <span className="text-[9px] px-1.5 py-0.5 rounded-md bg-[#E2136E] text-white font-bold font-mono">
                          OFFICIAL
                        </span>
                      </div>
                      <div className="text-[11px] text-[#FF85B8] font-bold mt-0.5">
                        Send Money
                      </div>
                      <div className="text-[11px] text-slate-300 font-mono font-medium tabular-nums">
                        01713710607 • Personal
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <div 
                        onClick={(e) => { e.stopPropagation(); handleCopy('01713710607'); }}
                        className="w-7 h-7 rounded-lg bg-[#080C17] hover:bg-slate-800 flex items-center justify-center text-xs text-white cursor-pointer transition shadow-sm border border-white/15"
                        title="Copy Number"
                      >
                        {copiedText === '01713710607' ? '✓' : <Copy className="w-3.5 h-3.5" />}
                      </div>
                      <div className={`w-5 h-5 rounded-full border flex items-center justify-center transition-all shrink-0 ${
                        paymentMethod === 'bkash' ? 'border-[#FF6BA8] bg-[#E2136E] text-white shadow-[0_0_10px_rgba(226,19,110,0.5)]' : 'border-white/15 bg-[#050811] text-transparent shadow-[inset_0_1px_3px_rgba(0,0,0,0.8)]'
                      }`}>
                        <Check className="w-3 h-3 stroke-[3]" />
                      </div>
                    </div>
                  </div>
                </button>

                {/* Nagad Send Money Option */}
                <button
                  type="button"
                  onClick={() => setPaymentMethod('nagad')}
                  className={`relative overflow-hidden w-full text-left rounded-[18px] p-3.5 transition-all cursor-pointer border ${
                    paymentMethod === 'nagad' 
                      ? 'border-[#F6921E]/90 shadow-[0_10px_26px_-8px_rgba(246,146,30,0.42),inset_0_1px_0_rgba(255,184,107,0.28)] scale-[1.01]' 
                      : 'border-white/[0.08] hover:border-white/20 hover:-translate-y-[1px]'
                  }`}
                  style={{
                    background: paymentMethod === 'nagad'
                      ? 'linear-gradient(142deg, #29180B 0%, #19110A 55%, #090B13 100%)'
                      : 'linear-gradient(155deg, rgba(16, 22, 37, 0.88) 0%, rgba(8, 12, 22, 0.96) 100%)'
                  }}
                >
                  <div className="flex items-center gap-3">
                    <NagadLogo size="md" />
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-[13px] font-bold text-white">Nagad</span>
                        <span className="text-[9px] px-1.5 py-0.5 rounded-md bg-[#F6921E] text-black font-bold font-mono">
                          OFFICIAL
                        </span>
                      </div>
                      <div className="text-[11px] text-[#FFA84B] font-bold mt-0.5">
                        Send Money
                      </div>
                      <div className="text-[11px] text-slate-300 font-mono font-medium tabular-nums">
                        01921801100 • Personal
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <div 
                        onClick={(e) => { e.stopPropagation(); handleCopy('01921801100'); }}
                        className="w-7 h-7 rounded-lg bg-[#080C17] hover:bg-slate-800 flex items-center justify-center text-xs text-white cursor-pointer transition shadow-sm border border-white/15"
                        title="Copy Number"
                      >
                        {copiedText === '01921801100' ? '✓' : <Copy className="w-3.5 h-3.5" />}
                      </div>
                      <div className={`w-5 h-5 rounded-full border flex items-center justify-center transition-all shrink-0 ${
                        paymentMethod === 'nagad' ? 'border-[#FFB86B] bg-[#F6921E] text-black shadow-[0_0_10px_rgba(246,146,30,0.5)]' : 'border-white/15 bg-[#050811] text-transparent shadow-[inset_0_1px_3px_rgba(0,0,0,0.8)]'
                      }`}>
                        <Check className="w-3 h-3 stroke-[3]" />
                      </div>
                    </div>
                  </div>
                </button>

                {/* Desk Cash Option */}
                <button
                  type="button"
                  onClick={() => setPaymentMethod('desk')}
                  className={`relative overflow-hidden w-full text-left rounded-[18px] p-3.5 transition-all cursor-pointer border ${
                    paymentMethod === 'desk' 
                      ? 'border-blue-400/90 shadow-[0_10px_26px_-8px_rgba(59,130,246,0.42),inset_0_1px_0_rgba(147,197,253,0.28)] scale-[1.01]' 
                      : 'border-white/[0.08] hover:border-white/20 hover:-translate-y-[1px]'
                  }`}
                  style={{
                    background: paymentMethod === 'desk'
                      ? 'linear-gradient(142deg, #0D1C36 0%, #0A1324 55%, #070B14 100%)'
                      : 'linear-gradient(155deg, rgba(16, 22, 37, 0.88) 0%, rgba(8, 12, 22, 0.96) 100%)'
                  }}
                >
                  <div className="flex items-center gap-3">
                    <div className="w-9 h-9 rounded-xl bg-[#070B14] border border-blue-400/30 flex items-center justify-center text-base shrink-0 shadow-[inset_0_1px_2px_rgba(0,0,0,0.8)]">
                      🏦
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-[13px] font-bold text-white">Desk Cash</span>
                        <span className="text-[9px] px-1.5 py-0.5 rounded-md bg-blue-500/20 text-blue-300 border border-blue-500/30 font-bold font-mono">
                          BRANCH
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-300 mt-0.5 font-medium">
                        Counter #2 • 10AM-6PM • Head Office
                      </div>
                    </div>
                    <div className={`w-5 h-5 rounded-full border flex items-center justify-center transition-all shrink-0 ${
                      paymentMethod === 'desk' ? 'border-blue-400 bg-blue-400 text-black shadow-[0_0_10px_rgba(96,165,250,0.5)]' : 'border-white/15 bg-[#050811] text-transparent shadow-[inset_0_1px_3px_rgba(0,0,0,0.8)]'
                    }`}>
                      <Check className="w-3 h-3 stroke-[3]" />
                    </div>
                  </div>
                </button>
              </div>

              {/* Dynamic Details Box for Selected Gateway */}
              <div className="rounded-[20px] bg-[#070B14]/95 border border-white/[0.09] p-4 shadow-[inset_0_1px_0_rgba(255,255,255,0.06)] space-y-3">
                {/* Balance View */}
                {paymentMethod === 'balance' && (
                  <div className="text-center py-2 space-y-2">
                    {!canPayWithBalance && calculations.finalPayable > 0 ? (
                      <>
                        <div className="w-9 h-9 rounded-full bg-rose-500/20 border border-rose-500/30 mx-auto flex items-center justify-center text-rose-300 font-bold text-sm">
                          !
                        </div>
                        <div className="text-sm font-bold text-white">Insufficient Balance</div>
                        <p className="text-xs text-slate-300 max-w-xs mx-auto leading-relaxed">
                          Your deposit balance is <span className="text-white font-bold font-mono">৳{(profile.totalDeposit || 0).toLocaleString()} BDT</span>, but <span className="text-white font-bold font-mono">৳{calculations.finalPayable.toLocaleString()} BDT</span> is required. Please choose bKash or Nagad above.
                        </p>
                      </>
                    ) : (
                      <>
                        <div className="w-9 h-9 rounded-full bg-emerald-500/20 border border-emerald-500/30 mx-auto flex items-center justify-center text-emerald-300 text-sm">
                          ✓
                        </div>
                        <div className="text-sm font-bold text-white">Ready for Instant Deduction</div>
                        <p className="text-xs text-slate-300">
                          <span className="text-emerald-400 font-bold font-mono">৳{calculations.finalPayable.toLocaleString()} BDT</span> will be deducted from your available ৳{(profile.totalDeposit || 0).toLocaleString()} deposit.
                        </p>
                      </>
                    )}
                  </div>
                )}

                {/* bKash or Nagad View */}
                {(paymentMethod === 'bkash' || paymentMethod === 'nagad') && (
                  <div className="space-y-3">
                    {/* Transfer Callout */}
                    <div className={`rounded-xl border p-3 flex items-center justify-between ${
                      paymentMethod === 'bkash' 
                        ? 'bg-gradient-to-r from-pink-950/50 to-slate-950/80 border-pink-500/35' 
                        : 'bg-gradient-to-r from-amber-950/50 to-slate-950/80 border-amber-500/35'
                    }`}>
                      <div>
                        <div className="text-[10px] tracking-wider font-bold text-slate-300 uppercase font-mono">
                          TRANSFER EXACTLY
                        </div>
                        <div className="text-lg sm:text-xl font-black font-mono mt-0.5 tabular-nums" style={{ color: paymentMethod === 'bkash' ? '#FF6BA8' : '#FFB86B' }}>
                          ৳{calculations.finalPayable.toLocaleString()} BDT
                        </div>
                        <div className="text-[11.5px] text-slate-200 font-medium">
                          to {paymentMethod === 'bkash' ? '01713710607' : '01921801100'} via Send Money
                        </div>
                      </div>
                      <div className="text-xl text-white/80 font-bold">↗</div>
                    </div>

                    {/* Official Account Box */}
                    <div className="rounded-xl bg-[#04060D] border border-white/[0.08] p-3 flex items-center gap-3 shadow-[inset_0_1px_3px_rgba(0,0,0,0.7)]">
                      {paymentMethod === 'bkash' ? <BkashLogo size="sm" /> : <NagadLogo size="sm" />}
                      <div className="flex-1 min-w-0">
                        <div className="text-[14px] font-bold font-mono text-white tracking-wide tabular-nums">
                          {paymentMethod === 'bkash' ? '01713710607' : '01921801100'}
                        </div>
                        <div className="text-[11px] text-slate-400 font-medium">
                          Official {paymentMethod === 'bkash' ? 'bKash' : 'Nagad'} Personal • Send Money
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleCopy(paymentMethod === 'bkash' ? '01713710607' : '01921801100')}
                        className="h-8 px-3.5 rounded-lg bg-white text-black text-xs font-bold hover:bg-slate-200 transition cursor-pointer shadow-sm"
                      >
                        {copiedText ? 'Copied!' : 'Copy'}
                      </button>
                    </div>

                    {/* Inputs */}
                    <div className="space-y-2.5 pt-1">
                      <div>
                        <label className="text-[11px] tracking-wider font-bold text-slate-200 mb-1.5 block uppercase font-mono">
                          SENDER MOBILE NUMBER
                        </label>
                        <div className="relative">
                          <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs font-bold font-mono text-slate-300 border-r border-white/10 pr-2">
                            🇧🇩 +88
                          </span>
                          <input
                            type="text"
                            value={senderPhone}
                            onChange={(e) => setSenderPhone(e.target.value)}
                            placeholder="01700000000"
                            inputMode="numeric"
                            className="w-full h-[42px] rounded-xl bg-[#04060D] border border-white/15 pl-[74px] pr-3 text-sm font-mono text-white placeholder:text-slate-500 focus:outline-none focus:border-[#EAD39C]/70 transition-all shadow-[inset_0_2px_4px_rgba(0,0,0,0.6)]"
                          />
                        </div>
                      </div>

                      <div>
                        <label className="text-[11px] tracking-wider font-bold text-slate-200 mb-1.5 block uppercase font-mono">
                          TRANSACTION ID (TRXID)
                        </label>
                        <input
                          type="text"
                          value={trxId}
                          onChange={(e) => setTrxId(e.target.value.toUpperCase())}
                          placeholder={paymentMethod === 'bkash' ? 'E.G. BL99Y72AQ' : 'E.G. NG9A2K...'}
                          className="w-full h-[42px] rounded-xl bg-[#04060D] border border-white/15 px-3 text-sm font-mono text-white placeholder:text-slate-500 focus:outline-none focus:border-[#EAD39C]/70 uppercase transition-all shadow-[inset_0_2px_4px_rgba(0,0,0,0.6)]"
                        />
                        <div className="text-[11px] font-mono text-slate-400 mt-1 font-medium">
                          Format: 8-10 chars • Example {paymentMethod === 'bkash' ? 'BL99…' : 'NG…'} • Case insensitive
                        </div>
                      </div>
                    </div>
                  </div>
                )}

                {/* Desk Cash View */}
                {paymentMethod === 'desk' && (
                  <div className="space-y-3">
                    <div className="rounded-xl bg-blue-950/40 border border-blue-500/40 p-3.5 space-y-1.5">
                      <div className="text-sm font-bold text-white tracking-wide">
                        Visit T.U.T. Clearing Desk
                      </div>
                      <div className="text-xs text-slate-200 leading-relaxed">
                        Head Office Cashier <span className="text-white font-bold">Counter #2</span> (10AM - 6PM)<br />
                        Present Member ID: <span className="font-mono text-white font-bold">{profile.memberId || 'TUTH-BR20 2684 91X'}</span><br />
                        Deposit <span className="text-emerald-400 font-bold font-mono">৳{calculations.finalPayable.toLocaleString()} BDT</span> for {selectedPackage.name} × {durationMonths}mo
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <div>
                        <label className="text-[11px] tracking-wider font-bold text-slate-200 mb-1.5 block uppercase font-mono">
                          PAYER NAME
                        </label>
                        <input
                          type="text"
                          value={cashPayerName}
                          onChange={(e) => setCashPayerName(e.target.value)}
                          placeholder="Full Name"
                          className="w-full h-[40px] rounded-xl bg-[#04060D] border border-white/15 px-3 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-[#EAD39C]/70 font-medium shadow-[inset_0_2px_4px_rgba(0,0,0,0.6)]"
                        />
                      </div>
                      <div>
                        <label className="text-[11px] tracking-wider font-bold text-slate-200 mb-1.5 block uppercase font-mono">
                          PAYER PHONE
                        </label>
                        <div className="relative">
                          <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs font-bold font-mono text-slate-300 border-r border-white/10 pr-2">
                            🇧🇩 +88
                          </span>
                          <input
                            type="text"
                            value={cashPayerPhone}
                            onChange={(e) => setCashPayerPhone(e.target.value)}
                            placeholder="01700000000"
                            inputMode="numeric"
                            className="w-full h-[40px] rounded-xl bg-[#04060D] border border-white/15 pl-[74px] pr-3 text-sm font-mono text-white placeholder:text-slate-500 focus:outline-none focus:border-[#EAD39C]/70 shadow-[inset_0_2px_4px_rgba(0,0,0,0.6)]"
                          />
                        </div>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

        </div>

        {/* ===================================================================
            STICKY BOTTOM ACTION BAR (Recessed Obsidian Glass + Metallic CTA)
            =================================================================== */}
        <div className="shrink-0 bg-[#050811]/95 backdrop-blur-2xl border-t border-white/[0.08] px-4 py-3.5 space-y-2.5 z-20 shadow-[inset_0_1px_0_rgba(255,255,255,0.05)]">
          {/* STEP 1 BUTTON */}
          {purchaseStep === 1 && (
            <>
              <div className="flex items-center justify-between px-1">
                <span className="text-[11px] font-bold text-slate-400 font-mono tracking-wider uppercase">
                  TOTAL PAYABLE
                </span>
                <span className="text-[18px] font-black font-mono text-white tabular-nums" style={{ color: isGold ? '#EAD39C' : '#fff' }}>
                  ৳{calculations.finalPayable.toLocaleString()} BDT
                </span>
              </div>
              <button
                type="button"
                onClick={() => setPurchaseStep(2)}
                className="w-full h-[50px] rounded-[25px] font-bold text-[13px] tracking-wide flex items-center justify-center gap-2 transition hover:brightness-105 hover:scale-[1.008] active:scale-[0.99] cursor-pointer"
                style={{
                  background: selectedPackage.buttonGradient,
                  color: tierTheme.ctaTextColor,
                  boxShadow: `0 10px 26px -6px ${selectedPackage.glow}, inset 0 1px 0 rgba(255,255,255,0.55)`
                }}
              >
                <span>Continue to Summary →</span>
                <span className="text-[10.5px] px-2 py-0.5 rounded-full bg-black/15 font-mono tabular-nums">
                  ৳{calculations.finalPayable.toLocaleString()}
                </span>
              </button>
            </>
          )}

          {/* STEP 2 BUTTONS */}
          {purchaseStep === 2 && (
            <>
              <div className="flex items-center justify-between px-1">
                <span className="text-[11px] font-bold text-slate-400 font-mono tracking-wider uppercase">
                  TOTAL PAYABLE
                </span>
                <span className="text-[18px] font-black font-mono text-white tabular-nums" style={{ color: isGold ? '#EAD39C' : '#fff' }}>
                  ৳{calculations.finalPayable.toLocaleString()} BDT
                </span>
              </div>
              <div className="flex gap-2.5">
                <button
                  type="button"
                  onClick={() => setPurchaseStep(1)}
                  className="flex-1 h-[50px] rounded-[25px] bg-white/[0.05] border border-white/10 font-semibold text-[12px] text-slate-200 hover:text-white hover:bg-white/10 transition cursor-pointer shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]"
                >
                  ← Duration
                </button>
                <button
                  type="button"
                  onClick={() => setPurchaseStep(3)}
                  disabled={selectedPackage.id !== 'bronze' && !termsAgreed}
                  className="flex-[1.6] h-[50px] rounded-[25px] font-bold text-[12.5px] tracking-wide flex items-center justify-center gap-1.5 transition hover:brightness-105 hover:scale-[1.008] active:scale-[0.99] disabled:opacity-40 disabled:pointer-events-none cursor-pointer"
                  style={{
                    background: selectedPackage.buttonGradient,
                    color: tierTheme.ctaTextColor,
                    boxShadow: `0 10px 26px -6px ${selectedPackage.glow}, inset 0 1px 0 rgba(255,255,255,0.55)`
                  }}
                >
                  <span>Continue to Pay ৳{calculations.finalPayable.toLocaleString()} →</span>
                </button>
              </div>
            </>
          )}

          {/* STEP 3 BUTTONS */}
          {purchaseStep === 3 && (
            <>
              <div className="flex items-center justify-between px-1">
                <span className="text-[11px] font-bold text-slate-400 font-mono tracking-wider uppercase">
                  TOTAL PAYABLE
                </span>
                <span className="text-[18px] font-black font-mono text-white tabular-nums" style={{ color: isGold ? '#EAD39C' : '#fff' }}>
                  ৳{calculations.finalPayable.toLocaleString()} BDT
                </span>
              </div>

              <button
                type="button"
                disabled={isSubmitting || (paymentMethod === 'balance' && !canPayWithBalance && calculations.finalPayable > 0)}
                onClick={handleConfirmAndPay}
                className="w-full h-[50px] rounded-[25px] font-bold text-[12.5px] tracking-wide flex items-center justify-center gap-2 hover:brightness-105 hover:scale-[1.008] active:scale-[0.99] transition disabled:opacity-40 disabled:pointer-events-none cursor-pointer"
                style={{
                  background: paymentMethod === 'bkash' 
                    ? 'linear-gradient(135deg, #E2136E, #FF4D8D)' 
                    : paymentMethod === 'nagad' 
                    ? 'linear-gradient(135deg, #F6921E, #FFB86B)' 
                    : paymentMethod === 'desk' 
                    ? 'linear-gradient(135deg, #3B82F6, #60A5FA)' 
                    : 'linear-gradient(135deg, #10B981, #059669)',
                  color: paymentMethod === 'nagad' ? '#111' : '#fff',
                  boxShadow: paymentMethod === 'bkash' 
                    ? '0 10px 26px -6px rgba(226,19,110,0.45), inset 0 1px 0 rgba(255,255,255,0.35)' 
                    : paymentMethod === 'nagad' 
                    ? '0 10px 26px -6px rgba(246,146,30,0.45), inset 0 1px 0 rgba(255,255,255,0.45)' 
                    : paymentMethod === 'desk' 
                    ? '0 10px 26px -6px rgba(59,130,246,0.45), inset 0 1px 0 rgba(255,255,255,0.35)' 
                    : '0 10px 26px -6px rgba(16,185,129,0.45), inset 0 1px 0 rgba(255,255,255,0.35)'
                }}
              >
                <span>🔒</span>
                <span>
                  {isSubmitting 
                    ? 'Processing...' 
                    : paymentMethod === 'desk' 
                    ? `SUBMIT CASH DEPOSIT • ৳${calculations.finalPayable.toLocaleString()} BDT`
                    : paymentMethod === 'balance'
                    ? `Confirm & Deduct ৳${calculations.finalPayable.toLocaleString()} BDT`
                    : `Confirm & Pay ৳${calculations.finalPayable.toLocaleString()} BDT`
                  }
                </span>
              </button>

              {paymentMethod === 'balance' && !canPayWithBalance && calculations.finalPayable > 0 && (
                <div className="text-center text-[10.5px] font-medium text-red-300">
                  Your balance is ৳{(profile.totalDeposit || 0).toLocaleString()}, required ৳{calculations.finalPayable.toLocaleString()}. Choose bKash/Nagad
                </div>
              )}

              <div className="flex justify-center gap-2.5 text-[9px] font-mono text-white/30">
                <span>🔒 SSL Secured</span>
                <span>•</span>
                <span>Sharia 0%</span>
                <span>•</span>
                <span>BDT • TUTH-BR20</span>
              </div>
            </>
          )}
        </div>

        {/* Terms & Conditions Modal */}
        <AnimatePresence>
          {showTermsModal && (
            <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-md animate-fade-in">
              <motion.div
                initial={{ opacity: 0, scale: 0.95, y: 10 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.95, y: 10 }}
                className="relative w-full max-w-lg bg-slate-900 border border-slate-700 rounded-2xl p-5 sm:p-6 shadow-2xl max-h-[85vh] flex flex-col text-left text-white"
              >
                {/* Modal Header */}
                <div className="flex items-center justify-between pb-3 border-b border-white/10 shrink-0">
                  <div className="flex items-center gap-2">
                    <div className="w-8 h-8 rounded-lg bg-blue-500/20 border border-blue-500/30 flex items-center justify-center text-blue-400">
                      <ShieldCheck className="w-4 h-4" />
                    </div>
                    <div>
                      <h3 className="text-sm sm:text-base font-bold text-white">Terms & Conditions</h3>
                      <p className="text-[10px] text-slate-400 font-mono">T.U.T. Mutual Zero-Usury Lending Charter</p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowTermsModal(false)}
                    className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center text-slate-300 hover:text-white transition cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                {/* Modal Scrollable Body */}
                <div className="overflow-y-auto py-4 space-y-3.5 text-xs text-slate-300 pr-1 leading-relaxed">
                  <div className="rounded-xl bg-amber-500/10 border border-amber-500/30 p-3">
                    <p className="text-[11px] font-bold text-amber-200">
                      "এই অর্থ  ব্যক্তিগত/প্রাতিষ্ঠানিক মুনাফা নয়,বরং শুধুমাত্র ঋণ বিতরণ কার্যেই সীমাবদ্ধ"
                    </p>
                  </div>

                  <div className="space-y-1">
                    <h4 className="font-bold text-white text-[12px] flex items-center gap-1.5">
                      <span className="text-emerald-400">1.</span> Mutual Zero-Usury Reserve
                    </h4>
                    <p className="text-[11px] text-slate-300">
                      100% of all subscription fees are pooled directly into the collective reserve. The fund is governed strictly under zero-interest principles; no commercial interest or hidden fees are ever charged.
                    </p>
                  </div>

                  <div className="space-y-1">
                    <h4 className="font-bold text-white text-[12px] flex items-center gap-1.5">
                      <span className="text-emerald-400">2.</span> Non-Commercial & No Private Dividends
                    </h4>
                    <p className="text-[11px] text-slate-300">
                      The reserve operates without private equity dividends or shareholder distributions. All liquidity is permanently locked for disbursement to verified members in need.
                    </p>
                  </div>

                  <div className="space-y-1">
                    <h4 className="font-bold text-white text-[12px] flex items-center gap-1.5">
                      <span className="text-emerald-400">3.</span> Repayment Discipline & Buffer Policy
                    </h4>
                    <p className="text-[11px] text-slate-300">
                      Borrowers are expected to maintain strict financial discipline and honor scheduled repayments. The late renewal buffer protects the fund and is credited back towards future tier renewals upon timely compliance.
                    </p>
                  </div>

                  <div className="space-y-1">
                    <h4 className="font-bold text-white text-[12px] flex items-center gap-1.5">
                      <span className="text-emerald-400">4.</span> Institutional Verification
                    </h4>
                    <p className="text-[11px] text-slate-300">
                      All transactions via bKash, Nagad, or Cash Desk are verified by the T.U.T. Clearing Desk. Providing invalid transaction IDs or false credentials may lead to suspension.
                    </p>
                  </div>
                </div>

                {/* Modal Footer */}
                <div className="pt-3 border-t border-white/10 flex items-center justify-end gap-2.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => setShowTermsModal(false)}
                    className="px-4 py-2 rounded-xl bg-white/10 hover:bg-white/15 text-slate-300 hover:text-white font-medium text-xs transition cursor-pointer"
                  >
                    Close
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setTermsAgreed(true);
                      setShowTermsModal(false);
                    }}
                    className="px-5 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-black font-bold text-xs transition cursor-pointer shadow-md"
                  >
                    I Agree to Terms
                  </button>
                </div>
              </motion.div>
            </div>
          )}
        </AnimatePresence>

      </div>
    );
  }

  // =========================================================================
  // VIEW C: MAIN TIER CATALOG
  // - Starts directly from SELECT LENDING TIER (Upper card removed)
  // - Cards only contain the 3 items (T.U.T logo/name, Tier name, Borrow limit)
  // - Clicking opens full page
  // =========================================================================
  return (
    <div className="w-full max-w-[1440px] mx-auto space-y-6 text-left animate-fade-in pb-24 md:pb-14">
      
      {/* Top Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-white/10">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-slate-900 border border-white/10 text-xs font-bold text-slate-300 hover:text-white hover:bg-slate-800 transition-all cursor-pointer shadow-sm whitespace-nowrap shrink-0"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Back to Dashboard</span>
        </button>

        <div className="flex items-center gap-2 text-xs">
          <span className="text-slate-400 font-medium">Current Plan</span>
          <span aria-hidden="true" className="text-slate-600">·</span>
          <span className="font-semibold text-[#EAD39C] capitalize">
            {profile.subscriptionTier || 'Bronze'}
          </span>
        </div>
      </div>

      {/* CATALOG HEADER */}
      <div className="text-center max-w-lg mx-auto pt-2">
        <h1 className="text-2xl sm:text-3xl font-black text-white tracking-tight">
          Membership &amp; Card Tiers
        </h1>
      </div>

      {/* 3 TIER PACKAGES GRID */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 lg:gap-6 pt-2">
        {TIER_CATALOG.map((tierItem) => {
          const isCurrent = (profile.subscriptionTier || 'bronze').toLowerCase() === tierItem.id;
          const isGold = tierItem.id === 'gold';
          const cardTheme = TIER_SURFACE_THEMES[tierItem.id];

          return (
            <div
              key={tierItem.id}
              className={`rounded-3xl p-4 sm:p-5 flex flex-col justify-between transition-all duration-300 relative overflow-hidden border ${
                isCurrent
                  ? 'border-emerald-400/50 ring-1 ring-emerald-400/20 shadow-2xl'
                  : isGold
                  ? 'border-[#C59F52]/40 hover:border-[#DFC07C]/70 shadow-2xl'
                  : 'border-white/10 hover:border-white/25 shadow-xl'
              }`}
              style={{
                background: cardTheme.shellBg,
                boxShadow: '0 22px 50px -18px rgba(0,0,0,0.85), inset 0 1px 0 rgba(255,255,255,0.08)'
              }}
            >
              {/* Top Metallic Catchlight Rim */}
              <div className="pointer-events-none absolute top-0 inset-x-0 h-px" style={{ background: cardTheme.shellRim }} />
              {/* Subtle Ambient Corner Sheen */}
              <div className="pointer-events-none absolute inset-0 opacity-75" style={{ background: cardTheme.ambientGlow }} />

              {/* Clean Unboxed Header Line */}
              <div className="relative z-10 flex justify-between items-center mb-3 text-[10.5px] tracking-wider uppercase font-semibold">
                <span style={{ color: tierItem.accent }}>
                  {tierItem.badge}
                </span>

                {isCurrent && (
                  <span className="text-emerald-400 flex items-center gap-1 font-mono">
                    <CheckCircle2 className="w-3 h-3" />
                    <span>Active</span>
                  </span>
                )}
              </div>

              {/* CARD PREVIEW */}
              <div 
                onClick={() => handleSelectPackage(tierItem)}
                className="relative z-10 cursor-pointer mb-4"
              >
                <BankingTierCard
                  tier={tierItem.id}
                  status="active"
                  name={profile.name}
                  memberId={profile.memberId || 'TUTH-BR20 2684 91X'}
                  totalDeposit={profile.totalDeposit || 0}
                  remainingDebt={profile.remainingDebt || 0}
                  showDetailsToggle={false}
                  borrowLimit={tierItem.limit}
                  isPackageCard={true}
                />
              </div>

              {/* Price & Monthly Commitment */}
              <div className="relative z-10 p-3.5 rounded-2xl bg-[#050811]/90 border border-white/[0.07] mb-4 text-center shadow-[inset_0_2px_6px_rgba(0,0,0,0.65)]">
                <div className="text-xl sm:text-2xl font-black font-mono tabular-nums tracking-tight" style={{ color: tierItem.accent }}>
                  {tierItem.monthly === 0 ? 'Free' : `৳${tierItem.monthly}`}
                  {tierItem.monthly > 0 && <span className="text-xs text-slate-400 font-normal"> / month</span>}
                </div>
                <div className="text-[11px] text-slate-400 font-mono mt-0.5 tabular-nums">
                  Borrowing cap: <strong className="text-slate-100">৳{tierItem.limit.toLocaleString()} BDT</strong>
                </div>
              </div>

              {/* Tier Features */}
              <div className="relative z-10 space-y-2 mb-6 flex-1 text-left">
                {tierItem.features.map((feat, idx) => (
                  <div key={idx} className="flex items-start gap-2 text-xs text-slate-300">
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0 mt-0.5" />
                    <span className="leading-snug text-[11.5px]">{feat}</span>
                  </div>
                ))}
              </div>

              {/* Action Button */}
              <button
                type="button"
                onClick={() => handleSelectPackage(tierItem)}
                className="relative z-10 w-full py-3 px-4 rounded-xl font-bold text-xs tracking-wide flex items-center justify-center gap-1.5 transition-all cursor-pointer hover:brightness-105 active:scale-[0.99]"
                style={{
                  background: tierItem.buttonGradient,
                  color: cardTheme.ctaTextColor,
                  boxShadow: `0 8px 22px -6px ${tierItem.glow}, inset 0 1px 0 rgba(255,255,255,0.5)`
                }}
              >
                <span>{tierItem.buttonLabel}</span>
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          );
        })}
      </div>

      {/* YOUR CONTRIBUTION SECTION */}
      <section
        aria-labelledby="your-contribution-heading"
        className="mt-6 rounded-3xl bg-[#0B1222]/95 border border-white/10 p-5 sm:p-6 shadow-xl space-y-5"
      >
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pb-4 border-b border-white/[0.08]">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-amber-500/10 border border-amber-500/30 flex items-center justify-center text-[#EAD39C] shrink-0">
              <HeartHandshake className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h2 id="your-contribution-heading" className="text-base sm:text-lg font-extrabold text-white tracking-tight">
                  Your Contribution
                </h2>
                {contribOverview?.member?.publicAlias && (
                  <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-white/[0.05] border border-white/10 text-slate-300">
                    Public Alias: {contribOverview.member.publicAlias}
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-400 mt-1 max-w-2xl leading-relaxed">
                Verified subscription payments sustain the T.U.T PLA ecosystem and fund free <strong className="text-slate-200">Bronze membership</strong> support. Under current Authority policy,{' '}
                <strong className="text-[#EAD39C]">{activePolicy.bronzeSupportAllocationPercent}%</strong> of each verified contribution funds the separate <strong className="text-white">Bronze Support Reserve</strong> and{' '}
                <strong className="text-slate-200">{activePolicy.lendingPoolAllocationPercent}%</strong> funds the Zero-Usury Lending Pool. Failed, cancelled, pending, or refunded payments never count.
              </p>
            </div>
          </div>

          {onOpenContributions && (
            <button
              type="button"
              onClick={onOpenContributions}
              className="shrink-0 inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[#EAD39C] text-[#141106] font-bold text-xs hover:brightness-105 transition cursor-pointer shadow-md"
            >
              <Trophy className="w-4 h-4" />
              <span>Contribution &amp; Recognition</span>
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        {contribLoading ? (
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="h-20 rounded-2xl bg-slate-900/70 border border-white/[0.06] animate-pulse" />
            ))}
          </div>
        ) : contribError ? (
          <div className="p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/25 text-xs text-amber-200 flex items-center justify-between gap-3">
            <span>{contribError}</span>
            <button
              type="button"
              onClick={loadContributionOverview}
              className="px-3 py-1.5 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 font-semibold text-xs cursor-pointer"
            >
              Retry
            </button>
          </div>
        ) : (
          <>
            {/* 4 Key Contribution Metrics */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              <div className="p-3.5 rounded-2xl bg-slate-950/75 border border-white/[0.07]">
                <div className="text-[11px] font-medium text-slate-400">Lifetime Verified</div>
                <div className="text-lg sm:text-xl font-black font-mono text-white tabular-nums mt-1">
                  ৳{(contribOverview?.member?.lifetimeVerifiedAmount || 0).toLocaleString()}
                </div>
                <div className="text-[10.5px] font-mono text-emerald-400 mt-0.5 tabular-nums">
                  {contribOverview?.member?.verifiedTxCount || 0} verified payments
                </div>
              </div>

              <div className="p-3.5 rounded-2xl bg-slate-950/75 border border-white/[0.07]">
                <div className="text-[11px] font-medium text-slate-400">This Month</div>
                <div className="text-lg sm:text-xl font-black font-mono text-white tabular-nums mt-1">
                  ৳{(contribOverview?.member?.monthlyVerifiedAmount || 0).toLocaleString()}
                </div>
                <div className="text-[10.5px] font-mono text-slate-400 mt-0.5">
                  Cycle {contribOverview?.member?.currentMonthKey || format(new Date(), 'yyyy-MM')}
                </div>
              </div>

              <div className="p-3.5 rounded-2xl bg-slate-950/75 border border-white/[0.07]">
                <div className="text-[11px] font-medium text-slate-400">This Year</div>
                <div className="text-lg sm:text-xl font-black font-mono text-white tabular-nums mt-1">
                  ৳{(contribOverview?.member?.yearlyVerifiedAmount || 0).toLocaleString()}
                </div>
                <div className="text-[10.5px] font-mono text-amber-300 mt-0.5 tabular-nums">
                  Bronze Impact: ৳{(contribOverview?.member?.bronzeSupportAllocatedTotal || 0).toLocaleString()}
                </div>
              </div>

              <div className="p-3.5 rounded-2xl bg-slate-950/75 border border-white/[0.07]">
                <div className="text-[11px] font-medium text-slate-400">Lifetime Leaderboard</div>
                <div className="text-lg sm:text-xl font-black font-mono text-[#EAD39C] tabular-nums mt-1">
                  {contribOverview?.member?.optedOut
                    ? 'Private (Opted Out)'
                    : contribOverview?.member?.ranks?.since_joining
                    ? `#${contribOverview.member.ranks.since_joining}`
                    : 'Unranked'}
                </div>
                <div className="text-[10.5px] font-mono text-slate-400 mt-0.5 tabular-nums">
                  {contribOverview?.member?.totalPublicContributors
                    ? `of ${contribOverview.member.totalPublicContributors} public contributors`
                    : 'Verified paid tiers rank publicly'}
                </div>
              </div>
            </div>

            {/* Milestones + Next Milestone Preview */}
            {contribOverview && (
              <div className="rounded-2xl bg-slate-950/60 border border-white/[0.06] p-4 flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div className="space-y-2 flex-1">
                  <div className="flex items-center gap-2 text-xs font-semibold text-slate-200">
                    <Target className="w-4 h-4 text-[#EAD39C]" />
                    <span>Contribution Milestones (Non-Financial Recognition Only)</span>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {contribOverview.achievementCatalog.map((badge) => {
                      const unlocked = contribOverview.member.unlockedAchievements.includes(badge.id);
                      return (
                        <div
                          key={badge.id}
                          className={`px-2.5 py-1.5 rounded-xl border text-[11px] font-semibold flex items-center gap-1.5 ${
                            unlocked
                              ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                              : 'bg-slate-900/80 border-white/[0.06] text-slate-500'
                          }`}
                          title={badge.description}
                        >
                          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                          <span>{badge.title}</span>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {onOpenContributions && (
                  <button
                    type="button"
                    onClick={onOpenContributions}
                    className="shrink-0 inline-flex items-center gap-1.5 text-xs font-bold text-[#EAD39C] hover:underline cursor-pointer"
                  >
                    <span>Explore Full Smart Leaderboard &amp; History</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            )}
          </>
        )}
      </section>

    </div>
  );
};
