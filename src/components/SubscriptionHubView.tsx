/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */
import React, { useState, useMemo, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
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
  Target,
  Coins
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
import {
  SUBSCRIPTION_DURATION_OPTIONS,
  VERIFIED_TIER_BASE_PRICES,
  VERIFIED_TIER_LIMITS,
  computeSubscriptionPricing
} from '../utils/subscriptionPricing';
import { useActivePromoOffers } from '../hooks/useActivePromoOffers';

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
    limit: VERIFIED_TIER_LIMITS.bronze,
    monthly: VERIFIED_TIER_BASE_PRICES.bronze,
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
    limit: VERIFIED_TIER_LIMITS.silver,
    monthly: VERIFIED_TIER_BASE_PRICES.silver,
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
    limit: VERIFIED_TIER_LIMITS.gold,
    monthly: VERIFIED_TIER_BASE_PRICES.gold,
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

const DURATION_OPTIONS = SUBSCRIPTION_DURATION_OPTIONS;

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

  // Live promotional offers + auto-expiry ticker
  const { offers: activeOffers, nowMs: pricingNowMs } = useActivePromoOffers(db);

  // Flow step: 1 = Duration, 2 = Review / Invoice Summary, 3 = Payment
  const [purchaseStep, setPurchaseStep] = useState<1 | 2 | 3>(1);
  const [stepDirection, setStepDirection] = useState<1 | -1>(1);

  const navigateStep = (targetStep: 1 | 2 | 3) => {
    setStepDirection(targetStep >= purchaseStep ? 1 : -1);
    setPurchaseStep(targetStep);
  };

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

  // Authoritative Financial Calculations (single shared pricing source)
  const calculations = useMemo(() => {
    if (!selectedPackage) {
      return {
        baseRateTotal: 0,
        discountPercent: 0,
        discountAmount: 0,
        lateBuffer: 0,
        netReserveContribution: 0,
        finalPayable: 0,
        hasActiveOffer: false,
        discountSource: 'none' as const,
        offerId: null as string | null,
        offerTitle: null as string | null,
        offerEndAt: null as string | null,
        discountBadgeBn: '',
        offerEndBn: ''
      };
    }

    const priced = computeSubscriptionPricing({
      targetTier: selectedPackage.id,
      memberTier: profile.subscriptionTier || 'bronze',
      offers: activeOffers,
      durationMonths,
      includeLateBuffer: false,
      now: pricingNowMs
    });

    return {
      baseRateTotal: priced.basePrice,
      discountPercent: priced.discountPercent,
      discountAmount: priced.discountAmount,
      lateBuffer: priced.lateBuffer,
      netReserveContribution: priced.discountedPrice,
      finalPayable: priced.payableAmount,
      hasActiveOffer: priced.hasActiveOffer,
      discountSource: priced.discountSource,
      offerId: priced.offerId,
      offerTitle: priced.offerTitle,
      offerEndAt: priced.offerEndAt,
      discountBadgeBn: priced.discountBadgeBn,
      offerEndBn: priced.offerEndBn
    };
  }, [selectedPackage, durationMonths, profile.subscriptionTier, activeOffers, pricingNowMs]);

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
    setStepDirection(1);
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
          idempotencyKey: purchaseIdempotencyKey,
          expectedAmount: calculations.finalPayable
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
          transactionId: trxId.trim().toUpperCase(),
          expectedAmount: calculations.finalPayable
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
          transactionId: cashTrx,
          expectedAmount: calculations.finalPayable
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

  // Helper to calculate total for any duration option (uses shared pricing source)
  const getDurationPricing = (dur: number) => {
    return computeSubscriptionPricing({
      targetTier: selectedPackage?.id || 'bronze',
      memberTier: profile.subscriptionTier || 'bronze',
      offers: activeOffers,
      durationMonths: dur,
      includeLateBuffer: false,
      now: pricingNowMs
    });
  };
  const getDurationTotal = (dur: number) => getDurationPricing(dur).payableAmount;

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
              <span>{calculations.hasActiveOffer ? `OFFER (${calculations.offerTitle})` : 'DISCOUNT'}</span>
              <span className="font-semibold text-emerald-300 tabular-nums">
                {calculations.discountAmount > 0 
                  ? `-৳${calculations.discountAmount} (${calculations.discountBadgeBn || `${calculations.discountPercent}% OFF`})` 
                  : '—'}
              </span>
            </div>

            {calculations.lateBuffer > 0 && (
              <div className="relative z-10 flex justify-between items-center text-[11px] text-slate-400 font-mono">
                <span>LATE BUFFER</span>
                <span className="font-semibold text-amber-200 tabular-nums">
                  +৳{calculations.lateBuffer}
                </span>
              </div>
            )}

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
  // Viewport-safe portal shell with Transaction-inspired animated stepper
  // =========================================================================
  if (selectedPackage) {
    const isGold = selectedPackage.id === 'gold';
    const tierTheme = TIER_SURFACE_THEMES[selectedPackage.id];
    const stepMeta =
      purchaseStep === 1
        ? { title: 'Choose Duration', backLabel: 'Packages' }
        : purchaseStep === 2
        ? { title: 'Invoice Summary', backLabel: 'Duration' }
        : { title: 'Secure Payment', backLabel: 'Summary' };

    const portalContent = (
      <div className="fixed inset-0 z-[999] w-full h-full bg-[#03060E]/96 backdrop-blur-md flex items-center justify-center lg:p-4 overflow-hidden">
        <div
          className="w-full h-full lg:max-w-2xl lg:h-[min(92vh,840px)] min-h-0 flex flex-col justify-between text-left lg:rounded-[28px] overflow-hidden shadow-[0_28px_70px_-18px_rgba(0,0,0,0.88)] relative lg:border"
          style={{
            background: tierTheme.shellBg,
            borderColor: tierTheme.shellBorder,
            boxShadow: `0 28px 70px -18px rgba(0, 0, 0, 0.92), inset 0 1px 0 rgba(255, 255, 255, 0.12)`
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

          {/* TOP BAR: Never Clipped, Balanced 3-Column Layout + Animated Progress Stepper */}
          <div className="relative z-30 bg-[#060913]/90 backdrop-blur-2xl border-b border-white/[0.08] shrink-0">
            <div className="w-full max-w-2xl mx-auto px-3.5 sm:px-5 pt-[max(0.625rem,env(safe-area-inset-top))] pb-2 flex items-center justify-between gap-2">
              <motion.button
                type="button"
                whileTap={{ scale: 0.96 }}
                onClick={() => {
                  if (purchaseStep === 3) navigateStep(2);
                  else if (purchaseStep === 2) navigateStep(1);
                  else handleBackToCatalog();
                }}
                className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-full bg-white/[0.06] border border-white/12 text-xs font-semibold text-slate-200 hover:text-white hover:bg-white/10 transition cursor-pointer shadow-[inset_0_1px_0_rgba(255,255,255,0.08)] whitespace-nowrap shrink-0"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span className="text-[11px]">{stepMeta.backLabel}</span>
              </motion.button>

              <div className="min-w-0 flex-1 text-center px-1">
                <h1 className="text-[13.5px] sm:text-[15.5px] font-extrabold tracking-tight text-white leading-tight truncate">
                  {stepMeta.title}
                </h1>
                <p
                  className="text-[10.5px] font-mono font-semibold truncate mt-0.5 tabular-nums"
                  style={{ color: selectedPackage.accent }}
                >
                  {selectedPackage.short} • Step {purchaseStep} of 3
                </p>
              </div>

              <div
                className="px-2.5 py-1 rounded-full text-[10px] font-mono font-bold border whitespace-nowrap shrink-0 tabular-nums"
                style={{
                  background: tierTheme.badgeTint,
                  borderColor: `${selectedPackage.accent}35`,
                  color: selectedPackage.accent
                }}
              >
                ৳{selectedPackage.limit.toLocaleString()}
              </div>
            </div>

            {/* Transaction-Inspired Animated Stepper using Subscription Colors */}
            <div className="w-full max-w-md mx-auto px-4 pb-2.5 pt-0.5">
              <div className="flex items-center justify-between gap-2">
                {[
                  { num: 1 as const, label: 'Duration' },
                  { num: 2 as const, label: 'Review' },
                  { num: 3 as const, label: 'Payment' }
                ].map((step, idx, arr) => {
                  const isCompleted = purchaseStep > step.num;
                  const isCurrent = purchaseStep === step.num;

                  return (
                    <React.Fragment key={step.num}>
                      <button
                        type="button"
                        onClick={() => {
                          if (isCompleted) navigateStep(step.num);
                        }}
                        disabled={!isCompleted}
                        className={`flex items-center gap-1.5 shrink-0 transition-opacity ${
                          isCompleted ? 'cursor-pointer hover:opacity-90' : 'cursor-default'
                        }`}
                      >
                        <motion.span
                          initial={false}
                          animate={{ scale: isCurrent ? 1.06 : 1 }}
                          transition={{ type: 'spring', stiffness: 460, damping: 28 }}
                          className={`w-6 h-6 rounded-full flex items-center justify-center text-[11px] font-bold border font-mono tabular-nums transition-colors duration-300 ${
                            isCompleted
                              ? 'bg-emerald-500 border-emerald-400 text-slate-950 shadow-[0_0_12px_rgba(16,185,129,0.4)]'
                              : isCurrent
                              ? 'border-white/30'
                              : 'bg-[#091124] border-white/12 text-slate-500'
                          }`}
                          style={
                            isCurrent
                              ? {
                                  background: selectedPackage.buttonGradient,
                                  color: tierTheme.ctaTextColor,
                                  boxShadow: `0 0 14px ${selectedPackage.glow}, inset 0 1px 0 rgba(255,255,255,0.5)`
                                }
                              : undefined
                          }
                        >
                          {isCompleted ? <Check className="w-3.5 h-3.5 stroke-[3]" /> : step.num}
                        </motion.span>
                        <span
                          className={`text-[11px] font-semibold tracking-tight whitespace-nowrap transition-colors ${
                            isCurrent
                              ? 'text-white'
                              : isCompleted
                              ? 'text-emerald-400'
                              : 'text-slate-500'
                          }`}
                        >
                          {step.label}
                        </span>
                      </button>

                      {idx < arr.length - 1 && (
                        <div className="flex-1 h-[2.5px] rounded-full bg-white/10 overflow-hidden">
                          <motion.div
                            className="h-full rounded-full"
                            initial={false}
                            animate={{ width: isCompleted ? '100%' : '0%' }}
                            transition={{ duration: 0.36, ease: [0.16, 1, 0.3, 1] }}
                            style={{ background: selectedPackage.buttonGradient }}
                          />
                        </div>
                      )}
                    </React.Fragment>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Step Content Viewport (min-h-0 guarantees footer stays pinned on mobile & tablet) */}
          <div ref={scrollContainerRef} className="relative z-10 flex-1 min-h-0 overflow-y-auto overscroll-contain">
            <div className="w-full max-w-2xl mx-auto px-3.5 py-2.5 sm:px-5 sm:py-3.5">
            <AnimatePresence mode="wait" initial={false}>
              {/* ===================================================================
                  STEP 1: CHOOSE DURATION (Single-Screen Fit, Bold Duration, Red Prev Price)
                  =================================================================== */}
              {purchaseStep === 1 && (
                <motion.div
                  key="sub-step-1"
                  initial={{ x: stepDirection * 18, opacity: 0 }}
                  animate={{ x: 0, opacity: 1 }}
                  exit={{ x: stepDirection * -18, opacity: 0 }}
                  transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
                  className="space-y-3"
                >
                  <div className="flex items-center justify-between gap-2 pb-2 border-b border-white/[0.06]">
                    <div>
                      <h2 className="text-[16px] sm:text-[18px] font-extrabold tracking-tight text-white leading-tight">
                        Select Plan Duration
                      </h2>
                      <p className="text-[11px] text-slate-400 mt-0.5">
                        Smart savings for longer commitment • Cancel anytime
                      </p>
                    </div>
                    <span
                      className="text-[9.5px] font-mono font-bold px-2 py-0.5 rounded-md border shrink-0 uppercase"
                      style={{
                        background: tierTheme.badgeTint,
                        borderColor: `${selectedPackage.accent}35`,
                        color: selectedPackage.accent
                      }}
                    >
                      {selectedPackage.short}
                    </span>
                  </div>

                  {/* 4 Duration Cards — Top-aligned flow filling viewport without dead gaps */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 sm:gap-3">
                    {DURATION_OPTIONS.map((opt) => {
                      const isSelected = durationMonths === opt.dur;
                      const optPricing = getDurationPricing(opt.dur);
                      const discountAmount = optPricing.discountAmount;
                      const fullPrice = optPricing.basePrice;
                      const total = optPricing.payableAmount;

                      return (
                        <motion.button
                          key={opt.dur}
                          type="button"
                          whileTap={{ scale: 0.985 }}
                          onClick={() => setDurationMonths(opt.dur)}
                          className={`group relative overflow-hidden w-full text-left rounded-[16px] px-3.5 py-3.5 sm:p-4 transition-all duration-200 cursor-pointer flex items-center justify-between gap-2.5 border ${
                            isSelected
                              ? 'scale-[1.005]'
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

                          <div className="relative z-10 flex items-center gap-2.5 min-w-0">
                            {/* Precision Machined Medallion Radio Indicator */}
                            <div
                              className={`w-5 h-5 sm:w-6 sm:h-6 rounded-full flex items-center justify-center shrink-0 transition-all ${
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
                              <Check className="w-3 h-3 sm:w-3.5 sm:h-3.5 stroke-[3]" />
                            </div>

                            {/* Highly Visible Duration Time + Plan Cycle + Savings */}
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span
                                  className="text-[15.5px] sm:text-[16.5px] font-black tracking-tight leading-none tabular-nums"
                                  style={{ color: isSelected ? '#FFFFFF' : '#F1F5F9' }}
                                >
                                  {opt.dur} {opt.dur === 1 ? 'Month' : 'Months'}
                                </span>
                              </div>

                              <div className="flex items-center gap-1.5 mt-1.5 flex-wrap">
                                <span
                                  className="text-[11px] font-bold tabular-nums"
                                  style={{ color: optPricing.discountPercent > 0 ? (isSelected ? selectedPackage.accent : '#6EE7B7') : '#94A3B8' }}
                                >
                                  {optPricing.hasActiveOffer
                                    ? optPricing.discountBadgeBn
                                    : optPricing.discountPercent > 0
                                    ? `${optPricing.discountPercent}% OFF`
                                    : 'Standard'}
                                </span>
                                {discountAmount > 0 && (
                                  <span
                                    className="text-[10px] font-bold px-1.5 py-0.5 rounded-md font-mono tabular-nums border leading-none"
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

                          {/* Red-Toned Previous Price & Bold Discounted Total */}
                          <div className="relative z-10 text-right shrink-0 pl-2.5 border-l border-white/[0.07]">
                            {discountAmount > 0 && (
                              <div className="inline-flex items-center justify-end px-1.5 py-0.5 rounded bg-rose-500/12 border border-rose-400/25 mb-1">
                                <span className="line-through decoration-rose-400 decoration-[1.8px] text-rose-400 text-[11.5px] font-mono font-bold leading-none tabular-nums">
                                  ৳{fullPrice.toLocaleString()}
                                </span>
                              </div>
                            )}
                            <div
                              className="text-[17.5px] sm:text-[19px] font-black font-mono leading-tight tabular-nums"
                              style={{ color: isSelected && isGold ? '#F6E8C6' : '#FFFFFF' }}
                            >
                              ৳{total.toLocaleString()}
                              <span className="text-[9.5px] text-slate-400 font-semibold ml-1 tracking-wider">BDT</span>
                            </div>
                          </div>
                        </motion.button>
                      );
                    })}
                  </div>
                </motion.div>
              )}

              {/* ===================================================================
                  STEP 2: REVIEW / INVOICE SUMMARY (Styled faithfully to Screenshot 1)
                  =================================================================== */}
              {purchaseStep === 2 && (
                <motion.div
                  key="sub-step-2"
                  initial={{ x: stepDirection * 18, opacity: 0 }}
                  animate={{ x: 0, opacity: 1 }}
                  exit={{ x: stepDirection * -18, opacity: 0 }}
                  transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
                  className="space-y-3"
                >
                  <div>
                    <h2 className="text-[19px] sm:text-[21px] font-extrabold tracking-tight text-white leading-tight">
                      Invoice Summary
                    </h2>
                    <p className="text-[11.5px] text-slate-400 mt-0.5">
                      Transparent allocation: {activePolicy.bronzeSupportAllocationPercent}% Bronze Support Reserve • {activePolicy.lendingPoolAllocationPercent}% Lending Pool
                    </p>
                  </div>

                  {/* Centered Card Preview */}
                  <div className="max-w-[295px] sm:max-w-[320px] mx-auto w-full transition-transform hover:scale-[1.01]">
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

                  {/* Bengali Charter Banner */}
                  <div
                    className="rounded-2xl bg-gradient-to-r from-[#1A150C]/95 via-[#0D1220]/95 to-[#1A150C]/95 border px-3.5 py-2.5 text-center shadow-[inset_0_1px_0_rgba(246,232,198,0.14)]"
                    style={{ borderColor: `${selectedPackage.accent}45` }}
                  >
                    <p className="text-[11.5px] sm:text-[12.5px] font-bold text-[#F3DFB0] leading-relaxed font-sans">
                      "এই অর্থ  ব্যক্তিগত/প্রাতিষ্ঠানিক মুনাফা নয়,বরং শুধুমাত্র ঋণ বিতরণ কার্যেই সীমাবদ্ধ"
                    </p>
                  </div>

                  {/* BILLING BREAKDOWN CARD + Dual-Segment Allocation Bar */}
                  <div
                    className="rounded-[19px] p-[1px] shadow-xl"
                    style={{ background: `linear-gradient(135deg, ${selectedPackage.accent}45 0%, rgba(255,255,255,0.08) 45%, rgba(255,255,255,0.02) 100%)` }}
                  >
                    <div className="rounded-[18px] bg-[#0B101D]/95 backdrop-blur-xl p-3.5 sm:p-4 space-y-2.5 shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]">
                      <div className="flex items-center justify-between pb-1.5 border-b border-white/[0.07]">
                        <span className="text-[10px] tracking-[0.16em] text-slate-400 font-semibold font-mono uppercase">
                          BILLING BREAKDOWN
                        </span>
                        <span
                          className="text-[10px] px-2.5 py-0.5 rounded-full font-mono font-semibold border tabular-nums"
                          style={{
                            background: tierTheme.badgeTint,
                            borderColor: `${selectedPackage.accent}35`,
                            color: selectedPackage.accent
                          }}
                        >
                          {durationMonths} Month{durationMonths > 1 ? 's' : ''} • {selectedPackage.short}
                        </span>
                      </div>

                      <div className="space-y-2 text-[11px]">
                        <div className="flex justify-between items-center">
                          <div>
                            <div className="text-[12.5px] font-semibold text-white">Base Rate</div>
                            <div className="text-[10px] text-slate-400 font-mono tabular-nums">
                              ৳{selectedPackage.monthly}/mo × {durationMonths}mo
                            </div>
                          </div>
                          <span className="font-mono text-[13px] font-semibold text-white tabular-nums">
                            ৳{calculations.baseRateTotal}
                          </span>
                        </div>

                        <div className="flex justify-between items-center">
                          <div>
                            <div className="text-[12.5px] font-semibold flex items-center gap-1.5 text-white flex-wrap">
                              <span>
                                {calculations.hasActiveOffer
                                  ? calculations.offerTitle || 'Special Offer Discount'
                                  : 'Duration Discount'}
                              </span>
                              {calculations.discountPercent > 0 && (
                                <span className="text-[9.5px] px-1.5 py-0.5 rounded-md bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 font-bold">
                                  {calculations.hasActiveOffer
                                    ? calculations.discountBadgeBn
                                    : `${calculations.discountPercent}% OFF`}
                                </span>
                              )}
                            </div>
                            <div className="text-[10px] text-slate-400 tabular-nums">
                              {calculations.discountPercent > 0
                                ? `You save ৳${calculations.discountAmount}${calculations.hasActiveOffer && calculations.offerEndBn ? ` • ${calculations.offerEndBn}` : ''}`
                                : 'No discount for 1 month'}
                            </div>
                          </div>
                          <span className={`font-mono text-[13px] font-semibold tabular-nums ${calculations.discountAmount > 0 ? 'text-emerald-300' : 'text-slate-500'}`}>
                            {calculations.discountAmount > 0 ? `- ৳${calculations.discountAmount}` : '—'}
                          </span>
                        </div>

                        {calculations.lateBuffer > 0 && (
                          <div className="flex justify-between items-center">
                            <div>
                              <div className="text-[12.5px] font-semibold text-white">Late Renewal Buffer</div>
                              <div className="text-[10px] text-slate-400">Refundable if renewed on time</div>
                            </div>
                            <span className="font-mono text-[13px] font-semibold text-amber-200 tabular-nums">
                              + ৳{calculations.lateBuffer}
                            </span>
                          </div>
                        )}

                        {/* Dual-Segment Horizontal Allocation Bar (Matching Screenshot 1) */}
                        {calculations.finalPayable > 0 && (
                          <div className="pt-1.5 space-y-2">
                            <div className="h-[18px] w-full rounded-full overflow-hidden flex bg-[#050811] border border-white/[0.06]">
                              <div
                                className="h-full flex items-center justify-center text-[10px] font-bold font-mono text-[#1A1405] transition-all duration-300 tabular-nums"
                                style={{
                                  width: `${Math.max(16, Math.min(84, allocationPreview.allocationPercent))}%`,
                                  background: 'linear-gradient(90deg, #C7A052 0%, #DFC07C 100%)'
                                }}
                              >
                                {allocationPreview.allocationPercent}%
                              </div>
                              <div
                                className="flex-1 h-full flex items-center justify-center text-[10px] font-bold font-mono text-white tabular-nums"
                                style={{
                                  background: 'linear-gradient(90deg, #215743 0%, #1B7A5A 100%)'
                                }}
                              >
                                {Math.max(0, 100 - allocationPreview.allocationPercent)}%
                              </div>
                            </div>

                            <div className="flex items-start justify-between gap-3 text-[10.5px]">
                              <div>
                                <div className="flex items-center gap-1.5 text-slate-300">
                                  <span className="w-2 h-2 rounded-full bg-[#C9A55A] shrink-0" />
                                  <span>Bronze Support Reserve ({allocationPreview.allocationPercent}%)</span>
                                </div>
                                <div className="font-mono font-bold text-slate-200 mt-0.5 pl-3.5 tabular-nums">
                                  ৳{allocationPreview.bronzeSupportAmount.toLocaleString()}
                                </div>
                              </div>

                              <div className="text-right">
                                <div className="flex items-center justify-end gap-1.5 text-slate-300">
                                  <span className="w-2 h-2 rounded-full bg-emerald-500 shrink-0" />
                                  <span>Lending Pool ({activePolicy.lendingPoolAllocationPercent}%)</span>
                                </div>
                                <div className="font-mono font-bold text-slate-200 mt-0.5 tabular-nums">
                                  ৳{allocationPreview.lendingPoolAmount.toLocaleString()}
                                </div>
                              </div>
                            </div>
                          </div>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Standalone Recessed TOTAL PAYABLE Card (Matching Screenshot 1) */}
                  <div
                    className="rounded-[17px] bg-gradient-to-r from-[#111420]/95 via-[#0B101D]/95 to-[#19140C]/95 border px-4 py-3 flex items-center justify-between shadow-[0_12px_28px_-14px_rgba(0,0,0,0.8),inset_0_1px_0_rgba(255,255,255,0.06)]"
                    style={{ borderColor: `${selectedPackage.accent}42` }}
                  >
                    <div>
                      <div className="text-[10.5px] font-bold tracking-[0.14em] text-slate-300 uppercase font-mono">
                        TOTAL PAYABLE
                      </div>
                      <div className="text-[11px] font-medium text-slate-400 mt-0.5">
                        {selectedPackage.name} • {durationMonths}mo • BDT
                      </div>
                    </div>
                    <div className="text-right">
                      <div
                        className="text-[21px] sm:text-[22px] font-black tracking-tight font-mono tabular-nums leading-none"
                        style={{ color: isGold ? '#EAD39C' : selectedPackage.accent }}
                      >
                        ৳{calculations.finalPayable.toLocaleString()}
                      </div>
                      <div className="text-[9px] tracking-[0.18em] text-slate-400 font-mono uppercase mt-1">
                        BDT
                      </div>
                    </div>
                  </div>

                  {/* Terms and Conditions Agreement Card (Matching Screenshot 1) */}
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
                      <div className="flex items-center justify-between flex-wrap gap-1.5">
                        <label
                          onClick={() => setTermsAgreed(!termsAgreed)}
                          className="text-[12.5px] font-bold text-white cursor-pointer select-none"
                        >
                          I agree to all Terms and Conditions
                        </label>
                        <span className="text-[8.5px] px-2 py-0.5 rounded-md bg-emerald-500/15 text-emerald-300 border border-emerald-500/25 font-bold uppercase font-mono">
                          REQUIRED
                        </span>
                      </div>
                      <p className="text-[10.5px] leading-[1.45] text-slate-400 mt-1">
                        Proceeds split transparently between the Bronze Support Reserve ({activePolicy.bronzeSupportAllocationPercent}%) and the Zero-Usury Lending Pool ({activePolicy.lendingPoolAllocationPercent}%). Only verified payments count as contributions.
                      </p>

                      <div className="mt-1.5">
                        <button
                          type="button"
                          onClick={() => setShowTermsModal(true)}
                          className="inline-flex items-center gap-1.5 text-[11px] font-semibold hover:underline underline-offset-2 transition-colors cursor-pointer"
                          style={{ color: selectedPackage.accent }}
                        >
                          <FileText className="w-3.5 h-3.5" />
                          <span>View all Terms and Conditions</span>
                        </button>
                      </div>
                    </div>
                  </div>
                </motion.div>
              )}

              {/* ===================================================================
                  STEP 3: SECURE PAYMENT (4-Tile Grid Design Matching Screenshot 2 + 1-Screen Fit)
                  =================================================================== */}
              {purchaseStep === 3 && (
                <motion.div
                  key="sub-step-3"
                  initial={{ x: stepDirection * 18, opacity: 0 }}
                  animate={{ x: 0, opacity: 1 }}
                  exit={{ x: stepDirection * -18, opacity: 0 }}
                  transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
                  className="space-y-2.5"
                >
                  <div className="flex items-center justify-between gap-2 pb-1 border-b border-white/[0.06]">
                    <div>
                      <h2 className="text-[16px] sm:text-[18px] font-extrabold tracking-tight text-white leading-tight">
                        Payment Method
                      </h2>
                      <p className="text-[11px] text-slate-400 mt-0.5">
                        Transfer <span className="text-white font-bold font-mono tabular-nums">৳{calculations.finalPayable.toLocaleString()} BDT</span>
                        {calculations.hasActiveOffer && (
                          <span className="text-emerald-300 font-semibold">
                            {' '}({calculations.discountBadgeBn} • {calculations.offerTitle})
                          </span>
                        )}
                        {' '}• Verified in &lt;60 min
                      </p>
                    </div>
                    <span className="text-[10px] font-mono font-bold text-slate-400 tabular-nums shrink-0">
                      {durationMonths}mo • {selectedPackage.short}
                    </span>
                  </div>

                  {/* 4-Column Tile Grid Container — Design copied from Transaction Page (Screenshot 2), Subscription's 4 Gateways */}
                  <div className="rounded-2xl bg-[#070C1B]/95 border border-white/[0.09] p-2.5 shadow-[inset_0_1px_0_rgba(255,255,255,0.05)]">
                    <div className="grid grid-cols-4 gap-2 sm:gap-2.5">
                      {/* 1. Balance */}
                      <motion.button
                        type="button"
                        whileTap={{ scale: 0.96 }}
                        onClick={() => setPaymentMethod('balance')}
                        className={`relative py-2.5 px-1 rounded-[14px] border flex flex-col items-center justify-center gap-1.5 transition-all cursor-pointer min-h-[82px] ${
                          paymentMethod === 'balance'
                            ? 'bg-emerald-500/15 border-emerald-400/85 text-white shadow-[0_0_20px_rgba(16,185,129,0.22)]'
                            : 'bg-[#050914] border-white/[0.08] text-slate-300 hover:border-white/20 hover:text-white'
                        }`}
                      >
                        {paymentMethod === 'balance' && (
                          <span className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-emerald-400 flex items-center justify-center shadow-[0_0_8px_rgba(52,211,153,0.6)]">
                            <Check className="w-2.5 h-2.5 text-slate-950 stroke-[3]" />
                          </span>
                        )}
                        <div className="w-10 h-10 sm:w-11 sm:h-11 rounded-xl bg-emerald-500/15 border border-emerald-400/30 flex items-center justify-center shrink-0">
                          <Wallet className="w-5 h-5 text-emerald-400" />
                        </div>
                        <span className="text-[11px] font-bold tracking-tight leading-none">Balance</span>
                      </motion.button>

                      {/* 2. bKash */}
                      <motion.button
                        type="button"
                        whileTap={{ scale: 0.96 }}
                        onClick={() => setPaymentMethod('bkash')}
                        className={`relative py-2.5 px-1 rounded-[14px] border flex flex-col items-center justify-center gap-1.5 transition-all cursor-pointer min-h-[82px] ${
                          paymentMethod === 'bkash'
                            ? 'bg-[#E2136E]/15 border-[#E2136E]/85 text-white shadow-[0_0_20px_rgba(226,19,110,0.26)]'
                            : 'bg-[#050914] border-white/[0.08] text-slate-300 hover:border-white/20 hover:text-white'
                        }`}
                      >
                        {paymentMethod === 'bkash' && (
                          <span className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-[#E2136E] flex items-center justify-center shadow-[0_0_8px_rgba(226,19,110,0.65)]">
                            <Check className="w-2.5 h-2.5 text-white stroke-[3]" />
                          </span>
                        )}
                        <BkashLogo size="lg" className="w-10 h-10 sm:w-11 sm:h-11" />
                        <span className="text-[11px] font-bold tracking-tight leading-none">bKash</span>
                      </motion.button>

                      {/* 3. Nagad */}
                      <motion.button
                        type="button"
                        whileTap={{ scale: 0.96 }}
                        onClick={() => setPaymentMethod('nagad')}
                        className={`relative py-2.5 px-1 rounded-[14px] border flex flex-col items-center justify-center gap-1.5 transition-all cursor-pointer min-h-[82px] ${
                          paymentMethod === 'nagad'
                            ? 'bg-[#F6921E]/15 border-[#F6921E]/85 text-white shadow-[0_0_20px_rgba(246,146,30,0.24)]'
                            : 'bg-[#050914] border-white/[0.08] text-slate-300 hover:border-white/20 hover:text-white'
                        }`}
                      >
                        {paymentMethod === 'nagad' && (
                          <span className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-[#F6921E] flex items-center justify-center shadow-[0_0_8px_rgba(246,146,30,0.65)]">
                            <Check className="w-2.5 h-2.5 text-slate-950 stroke-[3]" />
                          </span>
                        )}
                        <NagadLogo size="lg" className="w-10 h-10 sm:w-11 sm:h-11" />
                        <span className="text-[11px] font-bold tracking-tight leading-none">Nagad</span>
                      </motion.button>

                      {/* 4. Cash */}
                      <motion.button
                        type="button"
                        whileTap={{ scale: 0.96 }}
                        onClick={() => setPaymentMethod('desk')}
                        className={`relative py-2.5 px-1 rounded-[14px] border flex flex-col items-center justify-center gap-1.5 transition-all cursor-pointer min-h-[82px] ${
                          paymentMethod === 'desk'
                            ? 'bg-sky-500/15 border-sky-400/85 text-white shadow-[0_0_20px_rgba(56,189,248,0.22)]'
                            : 'bg-[#050914] border-white/[0.08] text-slate-300 hover:border-white/20 hover:text-white'
                        }`}
                      >
                        {paymentMethod === 'desk' && (
                          <span className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-sky-400 flex items-center justify-center shadow-[0_0_8px_rgba(56,189,248,0.6)]">
                            <Check className="w-2.5 h-2.5 text-slate-950 stroke-[3]" />
                          </span>
                        )}
                        <div className="w-10 h-10 sm:w-11 sm:h-11 rounded-xl bg-sky-500/15 border border-sky-400/30 flex items-center justify-center shrink-0">
                          <Coins className="w-5 h-5 text-sky-400" />
                        </div>
                        <span className="text-[11px] font-bold tracking-tight leading-none">Cash</span>
                      </motion.button>
                    </div>
                  </div>

                  {/* Compact Dynamic Details Box (Single-Screen Height Optimized) */}
                  <div className="rounded-[18px] bg-[#070B14]/95 border border-white/[0.09] p-3 sm:p-3.5 shadow-[inset_0_1px_0_rgba(255,255,255,0.06)] flex-1 flex flex-col justify-center">
                    <AnimatePresence mode="wait" initial={false}>
                      {/* Balance View */}
                      {paymentMethod === 'balance' && (
                        <motion.div
                          key="gateway-balance"
                          initial={{ opacity: 0, y: 6 }}
                          animate={{ opacity: 1, y: 0 }}
                          exit={{ opacity: 0, y: -6 }}
                          transition={{ duration: 0.16 }}
                          className="text-center py-2 space-y-2.5"
                        >
                          {!canPayWithBalance && calculations.finalPayable > 0 ? (
                            <>
                              <div className="w-10 h-10 rounded-full bg-rose-500/15 border border-rose-500/35 mx-auto flex items-center justify-center text-rose-300 font-bold text-sm">
                                <AlertCircle className="w-5 h-5" />
                              </div>
                              <div className="text-sm font-bold text-white">Insufficient Deposit Balance</div>
                              <div className="inline-flex items-center gap-3 px-3 py-1.5 rounded-xl bg-[#04060D] border border-white/10 text-[11px] font-mono tabular-nums">
                                <span className="text-slate-400">Available: <strong className="text-white">৳{(profile.totalDeposit || 0).toLocaleString()}</strong></span>
                                <span className="text-white/20">|</span>
                                <span className="text-slate-400">Required: <strong className="text-rose-300">৳{calculations.finalPayable.toLocaleString()}</strong></span>
                              </div>
                              <p className="text-[11px] text-slate-400 max-w-xs mx-auto leading-relaxed">
                                Please select <strong className="text-white">bKash</strong>, <strong className="text-white">Nagad</strong>, or <strong className="text-white">Cash</strong> above to complete activation.
                              </p>
                            </>
                          ) : (
                            <>
                              <div className="w-10 h-10 rounded-full bg-emerald-500/15 border border-emerald-500/35 mx-auto flex items-center justify-center text-emerald-300">
                                <Check className="w-5 h-5 stroke-[2.5]" />
                              </div>
                              <div className="text-sm font-bold text-white">Ready for Instant Deduction</div>
                              <div className="inline-flex items-center gap-3 px-3 py-1.5 rounded-xl bg-[#04060D] border border-emerald-500/25 text-[11px] font-mono tabular-nums">
                                <span className="text-slate-400">Available: <strong className="text-white">৳{(profile.totalDeposit || 0).toLocaleString()}</strong></span>
                                <span className="text-white/20">|</span>
                                <span className="text-slate-400">Deduct: <strong className="text-emerald-400">৳{calculations.finalPayable.toLocaleString()}</strong></span>
                              </div>
                              <p className="text-[11px] text-slate-400">
                                Your subscription activates immediately after confirmation.
                              </p>
                            </>
                          )}
                        </motion.div>
                      )}

                      {/* bKash or Nagad View — Unified Compact Callout + Inputs */}
                      {(paymentMethod === 'bkash' || paymentMethod === 'nagad') && (
                        <motion.div
                          key={`gateway-${paymentMethod}`}
                          initial={{ opacity: 0, y: 6 }}
                          animate={{ opacity: 1, y: 0 }}
                          exit={{ opacity: 0, y: -6 }}
                          transition={{ duration: 0.16 }}
                          className="space-y-2.5"
                        >
                          {/* Unified Official Account + Exact Transfer Banner */}
                          <div
                            className={`rounded-xl border p-2.5 sm:p-3 flex items-center justify-between gap-2.5 ${
                              paymentMethod === 'bkash'
                                ? 'bg-gradient-to-r from-[#E2136E]/15 via-[#180A12]/90 to-[#04060D] border-[#E2136E]/40'
                                : 'bg-gradient-to-r from-[#F6921E]/15 via-[#1A1208]/90 to-[#04060D] border-[#F6921E]/40'
                            }`}
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              {paymentMethod === 'bkash' ? <BkashLogo size="sm" /> : <NagadLogo size="sm" />}
                              <div className="min-w-0">
                                <div className="text-[10px] tracking-wider font-bold text-slate-300 uppercase font-mono">
                                  Send Money • ৳{calculations.finalPayable.toLocaleString()} BDT
                                </div>
                                <div className="text-[14px] font-black font-mono text-white tracking-wide tabular-nums truncate">
                                  {paymentMethod === 'bkash' ? '01713710607' : '01921801100'}
                                </div>
                                <div className="text-[10px] text-slate-400">
                                  Official {paymentMethod === 'bkash' ? 'bKash' : 'Nagad'} Personal
                                </div>
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={() => handleCopy(paymentMethod === 'bkash' ? '01713710607' : '01921801100')}
                              className="h-8 px-3 rounded-lg bg-white text-black text-[11px] font-bold hover:bg-slate-200 transition cursor-pointer shadow-sm shrink-0"
                            >
                              {copiedText ? 'Copied!' : 'Copy'}
                            </button>
                          </div>

                          {/* Compact Inputs */}
                          <div className="space-y-2">
                            <div>
                              <label className="text-[10.5px] tracking-wider font-bold text-slate-300 mb-1 block uppercase font-mono">
                                SENDER MOBILE NUMBER
                              </label>
                              <div className="relative">
                                <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs font-bold font-mono text-slate-300 border-r border-white/10 pr-2">
                                  +88
                                </span>
                                <input
                                  type="text"
                                  value={senderPhone}
                                  onChange={(e) => setSenderPhone(e.target.value)}
                                  placeholder="01700000000"
                                  inputMode="numeric"
                                  className="w-full h-[39px] rounded-xl bg-[#04060D] border border-white/15 pl-[54px] pr-3 text-sm font-mono text-white placeholder:text-slate-500 focus:outline-none focus:border-[#EAD39C]/70 transition-all shadow-[inset_0_2px_4px_rgba(0,0,0,0.6)]"
                                />
                              </div>
                            </div>

                            <div>
                              <div className="flex items-center justify-between mb-1">
                                <label className="text-[10.5px] tracking-wider font-bold text-slate-300 uppercase font-mono">
                                  TRANSACTION ID (TRXID)
                                </label>
                                <span className="text-[10px] font-mono text-slate-500">
                                  8-10 chars
                                </span>
                              </div>
                              <input
                                type="text"
                                value={trxId}
                                onChange={(e) => setTrxId(e.target.value.toUpperCase())}
                                placeholder={paymentMethod === 'bkash' ? 'E.G. BL99Y72AQ' : 'E.G. NG9A2K...'}
                                className="w-full h-[39px] rounded-xl bg-[#04060D] border border-white/15 px-3 text-sm font-mono text-white placeholder:text-slate-500 focus:outline-none focus:border-[#EAD39C]/70 uppercase transition-all shadow-[inset_0_2px_4px_rgba(0,0,0,0.6)]"
                              />
                            </div>
                          </div>
                        </motion.div>
                      )}

                      {/* Desk Cash View */}
                      {paymentMethod === 'desk' && (
                        <motion.div
                          key="gateway-desk"
                          initial={{ opacity: 0, y: 6 }}
                          animate={{ opacity: 1, y: 0 }}
                          exit={{ opacity: 0, y: -6 }}
                          transition={{ duration: 0.16 }}
                          className="space-y-2.5"
                        >
                          <div className="rounded-xl bg-sky-950/35 border border-sky-400/35 p-2.5 sm:p-3 space-y-1">
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-xs font-bold text-white">T.U.T. Clearing Desk • Counter #2</span>
                              <span className="text-[10px] font-mono text-sky-300 font-semibold">10AM–6PM</span>
                            </div>
                            <div className="text-[11px] text-slate-300 leading-snug">
                              Present Member ID <span className="font-mono text-white font-bold">{profile.memberId || 'TUTH-BR20 2684 91X'}</span> &amp; pay <span className="text-emerald-400 font-bold font-mono">৳{calculations.finalPayable.toLocaleString()} BDT</span>
                            </div>
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                            <div>
                              <label className="text-[10.5px] tracking-wider font-bold text-slate-300 mb-1 block uppercase font-mono">
                                PAYER NAME
                              </label>
                              <input
                                type="text"
                                value={cashPayerName}
                                onChange={(e) => setCashPayerName(e.target.value)}
                                placeholder="Full Name"
                                className="w-full h-[39px] rounded-xl bg-[#04060D] border border-white/15 px-3 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-[#EAD39C]/70 font-medium shadow-[inset_0_2px_4px_rgba(0,0,0,0.6)]"
                              />
                            </div>
                            <div>
                              <label className="text-[10.5px] tracking-wider font-bold text-slate-300 mb-1 block uppercase font-mono">
                                PAYER PHONE
                              </label>
                              <div className="relative">
                                <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs font-bold font-mono text-slate-300 border-r border-white/10 pr-2">
                                  +88
                                </span>
                                <input
                                  type="text"
                                  value={cashPayerPhone}
                                  onChange={(e) => setCashPayerPhone(e.target.value)}
                                  placeholder="01700000000"
                                  inputMode="numeric"
                                  className="w-full h-[39px] rounded-xl bg-[#04060D] border border-white/15 pl-[54px] pr-3 text-sm font-mono text-white placeholder:text-slate-500 focus:outline-none focus:border-[#EAD39C]/70 shadow-[inset_0_2px_4px_rgba(0,0,0,0.6)]"
                                />
                              </div>
                            </div>
                          </div>
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
            </div>
          </div>

          {/* ===================================================================
              STICKY BOTTOM ACTION BAR (Recessed Obsidian Glass + Metallic CTA)
              =================================================================== */}
          <div className="shrink-0 bg-[#050811]/95 backdrop-blur-2xl border-t border-white/[0.08] pt-2.5 pb-[max(0.65rem,env(safe-area-inset-bottom))] z-20 shadow-[inset_0_1px_0_rgba(255,255,255,0.05)]">
            <div className="w-full max-w-2xl mx-auto px-3.5 sm:px-5 space-y-2">
            {/* STEP 1 BUTTON */}
            {purchaseStep === 1 && (
              <>
                <div className="flex items-center justify-between px-1">
                  <span className="text-[10.5px] font-bold text-slate-400 font-mono tracking-wider uppercase">
                    TOTAL PAYABLE
                  </span>
                  <span className="text-[17px] font-black font-mono text-white tabular-nums" style={{ color: isGold ? '#EAD39C' : '#fff' }}>
                    ৳{calculations.finalPayable.toLocaleString()} BDT
                  </span>
                </div>
                <motion.button
                  type="button"
                  whileTap={{ scale: 0.99 }}
                  onClick={() => navigateStep(2)}
                  className="w-full h-[46px] sm:h-[48px] rounded-[24px] font-bold text-[13px] tracking-wide flex items-center justify-center gap-2 transition hover:brightness-105 cursor-pointer"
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
                </motion.button>
              </>
            )}

            {/* STEP 2 BUTTONS (Matching Screenshot 1) */}
            {purchaseStep === 2 && (
              <>
                <div className="flex items-center justify-between px-1">
                  <span className="text-[10.5px] font-bold text-slate-400 font-mono tracking-wider uppercase">
                    TOTAL PAYABLE
                  </span>
                  <span className="text-[17px] font-black font-mono text-white tabular-nums" style={{ color: isGold ? '#EAD39C' : '#fff' }}>
                    ৳{calculations.finalPayable.toLocaleString()} BDT
                  </span>
                </div>
                <div className="flex gap-2.5">
                  <motion.button
                    type="button"
                    whileTap={{ scale: 0.985 }}
                    onClick={() => navigateStep(1)}
                    className="flex-1 h-[46px] sm:h-[48px] rounded-[24px] bg-white/[0.05] border border-white/10 font-semibold text-[12px] text-slate-200 hover:text-white hover:bg-white/10 transition cursor-pointer shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]"
                  >
                    ← Duration
                  </motion.button>
                  <motion.button
                    type="button"
                    whileTap={{ scale: 0.985 }}
                    onClick={() => navigateStep(3)}
                    disabled={selectedPackage.id !== 'bronze' && !termsAgreed}
                    className="flex-[1.6] h-[46px] sm:h-[48px] rounded-[24px] font-bold text-[12.5px] tracking-wide flex items-center justify-center gap-1.5 transition hover:brightness-105 disabled:opacity-40 disabled:pointer-events-none cursor-pointer"
                    style={{
                      background: selectedPackage.buttonGradient,
                      color: tierTheme.ctaTextColor,
                      boxShadow: `0 10px 26px -6px ${selectedPackage.glow}, inset 0 1px 0 rgba(255,255,255,0.55)`
                    }}
                  >
                    <span>Continue to Pay ৳{calculations.finalPayable.toLocaleString()} →</span>
                  </motion.button>
                </div>
              </>
            )}

            {/* STEP 3 BUTTONS */}
            {purchaseStep === 3 && (
              <>
                <div className="flex items-center justify-between px-1">
                  <span className="text-[10.5px] font-bold text-slate-400 font-mono tracking-wider uppercase">
                    TOTAL PAYABLE
                  </span>
                  <span className="text-[17px] font-black font-mono text-white tabular-nums" style={{ color: isGold ? '#EAD39C' : '#fff' }}>
                    ৳{calculations.finalPayable.toLocaleString()} BDT
                  </span>
                </div>

                <motion.button
                  type="button"
                  whileTap={{ scale: 0.99 }}
                  disabled={isSubmitting || (paymentMethod === 'balance' && !canPayWithBalance && calculations.finalPayable > 0)}
                  onClick={handleConfirmAndPay}
                  className="w-full h-[46px] sm:h-[48px] rounded-[24px] font-bold text-[12.5px] tracking-wide flex items-center justify-center gap-2 hover:brightness-105 transition disabled:opacity-40 disabled:pointer-events-none cursor-pointer"
                  style={{
                    background: paymentMethod === 'bkash'
                      ? 'linear-gradient(135deg, #E2136E, #FF4D8D)'
                      : paymentMethod === 'nagad'
                      ? 'linear-gradient(135deg, #F6921E, #FFB86B)'
                      : paymentMethod === 'desk'
                      ? 'linear-gradient(135deg, #0EA5E9, #38BDF8)'
                      : 'linear-gradient(135deg, #10B981, #059669)',
                    color: paymentMethod === 'nagad' ? '#111' : '#fff',
                    boxShadow: paymentMethod === 'bkash'
                      ? '0 10px 26px -6px rgba(226,19,110,0.45), inset 0 1px 0 rgba(255,255,255,0.35)'
                      : paymentMethod === 'nagad'
                      ? '0 10px 26px -6px rgba(246,146,30,0.45), inset 0 1px 0 rgba(255,255,255,0.45)'
                      : paymentMethod === 'desk'
                      ? '0 10px 26px -6px rgba(14,165,233,0.45), inset 0 1px 0 rgba(255,255,255,0.35)'
                      : '0 10px 26px -6px rgba(16,185,129,0.45), inset 0 1px 0 rgba(255,255,255,0.35)'
                  }}
                >
                  <Lock className="w-3.5 h-3.5" />
                  <span>
                    {isSubmitting
                      ? 'Processing...'
                      : paymentMethod === 'desk'
                      ? `Submit Cash Deposit • ৳${calculations.finalPayable.toLocaleString()} BDT`
                      : paymentMethod === 'balance'
                      ? `Confirm & Deduct ৳${calculations.finalPayable.toLocaleString()} BDT`
                      : `Confirm & Pay ৳${calculations.finalPayable.toLocaleString()} BDT`
                    }
                  </span>
                </motion.button>

                {paymentMethod === 'balance' && !canPayWithBalance && calculations.finalPayable > 0 && (
                  <div className="text-center text-[10.5px] font-medium text-rose-300">
                    Your balance is ৳{(profile.totalDeposit || 0).toLocaleString()}, required ৳{calculations.finalPayable.toLocaleString()}. Choose bKash/Nagad.
                  </div>
                )}

                <div className="flex justify-center items-center gap-2 text-[9px] font-mono text-white/35">
                  <span>SSL Secured</span>
                  <span>•</span>
                  <span>Sharia 0%</span>
                  <span>•</span>
                  <span>BDT • TUTH-BR20</span>
                </div>
              </>
            )}
            </div>
          </div>

          {/* Terms & Conditions Modal */}
          <AnimatePresence>
            {showTermsModal && (
              <div className="fixed inset-0 z-[1000] flex items-center justify-center p-4 bg-black/80 backdrop-blur-md animate-fade-in">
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
                        <h3 className="text-sm sm:text-base font-bold text-white">Terms &amp; Conditions</h3>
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
                        <span className="text-emerald-400">2.</span> Non-Commercial &amp; No Private Dividends
                      </h4>
                      <p className="text-[11px] text-slate-300">
                        The reserve operates without private equity dividends or shareholder distributions. All liquidity is permanently locked for disbursement to verified members in need.
                      </p>
                    </div>

                    <div className="space-y-1">
                      <h4 className="font-bold text-white text-[12px] flex items-center gap-1.5">
                        <span className="text-emerald-400">3.</span> Repayment Discipline &amp; Buffer Policy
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
      </div>
    );

    return typeof document !== 'undefined' ? createPortal(portalContent, document.body) : portalContent;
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
          const tierPricing = computeSubscriptionPricing({
            targetTier: tierItem.id,
            memberTier: profile.subscriptionTier || 'bronze',
            offers: activeOffers,
            durationMonths: 1,
            includeLateBuffer: false,
            now: pricingNowMs
          });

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
              <div className="relative z-10 p-3.5 rounded-2xl bg-[#050811]/90 border border-white/[0.07] mb-4 text-center shadow-[inset_0_2px_6px_rgba(0,0,0,0.65)] space-y-1">
                {tierPricing.hasActiveOffer && tierPricing.discountPercent > 0 ? (
                  <>
                    <div className="flex items-center justify-center gap-2 flex-wrap">
                      <span className="text-sm font-mono font-bold text-rose-400 line-through decoration-rose-400 decoration-[1.6px] tabular-nums">
                        ৳{tierPricing.basePrice}
                      </span>
                      <span
                        className="text-2xl sm:text-[26px] font-black font-mono tabular-nums tracking-tight leading-none"
                        style={{ color: tierItem.accent }}
                      >
                        ৳{tierPricing.payableAmount}
                      </span>
                      <span className="text-xs text-slate-400 font-normal">/ month</span>
                      <span className="rounded-md border border-emerald-500/35 bg-emerald-500/15 px-2 py-0.5 text-[11px] font-bold text-emerald-300">
                        {tierPricing.discountBadgeBn}
                      </span>
                    </div>
                    <div className="text-[11.5px] font-semibold text-amber-200 leading-snug">
                      {tierPricing.offerTitle}
                    </div>
                    {tierPricing.offerEndBn && (
                      <div className="flex items-center justify-center gap-1 text-[10.5px] text-slate-300">
                        <Clock className="w-3 h-3 text-amber-400 shrink-0" />
                        <span>{tierPricing.offerEndBn}</span>
                      </div>
                    )}
                  </>
                ) : (
                  <div className="text-xl sm:text-2xl font-black font-mono tabular-nums tracking-tight" style={{ color: tierItem.accent }}>
                    {tierPricing.payableAmount === 0 ? 'Free' : `৳${tierPricing.payableAmount}`}
                    {tierPricing.payableAmount > 0 && <span className="text-xs text-slate-400 font-normal"> / month</span>}
                  </div>
                )}
                <div className="text-[11px] text-slate-400 font-mono pt-0.5 tabular-nums">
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
