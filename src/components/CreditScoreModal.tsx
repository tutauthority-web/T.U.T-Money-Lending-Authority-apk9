import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Award,
  CheckCircle2,
  Circle,
  Clock,
  CreditCard,
  ShieldCheck,
  TrendingUp,
  UserCheck,
  Wallet,
  X
} from 'lucide-react';
import { motion } from 'framer-motion';
import {
  calculateComprehensiveCreditScore,
  CREDIT_SCORE_BANDS,
  ComprehensiveCreditReport,
  CreditScoreFactor
} from '../utils/creditScoreEngine';
import type { SavingsPlan } from '../types/savings';

interface CreditScoreModalProps {
  isOpen: boolean;
  onClose: () => void;
  profile: any;
  transactions?: any[];
  savingsPlans?: SavingsPlan[];
  onRequestAction?: (
    type: 'loan' | 'deposit' | 'refund' | 'pay_due' | 'transfer' | 'subscription'
  ) => void;
  inlinePage?: boolean;
  backLabel?: string;
}

type CreditTabId = 'score' | 'why' | 'improve';

function formatLastUpdated(iso: string | null): string {
  if (!iso) return 'এখনো তথ্য নেই';
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return 'এখনো তথ্য নেই';
    return d.toLocaleDateString('en-GB', {
      day: 'numeric',
      month: 'short',
      year: 'numeric'
    });
  } catch {
    return 'এখনো তথ্য নেই';
  }
}

function getFactorIcon(id: CreditScoreFactor['id']) {
  switch (id) {
    case 'repayment':
      return Clock;
    case 'utilization':
      return CreditCard;
    case 'savings':
      return Wallet;
    case 'membership':
      return Award;
    case 'verification':
      return UserCheck;
  }
}

function getFactorBarColor(status: CreditScoreFactor['status']): string {
  switch (status) {
    case 'optimal':
      return 'bg-emerald-400';
    case 'good':
      return 'bg-sky-400';
    case 'moderate':
      return 'bg-amber-400';
    case 'critical':
      return 'bg-rose-500';
  }
}

function getFactorTextColor(status: CreditScoreFactor['status']): string {
  switch (status) {
    case 'optimal':
      return 'text-emerald-400';
    case 'good':
      return 'text-sky-400';
    case 'moderate':
      return 'text-amber-400';
    case 'critical':
      return 'text-rose-400';
  }
}

export const CreditScoreModal: React.FC<CreditScoreModalProps> = ({
  isOpen,
  onClose,
  profile,
  transactions = [],
  savingsPlans = [],
  onRequestAction,
  inlinePage = false,
  backLabel = 'Back'
}) => {
  const [activeTab, setActiveTab] = useState<CreditTabId>('score');

  const report: ComprehensiveCreditReport = useMemo(() => {
    return calculateComprehensiveCreditScore(profile, transactions, 0, savingsPlans);
  }, [profile, transactions, savingsPlans]);

  if (!isOpen) return null;

  // Semicircular gauge geometry (clean single band color, no rainbow gradient)
  const radius = 84;
  const arcLength = Math.PI * radius;
  const progressRatio = Math.max(0, Math.min(1, report.score / 100));
  const strokeDashoffset = arcLength * (1 - progressRatio);
  const lastUpdatedText = formatLastUpdated(report.lastUpdatedIso);

  const tabs: { id: CreditTabId; label: string }[] = [
    { id: 'score', label: 'আমার স্কোর' },
    { id: 'why', label: 'কেন এই স্কোর' },
    { id: 'improve', label: 'কীভাবে বাড়াব' }
  ];

  const shell = (
    <motion.div
      initial={inlinePage ? { opacity: 0, y: 12 } : { opacity: 0, y: 24, scale: 0.98 }}
      animate={inlinePage ? { opacity: 1, y: 0 } : { opacity: 1, y: 0, scale: 1 }}
      exit={inlinePage ? { opacity: 0, y: -8 } : { opacity: 0, y: 20, scale: 0.98 }}
      transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
      className={
        inlinePage
          ? 'w-full max-w-3xl mx-auto space-y-5 text-left pb-24 md:pb-12'
          : 'relative z-10 w-full sm:max-w-xl bg-[#070E22] border border-[#D4AF37]/20 sm:rounded-3xl rounded-t-3xl shadow-2xl flex flex-col max-h-[92vh] overflow-hidden text-left'
      }
    >
      {/* Clean Header — no overlapping text, no truncated titles */}
      <div
        className={
          inlinePage
            ? 'flex items-center justify-between gap-3 pb-3 border-b border-white/[0.08]'
            : 'px-5 py-4 border-b border-white/[0.08] bg-[#0A132C] flex items-center justify-between gap-3 shrink-0'
        }
      >
        <div className="flex items-center gap-3 min-w-0">
          {inlinePage && (
            <button
              type="button"
              onClick={onClose}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#0A132C] hover:bg-[#111D3B] border border-white/10 text-xs font-medium text-slate-200 transition-colors cursor-pointer shrink-0"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>{backLabel}</span>
            </button>
          )}
          <div className="min-w-0">
            <h2 className="text-base sm:text-lg font-bold text-white leading-tight">
              ক্রেডিট স্কোর
            </h2>
            <p className="text-xs text-slate-400 leading-snug mt-0.5">
              আপনার প্রকৃত লেনদেন ও সঞ্চয়ের হিসাব
            </p>
          </div>
        </div>

        {!inlinePage && (
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="w-9 h-9 rounded-xl bg-[#070E22] border border-white/10 text-slate-400 hover:text-white hover:border-[#D4AF37]/40 flex items-center justify-center transition-colors cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      {/* Exactly 3 Tabs — always fully visible on mobile without horizontal scrolling */}
      <div className={inlinePage ? '' : 'px-4 pt-3 shrink-0'}>
        <div
          role="tablist"
          aria-label="Credit Score Sections"
          className="grid grid-cols-3 gap-1.5 p-1 rounded-2xl bg-[#0A132C] border border-white/[0.08]"
        >
          {tabs.map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                role="tab"
                type="button"
                aria-selected={active}
                onClick={() => setActiveTab(tab.id)}
                className={`px-2 py-2.5 rounded-xl text-[12px] sm:text-sm font-semibold text-center leading-tight transition-all cursor-pointer ${
                  active
                    ? 'bg-[#D4AF37] text-[#070E22] shadow-sm'
                    : 'text-slate-300 hover:text-white hover:bg-white/[0.04]'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Body */}
      <div
        className={
          inlinePage
            ? 'space-y-5'
            : 'flex-1 overflow-y-auto px-4 sm:px-5 py-4 space-y-5 custom-scrollbar'
        }
      >
        {/* TAB 1: আমার স্কোর */}
        {activeTab === 'score' && (
          <div className="space-y-5">
            {/* Hero Score Gauge Card */}
            <div className="p-6 sm:p-8 rounded-3xl bg-[#0A132C] border border-[#D4AF37]/20 flex flex-col items-center text-center space-y-4">
              <div className="relative w-60 h-32 flex items-end justify-center">
                <svg
                  className="w-60 h-32 overflow-visible"
                  viewBox="0 0 220 116"
                  aria-label={`Credit score ${report.score} out of 100`}
                >
                  {/* Track */}
                  <path
                    d="M 26 106 A 84 84 0 0 1 194 106"
                    fill="none"
                    stroke="rgba(255,255,255,0.09)"
                    strokeWidth="12"
                    strokeLinecap="round"
                  />
                  {/* Active single-color arc */}
                  <path
                    d="M 26 106 A 84 84 0 0 1 194 106"
                    fill="none"
                    stroke={report.colorHex}
                    strokeWidth="12"
                    strokeLinecap="round"
                    strokeDasharray={arcLength}
                    strokeDashoffset={strokeDashoffset}
                    className="transition-all duration-700 ease-out"
                  />
                </svg>

                {/* Centered score inside arc */}
                <div className="absolute inset-x-0 bottom-0 flex flex-col items-center">
                  <div className="flex items-baseline gap-1 leading-none">
                    <span className={`text-5xl font-bold tracking-tight tabular-nums ${report.textClass}`}>
                      {report.score}
                    </span>
                    <span className="text-sm text-slate-400 font-medium">/ 100</span>
                  </div>
                </div>
              </div>

              {/* Band Badge */}
              <div className="flex items-center justify-center gap-2 pt-1">
                <span
                  className={`inline-flex items-center gap-1.5 px-3.5 py-1 rounded-full border text-xs font-semibold ${report.badgeStyle}`}
                >
                  <span>{report.label}</span>
                  <span className="opacity-60">·</span>
                  <span>{report.labelBn}</span>
                </span>
              </div>

              {/* Honest single-line explanation */}
              <p className="text-sm text-slate-300 max-w-md leading-relaxed">
                {report.meaningBn}
              </p>

              {/* Last updated */}
              <p className="text-xs text-slate-500 pt-1">
                সর্বশেষ আপডেট: {lastUpdatedText}
              </p>
            </div>

            {/* Overdue Alert (if any) */}
            {report.isOverdue && (
              <div className="p-4 rounded-2xl bg-rose-500/10 border border-rose-500/30 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-start gap-3">
                  <AlertTriangle className="w-5 h-5 text-rose-400 shrink-0 mt-0.5" />
                  <div className="space-y-0.5">
                    <p className="text-sm font-semibold text-white">
                      মেয়াদোত্তীর্ণ ঋণ আছে: ৳{report.remainingDebt.toLocaleString()}
                    </p>
                    <p className="text-xs text-rose-200/90">
                      এটি পরিশোধ করলে স্কোরের চাপ কমে যাবে।
                    </p>
                  </div>
                </div>
                {onRequestAction && (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onRequestAction('pay_due');
                    }}
                    className="px-4 py-2 rounded-xl bg-rose-500 hover:bg-rose-400 text-white text-xs font-semibold transition-colors cursor-pointer shrink-0"
                  >
                    পরিশোধ করুন
                  </button>
                )}
              </div>
            )}

            {/* 4 Clean Real-Data Metrics */}
            <div className="grid grid-cols-2 gap-3">
              <div className="p-4 rounded-2xl bg-[#0A132C] border border-white/[0.07] space-y-1">
                <p className="text-xs text-slate-400">সর্বোচ্চ ঋণসীমা</p>
                <p className="text-lg font-bold text-white tabular-nums">
                  ৳{report.totalBorrowLimit.toLocaleString()}
                </p>
                <p className="text-[11px] text-slate-500">
                  ফাঁকা আছে ৳{report.availableLimit.toLocaleString()}
                </p>
              </div>

              <div className="p-4 rounded-2xl bg-[#0A132C] border border-white/[0.07] space-y-1">
                <p className="text-xs text-slate-400">চলমান বকেয়া</p>
                <p className="text-lg font-bold text-white tabular-nums">
                  ৳{report.remainingDebt.toLocaleString()}
                </p>
                <p className="text-[11px] text-slate-500">
                  সীমার {report.utilizationPct}% ব্যবহৃত
                </p>
              </div>

              <div className="p-4 rounded-2xl bg-[#0A132C] border border-white/[0.07] space-y-1">
                <p className="text-xs text-slate-400">মোট সঞ্চয়</p>
                <p className="text-lg font-bold text-white tabular-nums">
                  ৳{report.totalDeposit.toLocaleString()}
                </p>
                <p className="text-[11px] text-slate-500">
                  Coverage: {report.collateralRatio}%
                </p>
              </div>

              <div className="p-4 rounded-2xl bg-[#0A132C] border border-white/[0.07] space-y-1">
                <p className="text-xs text-slate-400">পরিশোধের রেকর্ড</p>
                <p className="text-lg font-bold text-white tabular-nums">
                  {report.hasLoanHistory ? `${report.repaymentRatio}%` : 'এখনো তথ্য নেই'}
                </p>
                <p className="text-[11px] text-slate-500">
                  {report.hasLoanHistory
                    ? `পরিশোধিত ৳${report.totalRepaid.toLocaleString()}`
                    : 'কোনো ঋণ নেওয়া হয়নি'}
                </p>
              </div>
            </div>

            {/* Clean 5-Band Reference Strip */}
            <div className="p-4 rounded-2xl bg-[#0A132C] border border-white/[0.07] space-y-3">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-slate-300">স্কোরের ধাপসমূহ</span>
                <span className={`font-semibold ${report.textClass}`}>
                  {report.score} · {report.label}
                </span>
              </div>

              <div className="grid grid-cols-5 gap-1.5">
                {CREDIT_SCORE_BANDS.map((b) => {
                  const isCurrent = b.key === report.band.key;
                  return (
                    <div key={b.key} className="space-y-1.5 text-center">
                      <div
                        className={`h-2 rounded-full transition-all ${
                          isCurrent ? b.barClass : 'bg-white/[0.08]'
                        }`}
                      />
                      <p
                        className={`text-[10px] font-semibold leading-tight ${
                          isCurrent ? b.textClass : 'text-slate-500'
                        }`}
                      >
                        {b.label}
                      </p>
                      <p className="text-[10px] text-slate-500 tabular-nums">
                        {b.min}-{b.max}
                      </p>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {/* TAB 2: কেন এই স্কোর */}
        {activeTab === 'why' && (
          <div className="space-y-3">
            <p className="text-xs text-slate-400 px-1">
              মোট ১০০ পয়েন্ট ৫টি অংশ থেকে আপনার প্রকৃত তথ্য অনুযায়ী হিসাব করা হয়েছে।
            </p>

            {report.factors.map((factor) => {
              const Icon = getFactorIcon(factor.id);
              const pct = factor.maxPoints > 0
                ? Math.max(0, Math.min(100, Math.round((factor.earnedPoints / factor.maxPoints) * 100)))
                : 0;
              const barColor = getFactorBarColor(factor.status);
              const textColor = getFactorTextColor(factor.status);

              return (
                <div
                  key={factor.id}
                  className="p-4 rounded-2xl bg-[#0A132C] border border-white/[0.07] space-y-3"
                >
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-9 h-9 rounded-xl bg-[#111D3B] border border-[#D4AF37]/20 flex items-center justify-center text-[#E5C76B] shrink-0">
                        <Icon className="w-4 h-4" />
                      </div>
                      <div className="min-w-0">
                        <h3 className="text-sm font-semibold text-white leading-snug">
                          {factor.nameBn}
                        </h3>
                        <p className="text-[11px] text-slate-500">{factor.name}</p>
                      </div>
                    </div>

                    <div className="text-right shrink-0 tabular-nums">
                      <span className={`text-sm font-bold ${textColor}`}>
                        {factor.earnedPoints}
                      </span>
                      <span className="text-xs text-slate-500"> / {factor.maxPoints}</span>
                    </div>
                  </div>

                  {/* Thin Progress Bar */}
                  <div className="w-full h-1.5 rounded-full bg-white/[0.07] overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all duration-500 ${barColor}`}
                      style={{ width: `${pct}%` }}
                    />
                  </div>

                  {/* One-line real-data explanation */}
                  <p className="text-xs text-slate-300 leading-relaxed">
                    {factor.summary}
                  </p>

                  {/* Real verified items list only on verification factor */}
                  {factor.id === 'verification' && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 pt-1">
                      {report.verifiedItems.map((item) => (
                        <div
                          key={item.key}
                          className="flex items-center gap-2 text-xs"
                        >
                          {item.verified ? (
                            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                          ) : (
                            <Circle className="w-3.5 h-3.5 text-slate-600 shrink-0" />
                          )}
                          <span className={item.verified ? 'text-slate-200' : 'text-slate-500'}>
                            {item.labelBn}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {/* TAB 3: কীভাবে বাড়াব */}
        {activeTab === 'improve' && (
          <div className="space-y-3">
            <p className="text-xs text-slate-400 px-1">
              আপনার দুর্বল অংশগুলোর ওপর ভিত্তি করে নিচের পদক্ষেপগুলো সাজানো হয়েছে।
            </p>

            {report.improvementActions.length === 0 ? (
              <div className="p-6 rounded-2xl bg-[#0A132C] border border-[#D4AF37]/25 text-center space-y-2">
                <CheckCircle2 className="w-8 h-8 text-[#E5C76B] mx-auto" />
                <p className="text-sm font-semibold text-white">
                  আপনার সবগুলো অংশই খুব ভালো অবস্থায় আছে
                </p>
                <p className="text-xs text-slate-400">
                  সময়মতো পরিশোধ ও নিয়মিত সঞ্চয় চালিয়ে যান।
                </p>
              </div>
            ) : (
              report.improvementActions.map((act) => {
                const Icon = getFactorIcon(act.factorId);
                const actionLabel =
                  act.actionType === 'pay_due'
                    ? 'পরিশোধ করুন'
                    : act.actionType === 'deposit'
                    ? 'সঞ্চয় করুন'
                    : act.actionType === 'subscription'
                    ? 'প্ল্যান দেখুন'
                    : null;

                return (
                  <div
                    key={act.id}
                    className="p-4 rounded-2xl bg-[#0A132C] border border-white/[0.08] space-y-3"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-start gap-3 min-w-0">
                        <div className="w-9 h-9 rounded-xl bg-[#111D3B] border border-[#D4AF37]/25 flex items-center justify-center text-[#E5C76B] shrink-0 mt-0.5">
                          <Icon className="w-4 h-4" />
                        </div>
                        <div className="space-y-1 min-w-0">
                          <h3 className="text-sm font-semibold text-white leading-snug">
                            {act.titleBn}
                          </h3>
                          <p className="text-xs text-slate-400 leading-relaxed">
                            {act.reasonBn}
                          </p>
                        </div>
                      </div>

                      {act.pointsGain > 0 && (
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#D4AF37]/15 border border-[#D4AF37]/35 text-[#E5C76B] text-xs font-semibold shrink-0 tabular-nums">
                          <TrendingUp className="w-3 h-3" />
                          +{act.pointsGain} পয়েন্ট
                        </span>
                      )}
                    </div>

                    {onRequestAction && actionLabel && act.actionType !== 'profile' && (
                      <div className="flex justify-end pt-1">
                        <button
                          type="button"
                          onClick={() => {
                            onClose();
                            onRequestAction(act.actionType as 'pay_due' | 'deposit' | 'subscription');
                          }}
                          className="px-3.5 py-1.5 rounded-xl bg-[#111D3B] hover:bg-[#182952] border border-[#D4AF37]/30 text-[#E5C76B] text-xs font-semibold transition-colors cursor-pointer"
                        >
                          {actionLabel}
                        </button>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        )}
      </div>

      {/* Honest Simple Footer */}
      <div
        className={
          inlinePage
            ? 'px-4 py-3 rounded-2xl bg-[#0A132C] border border-white/[0.06] flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500'
            : 'px-5 py-3 bg-[#0A132C] border-t border-white/[0.06] flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 shrink-0'
        }
      >
        <div className="flex items-center gap-1.5">
          <ShieldCheck className="w-3.5 h-3.5 text-[#D4AF37]" />
          <span>T.U.T. Private Lending Authority</span>
        </div>
        <span>সর্বশেষ আপডেট: {lastUpdatedText}</span>
      </div>
    </motion.div>
  );

  if (inlinePage) {
    return shell;
  }

  return (
    <div className="fixed inset-0 z-[130] flex items-end sm:items-center justify-center p-0 sm:p-4 bg-slate-950/85 backdrop-blur-md">
      <div className="fixed inset-0" onClick={onClose} />
      {shell}
    </div>
  );
};
