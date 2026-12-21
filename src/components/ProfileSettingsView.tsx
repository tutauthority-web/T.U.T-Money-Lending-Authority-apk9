import React, { useMemo, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { format } from 'date-fns';
import {
  ArrowLeft,
  Award,
  Bell,
  BellOff,
  Check,
  ChevronRight,
  Copy,
  Cpu,
  CreditCard,
  Download,
  ExternalLink,
  FileText,
  Fingerprint,
  Globe,
  HelpCircle,
  Info,
  Lock,
  LogOut,
  MessageSquare,
  Palette,
  RefreshCw,
  Shield,
  ShieldCheck,
  Sparkles,
  TrendingUp,
  User,
  Wallet,
} from 'lucide-react';
import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';
const cn = (...inputs: ClassValue[]) => twMerge(clsx(inputs));
import { BkashLogo, NagadLogo } from './PaymentBrandLogos';
import { APP_BUILD, APP_VERSION, APP_VERSION_DISPLAY, type UpdateLevel } from '../config/appVersion';
import { APP_WHATS_NEW_BN, formatTakaEn } from '../i18n/translations';
import { useAppPreferences } from '../contexts/AppPreferencesContext';
import type { PushPlatform, NativineSdkStatus } from '../services/nativinePushService';

const SUBTAB_SESSION_KEY = 'tut_profile_subtab';

export type ProfileSubTab = 'profile' | 'settings';

export interface PwaUpdateSummary {
  runningVersion: string;
  runningBuild: number;
  level: UpdateLevel;
  hasWaitingWorker: boolean;
  targetVersion: string;
  targetBuild: number;
  changelog: string[];
  checkForUpdatesNow: () => Promise<void>;
  applyUpdateNow: () => Promise<void>;
}

export interface ProfileSettingsViewProps {
  profile: any;
  remainingDebtVal: number;
  wallets: any[];
  isAdmin: boolean;
  addToast?: (title: string, msg: string, type: 'success' | 'warning' | 'danger' | 'info') => void;
  onBackToHome: () => void;
  onEditProfile: () => void;
  onOpenQr: () => void;
  onOpenAdminPanel: () => void;
  onDownloadCard: () => void;
  onOpenChangePin: () => void;
  onOpenWallets: () => void;
  onOpenSecuritySettings: () => void;
  onOpenLoanHistory: () => void;
  onOpenVaultStatements: () => void;
  onOpenNotifications?: () => void;
  onOpenAdminUpdatePolicy?: () => void;
  onSignOut: () => void;
  pushStatus: NotificationPermission;
  pushPlatform: PushPlatform;
  sdkStatus: NativineSdkStatus;
  pushError: string | null;
  isSubscribingPush: boolean;
  onEnablePushNotifications?: () => void;
  onDisablePushNotifications?: () => void;
  onRecheckPushStatus?: () => void;
  pwaUpdateInfo?: PwaUpdateSummary;
}

import { calculateProfileCompleteness } from '../utils/profileCompleteness';
export { calculateProfileCompleteness };

function readInitialSubTab(): ProfileSubTab {
  try {
    const saved = sessionStorage.getItem(SUBTAB_SESSION_KEY);
    return saved === 'settings' ? 'settings' : 'profile';
  } catch {
    return 'profile';
  }
}

export const ProfileSettingsView: React.FC<ProfileSettingsViewProps> = ({
  profile,
  remainingDebtVal,
  wallets,
  isAdmin,
  addToast,
  onBackToHome,
  onEditProfile,
  onOpenQr,
  onOpenAdminPanel,
  onDownloadCard,
  onOpenChangePin,
  onOpenWallets,
  onOpenSecuritySettings,
  onOpenLoanHistory,
  onOpenVaultStatements,
  onOpenNotifications,
  onOpenAdminUpdatePolicy,
  onSignOut,
  pushStatus,
  pushPlatform,
  sdkStatus,
  pushError,
  isSubscribingPush,
  onEnablePushNotifications,
  onDisablePushNotifications,
  onRecheckPushStatus,
  pwaUpdateInfo,
}) => {
  const { language, theme, autoUpdate, setLanguage, setTheme, setAutoUpdate, t } = useAppPreferences();

  const [activeSubTab, setActiveSubTab] = useState<ProfileSubTab>(() => readInitialSubTab());
  const [slideDirection, setSlideDirection] = useState<number>(1);
  const [openProfileRow, setOpenProfileRow] = useState<string | null>(null);
  const [openSettingsRow, setOpenSettingsRow] = useState<string | null>(null);
  const [isCheckingUpdate, setIsCheckingUpdate] = useState(false);
  const [updateCheckFeedback, setUpdateCheckFeedback] = useState<'none' | 'latest' | 'available'>('none');

  const handleSelectSubTab = (next: ProfileSubTab) => {
    if (next === activeSubTab) return;
    setSlideDirection(next === 'settings' ? 1 : -1);
    setActiveSubTab(next);
    try {
      sessionStorage.setItem(SUBTAB_SESSION_KEY, next);
    } catch {
      // ignore sessionStorage failure
    }
  };

  const toggleProfileRow = (id: string) => {
    setOpenProfileRow((prev) => (prev === id ? null : id));
  };

  const toggleSettingsRow = (id: string) => {
    setOpenSettingsRow((prev) => (prev === id ? null : id));
  };

  const limit =
    profile.borrowingLimit ??
    (profile.subscriptionTier === 'gold'
      ? 2500
      : profile.subscriptionTier === 'silver'
      ? 1500
      : profile.subscriptionTier === 'bronze'
      ? 500
      : 0);

  const availableBorrow = Math.max(0, limit - remainingDebtVal);
  const usagePercent = limit > 0 ? Math.min(100, Math.round((remainingDebtVal / limit) * 100)) : 0;

  const joinedDate = useMemo(() => {
    try {
      if (profile.createdAt?.toDate) return format(profile.createdAt.toDate(), 'dd MMM yyyy');
      if (profile.createdAt?.seconds) return format(new Date(profile.createdAt.seconds * 1000), 'dd MMM yyyy');
      if (typeof profile.createdAt === 'string' && profile.createdAt.trim()) {
        const parsed = new Date(profile.createdAt);
        if (!Number.isNaN(parsed.getTime())) return format(parsed, 'dd MMM yyyy');
      }
    } catch {
      // fall through
    }
    return t('profile.notProvided');
  }, [profile.createdAt, t]);

  const tierDisplayName =
    profile.subscriptionTier === 'gold'
      ? t('home.planGold')
      : profile.subscriptionTier === 'silver'
      ? t('home.planSilver')
      : profile.subscriptionTier === 'bronze'
      ? t('home.planBronze')
      : t('home.planStandard');

  const tierColor =
    profile.subscriptionTier === 'gold'
      ? '#DFC07C'
      : profile.subscriptionTier === 'silver'
      ? '#CBD5E1'
      : profile.subscriptionTier === 'bronze'
      ? '#D39D73'
      : '#94A3B8';

  const completeness = calculateProfileCompleteness(profile);

  // Truthful NID & account verification status
  const cleanNid = typeof profile.nid === 'string' ? profile.nid.trim() : '';
  const hasNid = cleanNid.length > 0;
  const isAccountApproved = profile.status === 'approved';
  const isAccountRejected = profile.status === 'rejected';
  const isIdVerified = hasNid && isAccountApproved;

  const statusBadgeText = isIdVerified
    ? t('profile.idVerified')
    : isAccountRejected
    ? t('profile.idRejected')
    : hasNid
    ? t('profile.idAddedPending')
    : isAccountApproved
    ? t('profile.idApproved')
    : t('profile.idPending');

  const govIdSubtitle = isIdVerified
    ? t('profile.govIdSubApproved')
    : hasNid
    ? t('profile.govIdSubPending')
    : t('profile.govIdSubMissing');

  // Real update availability from pwaUpdateInfo
  const runningVersion = pwaUpdateInfo?.runningVersion || APP_VERSION;
  const runningBuild = pwaUpdateInfo?.runningBuild ?? APP_BUILD;
  const targetBuild = pwaUpdateInfo?.targetBuild ?? runningBuild;
  const hasServerUpdate = Boolean(
    pwaUpdateInfo &&
      (pwaUpdateInfo.hasWaitingWorker ||
        pwaUpdateInfo.level === 'mandatory' ||
        pwaUpdateInfo.level === 'recommended' ||
        pwaUpdateInfo.level === 'silent' ||
        targetBuild > runningBuild)
  );

  const handleCheckUpdate = async () => {
    setIsCheckingUpdate(true);
    setUpdateCheckFeedback('none');
    try {
      if (pwaUpdateInfo?.checkForUpdatesNow) {
        await pwaUpdateInfo.checkForUpdatesNow();
      }
      setUpdateCheckFeedback(hasServerUpdate ? 'available' : 'latest');
    } catch {
      setUpdateCheckFeedback('latest');
    } finally {
      setIsCheckingUpdate(false);
    }
  };

  const handleOpenAiSupport = () => {
    window.dispatchEvent(new CustomEvent('tut-open-ai-support'));
  };

  const rowDividerClass = 'divide-y divide-white/[0.06]';
  const groupedCardClass =
    'rounded-2xl bg-[#0B1222] border border-white/[0.08] overflow-hidden shadow-lg';

  const validityLabel =
    profile.subscriptionStatus === 'active' && profile.subscriptionExpiresAt
      ? `${t('home.statusActive')} · ${format(new Date(profile.subscriptionExpiresAt), 'dd MMM yyyy')}`
      : profile.subscriptionStatus === 'active'
      ? t('home.statusActive')
      : profile.subscriptionStatus === 'pending_approval'
      ? t('home.statusPending')
      : t('home.statusInactive');

  const pushSummaryText =
    pushStatus === 'granted'
      ? t('profile.enabled')
      : pushStatus === 'denied'
      ? t('profile.declined')
      : t('profile.disabled');

  const emailSummaryText =
    profile.emailNotificationsEnabled !== false ? t('profile.active') : t('profile.muted');

  const changelogItems =
    pwaUpdateInfo?.changelog && pwaUpdateInfo.changelog.length > 0
      ? pwaUpdateInfo.changelog
      : APP_WHATS_NEW_BN;

  return (
    <div className="w-full max-w-3xl space-y-4 text-left pb-24 md:pb-10 mx-auto">
      {/* Header */}
      <div className="flex items-center justify-between pb-2 border-b border-white/[0.07] gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            onClick={onBackToHome}
            className="md:hidden inline-flex items-center justify-center w-9 h-9 rounded-xl bg-[#0B1222] border border-white/10 text-slate-300 hover:text-white transition-colors cursor-pointer shrink-0"
            aria-label={t('nav.home')}
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <div className="min-w-0">
            <h1 className="text-base sm:text-lg font-bold text-white tracking-tight truncate">
              {t('profile.title')}
            </h1>
            <p className="text-xs text-slate-400 truncate leading-tight">
              {t('profile.subtitle')}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={onEditProfile}
          className="px-3 py-1.5 rounded-xl bg-[#0B1222] hover:bg-white/[0.06] border border-white/10 text-xs font-semibold text-slate-100 transition-colors cursor-pointer whitespace-nowrap shrink-0"
        >
          {t('profile.editProfile')}
        </button>
      </div>

      {/* Member Hero Card */}
      <div className="relative overflow-hidden rounded-2xl bg-[#0B1222] border border-[#D4AF37]/20 p-4 shadow-xl">
        <div className="pointer-events-none absolute -top-12 -right-12 w-36 h-36 rounded-full bg-[#D4AF37]/[0.07] blur-2xl" />
        <div className="relative flex items-center gap-3.5">
          <div
            className="relative w-14 h-14 rounded-full flex-shrink-0 flex items-center justify-center border-2 p-0.5"
            style={{ borderColor: tierColor }}
          >
            {profile.photoUrl ? (
              <img
                src={profile.photoUrl}
                alt={profile.name}
                className="w-full h-full object-cover rounded-full"
              />
            ) : (
              <div className="w-full h-full rounded-full bg-[#0A132C] flex items-center justify-center text-xl font-bold text-[#E5C76B]">
                {(profile.name || 'M').charAt(0).toUpperCase()}
              </div>
            )}
            <span
              className={cn(
                'absolute bottom-0 right-0 w-3.5 h-3.5 rounded-full border-2 border-[#0B1222]',
                isAccountApproved ? 'bg-emerald-500' : isAccountRejected ? 'bg-rose-500' : 'bg-amber-400'
              )}
            />
          </div>

          <div className="min-w-0 flex-1 space-y-1.5">
            <h2 className="text-base font-bold text-white tracking-tight truncate leading-tight">
              {profile.name}
            </h2>

            <div className="flex flex-wrap items-center gap-1.5">
              <span
                className={cn(
                  'inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded-md border leading-none',
                  isIdVerified
                    ? 'text-emerald-400 bg-emerald-500/10 border-emerald-500/25'
                    : isAccountRejected
                    ? 'text-rose-400 bg-rose-500/10 border-rose-500/25'
                    : 'text-amber-300 bg-amber-500/10 border-amber-500/25'
                )}
              >
                <ShieldCheck className="w-3 h-3" />
                {statusBadgeText}
              </span>

              <span
                className="inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded-md leading-none border"
                style={{
                  color: tierColor,
                  backgroundColor: `${tierColor}14`,
                  borderColor: `${tierColor}38`,
                }}
              >
                <Award className="w-3 h-3" />
                {tierDisplayName}
              </span>

              {profile.savingsProfileBadge && (
                <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-[#E5C76B] bg-[#D4AF37]/10 border border-[#D4AF37]/30 px-2 py-0.5 rounded-md leading-none">
                  <Sparkles className="w-3 h-3" />
                  {profile.savingsProfileBadge}
                </span>
              )}
            </div>
          </div>
        </div>

        <div className="relative mt-3 pt-2.5 border-t border-white/[0.06] flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 min-w-0">
            <span className="truncate">{profile.occupation || t('profile.memberRole')}</span>
            <span aria-hidden="true" className="text-slate-600">·</span>
            <span>
              {t('profile.joined')}: <span className="text-slate-200 font-medium">{joinedDate}</span>
            </span>
          </div>

          <button
            type="button"
            onClick={() => {
              if (profile.memberId) {
                navigator.clipboard.writeText(profile.memberId);
                addToast?.(
                  language === 'bn' ? 'কপি হয়েছে' : 'Copied',
                  profile.memberId,
                  'success'
                );
              }
            }}
            className="inline-flex items-center gap-1 font-mono text-[10.5px] text-slate-300 bg-white/[0.05] hover:bg-white/[0.09] border border-white/10 px-2 py-0.5 rounded-md transition-colors cursor-pointer"
          >
            <span>{profile.memberId || 'TUT-PENDING'}</span>
            <Copy className="w-3 h-3 text-[#E5C76B]" />
          </button>
        </div>
      </div>

      {/* Ledger Stats Summary */}
      <div className="rounded-2xl bg-[#0B1222] border border-white/[0.08] p-3.5 sm:p-4 space-y-3">
        <div className="grid grid-cols-3 gap-2 text-center">
          <div className="min-w-0">
            <span className="block text-[10px] font-medium text-slate-400 leading-tight">
              {t('profile.totalDeposits')}
            </span>
            <span className="text-sm sm:text-base font-bold font-mono tabular-nums text-emerald-400 mt-1 block">
              {formatTakaEn(profile.totalDeposit || 0)}
            </span>
          </div>
          <div className="min-w-0 border-x border-white/[0.06] px-1">
            <span className="block text-[10px] font-medium text-slate-400 leading-tight">
              {t('profile.outstandingDebt')}
            </span>
            <span
              className={cn(
                'text-sm sm:text-base font-bold font-mono tabular-nums mt-1 block',
                remainingDebtVal > 0 ? 'text-rose-400' : 'text-white'
              )}
            >
              {formatTakaEn(remainingDebtVal)}
            </span>
          </div>
          <div className="min-w-0">
            <span className="block text-[10px] font-medium text-slate-400 leading-tight">
              {t('profile.borrowCapacity')}
            </span>
            <span className="text-sm sm:text-base font-bold font-mono tabular-nums text-[#E5C76B] mt-1 block">
              {formatTakaEn(availableBorrow)}
            </span>
          </div>
        </div>

        <div className="space-y-1.5 pt-2 border-t border-white/[0.06]">
          <div className="flex items-center justify-between text-[11px] text-slate-400">
            <span>{t('profile.limitUsed')}</span>
            <span className="font-mono font-semibold text-slate-200 tabular-nums">{usagePercent}%</span>
          </div>
          <div className="h-1.5 w-full bg-white/[0.06] rounded-full overflow-hidden">
            <div
              className={cn(
                'h-full rounded-full transition-all duration-500',
                usagePercent > 75
                  ? 'bg-rose-500'
                  : 'bg-gradient-to-r from-[#D4AF37] to-[#E5C76B]'
              )}
              style={{ width: `${usagePercent}%` }}
            />
          </div>
        </div>
      </div>

      {/* Quick Actions (Above Two-Tab Bar) */}
      <div className="space-y-2">
        <h3 className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 px-1">
          {t('profile.quickActions')}
        </h3>
        <div
          className={cn(
            'grid gap-2',
            isAdmin ? 'grid-cols-3 sm:grid-cols-6' : 'grid-cols-5'
          )}
        >
          <button
            type="button"
            onClick={onEditProfile}
            className="flex flex-col items-center justify-center p-2.5 rounded-2xl bg-[#0B1222] border border-white/[0.07] hover:border-[#D4AF37]/35 transition-colors cursor-pointer group active:scale-95 text-center"
          >
            <div className="w-9 h-9 rounded-xl bg-blue-500/12 border border-blue-500/25 flex items-center justify-center text-blue-400 mb-1.5">
              <User className="w-4 h-4" />
            </div>
            <span className="text-[10.5px] font-medium text-slate-200 leading-tight">
              {t('profile.qaEdit')}
            </span>
          </button>

          <button
            type="button"
            onClick={onOpenQr}
            className="flex flex-col items-center justify-center p-2.5 rounded-2xl bg-[#0B1222] border border-white/[0.07] hover:border-[#D4AF37]/35 transition-colors cursor-pointer group active:scale-95 text-center"
          >
            <div className="w-9 h-9 rounded-xl bg-indigo-500/12 border border-indigo-500/25 flex items-center justify-center text-indigo-400 mb-1.5">
              <Fingerprint className="w-4 h-4" />
            </div>
            <span className="text-[10.5px] font-medium text-slate-200 leading-tight">
              {t('profile.qaQr')}
            </span>
          </button>

          {isAdmin && (
            <button
              type="button"
              onClick={onOpenAdminPanel}
              className="flex flex-col items-center justify-center p-2.5 rounded-2xl bg-[#0B1222] border border-[#D4AF37]/25 hover:border-[#D4AF37]/50 transition-colors cursor-pointer group active:scale-95 text-center"
            >
              <div className="w-9 h-9 rounded-xl bg-[#D4AF37]/15 border border-[#D4AF37]/35 flex items-center justify-center text-[#E5C76B] mb-1.5">
                <Cpu className="w-4 h-4" />
              </div>
              <span className="text-[10.5px] font-medium text-[#E5C76B] leading-tight">
                {t('profile.qaAdmin')}
              </span>
            </button>
          )}

          <button
            type="button"
            onClick={onDownloadCard}
            className="flex flex-col items-center justify-center p-2.5 rounded-2xl bg-[#0B1222] border border-white/[0.07] hover:border-[#D4AF37]/35 transition-colors cursor-pointer group active:scale-95 text-center"
          >
            <div className="w-9 h-9 rounded-xl bg-teal-500/12 border border-teal-500/25 flex items-center justify-center text-teal-400 mb-1.5">
              <Download className="w-4 h-4" />
            </div>
            <span className="text-[10.5px] font-medium text-slate-200 leading-tight">
              {t('profile.qaCard')}
            </span>
          </button>

          <button
            type="button"
            onClick={onOpenChangePin}
            className="flex flex-col items-center justify-center p-2.5 rounded-2xl bg-[#0B1222] border border-white/[0.07] hover:border-[#D4AF37]/35 transition-colors cursor-pointer group active:scale-95 text-center"
          >
            <div className="w-9 h-9 rounded-xl bg-purple-500/12 border border-purple-500/25 flex items-center justify-center text-purple-400 mb-1.5">
              <Lock className="w-4 h-4" />
            </div>
            <span className="text-[10.5px] font-medium text-slate-200 leading-tight">
              {t('profile.qaPin')}
            </span>
          </button>

          <button
            type="button"
            onClick={onOpenWallets}
            className="flex flex-col items-center justify-center p-2.5 rounded-2xl bg-[#0B1222] border border-white/[0.07] hover:border-[#D4AF37]/35 transition-colors cursor-pointer group active:scale-95 text-center"
          >
            <div className="w-9 h-9 rounded-xl bg-pink-500/12 border border-pink-500/25 flex items-center justify-center text-pink-400 mb-1.5">
              <CreditCard className="w-4 h-4" />
            </div>
            <span className="text-[10.5px] font-medium text-slate-200 leading-tight">
              {t('profile.qaWallets')}
            </span>
          </button>
        </div>
      </div>

      {/* Segmented Two-Tab Control Bar (Sliding Gold Pill) */}
      <div
        role="tablist"
        aria-label="Profile and App Settings tabs"
        className="relative grid grid-cols-2 p-1 rounded-2xl bg-[#0A132C] border border-white/[0.09] shadow-inner select-none"
      >
        <div
          aria-hidden="true"
          className="absolute top-1 bottom-1 left-1 w-[calc(50%-4px)] rounded-xl bg-[#D4AF37] shadow-[0_4px_14px_rgba(212,175,55,0.28)] transition-transform duration-300 ease-out"
          style={{
            transform: activeSubTab === 'settings' ? 'translateX(100%)' : 'translateX(0%)',
          }}
        />
        <button
          type="button"
          role="tab"
          aria-selected={activeSubTab === 'profile'}
          onClick={() => handleSelectSubTab('profile')}
          className={cn(
            'relative z-10 py-2.5 px-3 rounded-xl text-xs sm:text-sm font-bold transition-colors duration-200 cursor-pointer flex items-center justify-center gap-1.5',
            activeSubTab === 'profile' ? 'text-[#040814]' : 'text-slate-300 hover:text-white'
          )}
        >
          <User className="w-4 h-4" />
          <span>{t('profile.tabProfile')}</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeSubTab === 'settings'}
          onClick={() => handleSelectSubTab('settings')}
          className={cn(
            'relative z-10 py-2.5 px-3 rounded-xl text-xs sm:text-sm font-bold transition-colors duration-200 cursor-pointer flex items-center justify-center gap-1.5',
            activeSubTab === 'settings' ? 'text-[#040814]' : 'text-slate-300 hover:text-white'
          )}
        >
          <Palette className="w-4 h-4" />
          <span>{t('profile.tabAppSettings')}</span>
        </button>
      </div>

      {/* Animated Content Switch */}
      <AnimatePresence mode="wait" initial={false}>
        {activeSubTab === 'profile' ? (
          <motion.div
            key="subtab-profile"
            initial={{ opacity: 0, x: slideDirection > 0 ? 18 : -18 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: slideDirection > 0 ? -18 : 18 }}
            transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
            className="space-y-4"
          >
            <div className="flex items-center justify-between px-1">
              <h3 className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                {t('profile.sectionTitle')}
              </h3>
              <span className="text-[11px] font-medium text-slate-400">
                {t('profile.profileCompletion')}:{' '}
                <span className="font-mono font-semibold text-[#E5C76B]">{completeness}%</span>
              </span>
            </div>

            {/* Single Grouped Card List (Profile Side) */}
            <div className={cn(groupedCardClass, rowDividerClass)}>
              {/* 1. Personal Information */}
              <div>
                <button
                  type="button"
                  onClick={() => toggleProfileRow('personal')}
                  className="w-full px-4 py-3.5 flex items-center gap-3.5 hover:bg-white/[0.025] transition-colors cursor-pointer text-left"
                >
                  <div className="w-10 h-10 rounded-xl bg-blue-500/12 border border-blue-500/25 flex items-center justify-center text-blue-400 shrink-0">
                    <User className="w-5 h-5" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="text-sm font-semibold text-white leading-snug">
                      {t('profile.personalInfo')}
                    </div>
                    <div className="text-xs text-slate-400 leading-snug">
                      {t('profile.personalInfoSub')}
                    </div>
                  </div>
                  <ChevronRight
                    className={cn(
                      'w-4 h-4 text-slate-500 transition-transform duration-200 shrink-0',
                      openProfileRow === 'personal' && 'rotate-90 text-[#E5C76B]'
                    )}
                  />
                </button>
                {openProfileRow === 'personal' && (
                  <div className="px-4 pb-4 pt-1 border-t border-white/[0.05] space-y-2 text-xs">
                    {[
                      [t('profile.fatherName'), profile.fatherName || t('profile.notProvided')],
                      [t('profile.motherName'), profile.motherName || t('profile.notProvided')],
                      [t('profile.dob'), profile.dob || t('profile.notProvided')],
                      [t('profile.bloodGroup'), profile.bloodGroup || t('profile.notProvided')],
                      [t('profile.occupation'), profile.occupation || t('profile.memberRole')],
                      [t('profile.phone'), profile.phone || t('profile.notProvided')],
                      [t('profile.email'), profile.email || t('profile.notProvided')],
                      [t('profile.address'), profile.address || t('profile.notProvided')],
                      [t('profile.permanentAddress'), profile.permanentAddress || t('profile.sameAsPresent')],
                      [t('profile.emergencyContact'), profile.emergencyContact || t('profile.notProvided')],
                      [t('profile.referenceContact'), profile.referenceContact || t('profile.notProvided')],
                    ].map(([label, val]) => (
                      <div key={String(label)} className="flex justify-between items-start gap-4 py-1 border-b border-white/[0.04] last:border-b-0">
                        <span className="text-slate-400 shrink-0">{label}</span>
                        <span className="text-slate-100 font-medium text-right break-words max-w-[60%]">
                          {val}
                        </span>
                      </div>
                    ))}
                    <button
                      type="button"
                      onClick={onEditProfile}
                      className="w-full mt-2 py-2 rounded-xl bg-white/[0.05] hover:bg-white/[0.09] border border-white/10 text-xs font-semibold text-[#E5C76B] cursor-pointer transition-colors"
                    >
                      {t('profile.editProfile')}
                    </button>
                  </div>
                )}
              </div>

              {/* 2. Government ID Verification */}
              <div>
                <button
                  type="button"
                  onClick={() => toggleProfileRow('govid')}
                  className="w-full px-4 py-3.5 flex items-center gap-3.5 hover:bg-white/[0.025] transition-colors cursor-pointer text-left"
                >
                  <div className="w-10 h-10 rounded-xl bg-emerald-500/12 border border-emerald-500/25 flex items-center justify-center text-emerald-400 shrink-0">
                    <ShieldCheck className="w-5 h-5" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="text-sm font-semibold text-white leading-snug">
                      {t('profile.govId')}
                    </div>
                    <div className="text-xs text-slate-400 leading-snug">{govIdSubtitle}</div>
                  </div>
                  <ChevronRight
                    className={cn(
                      'w-4 h-4 text-slate-500 transition-transform duration-200 shrink-0',
                      openProfileRow === 'govid' && 'rotate-90 text-[#E5C76B]'
                    )}
                  />
                </button>
                {openProfileRow === 'govid' && (
                  <div className="px-4 pb-4 pt-2 border-t border-white/[0.05] space-y-2.5 text-xs">
                    <div className="flex justify-between items-center gap-3 py-1 border-b border-white/[0.04]">
                      <span className="text-slate-400">{t('profile.nidLabel')}</span>
                      <span className={cn('font-mono font-semibold', hasNid ? 'text-white' : 'text-amber-300')}>
                        {hasNid ? cleanNid : t('profile.idMissing')}
                      </span>
                    </div>
                    <div className="flex justify-between items-center gap-3 py-1">
                      <span className="text-slate-400">{t('profile.verificationStatus')}</span>
                      <span
                        className={cn(
                          'text-[11px] font-semibold px-2 py-0.5 rounded-md border',
                          isIdVerified
                            ? 'text-emerald-400 bg-emerald-500/10 border-emerald-500/25'
                            : isAccountRejected
                            ? 'text-rose-400 bg-rose-500/10 border-rose-500/25'
                            : 'text-amber-300 bg-amber-500/10 border-amber-500/25'
                        )}
                      >
                        {statusBadgeText}
                      </span>
                    </div>
                    {!hasNid && (
                      <button
                        type="button"
                        onClick={onEditProfile}
                        className="w-full py-2 rounded-xl bg-white/[0.05] hover:bg-white/[0.09] border border-white/10 text-xs font-semibold text-[#E5C76B] cursor-pointer transition-colors"
                      >
                        {t('profile.editProfile')}
                      </button>
                    )}
                  </div>
                )}
              </div>

              {/* 3. Membership & Limits */}
              <div>
                <button
                  type="button"
                  onClick={() => toggleProfileRow('membership')}
                  className="w-full px-4 py-3.5 flex items-center gap-3.5 hover:bg-white/[0.025] transition-colors cursor-pointer text-left"
                >
                  <div className="w-10 h-10 rounded-xl bg-amber-500/12 border border-amber-500/25 flex items-center justify-center text-amber-400 shrink-0">
                    <TrendingUp className="w-5 h-5" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="text-sm font-semibold text-white leading-snug">
                      {t('profile.membershipLimits')}
                    </div>
                    <div className="text-xs text-slate-400 leading-snug">
                      {tierDisplayName} · {formatTakaEn(limit)}
                    </div>
                  </div>
                  <ChevronRight
                    className={cn(
                      'w-4 h-4 text-slate-500 transition-transform duration-200 shrink-0',
                      openProfileRow === 'membership' && 'rotate-90 text-[#E5C76B]'
                    )}
                  />
                </button>
                {openProfileRow === 'membership' && (
                  <div className="px-4 pb-4 pt-2 border-t border-white/[0.05] space-y-2 text-xs">
                    <div className="flex justify-between items-center py-1 border-b border-white/[0.04]">
                      <span className="text-slate-400">{t('profile.activeTier')}</span>
                      <span className="font-semibold" style={{ color: tierColor }}>
                        {tierDisplayName}
                      </span>
                    </div>
                    <div className="flex justify-between items-center py-1 border-b border-white/[0.04]">
                      <span className="text-slate-400">{t('profile.borrowLimit')}</span>
                      <span className="font-mono font-semibold text-white">{formatTakaEn(limit)}</span>
                    </div>
                    <div className="flex justify-between items-center py-1 border-b border-white/[0.04]">
                      <span className="text-slate-400">{t('profile.validity')}</span>
                      <span className="font-medium text-slate-100">{validityLabel}</span>
                    </div>
                    <div className="flex justify-between items-center py-1 border-b border-white/[0.04]">
                      <span className="text-slate-400">{t('profile.serviceFeeModel')}</span>
                      <span className="font-semibold text-emerald-400">{t('profile.zeroInterest')}</span>
                    </div>
                    <div className="pt-1 grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={onOpenLoanHistory}
                        className="py-2 px-3 rounded-xl bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.08] text-xs font-medium text-slate-200 flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                      >
                        <TrendingUp className="w-3.5 h-3.5 text-[#E5C76B]" />
                        <span>{t('profile.loanHistory')}</span>
                      </button>
                      <button
                        type="button"
                        onClick={onOpenVaultStatements}
                        className="py-2 px-3 rounded-xl bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.08] text-xs font-medium text-slate-200 flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                      >
                        <FileText className="w-3.5 h-3.5 text-[#E5C76B]" />
                        <span>{t('profile.ledgerStatements')}</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* 4. Security & Sessions */}
              <div>
                <button
                  type="button"
                  onClick={() => toggleProfileRow('security')}
                  className="w-full px-4 py-3.5 flex items-center gap-3.5 hover:bg-white/[0.025] transition-colors cursor-pointer text-left"
                >
                  <div className="w-10 h-10 rounded-xl bg-purple-500/12 border border-purple-500/25 flex items-center justify-center text-purple-400 shrink-0">
                    <Lock className="w-5 h-5" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="text-sm font-semibold text-white leading-snug">
                      {t('profile.securitySessions')}
                    </div>
                    <div className="text-xs text-slate-400 leading-snug">
                      {t('profile.securitySub')}
                    </div>
                  </div>
                  <ChevronRight
                    className={cn(
                      'w-4 h-4 text-slate-500 transition-transform duration-200 shrink-0',
                      openProfileRow === 'security' && 'rotate-90 text-[#E5C76B]'
                    )}
                  />
                </button>
                {openProfileRow === 'security' && (
                  <div className="px-4 pb-4 pt-2 border-t border-white/[0.05] space-y-2.5 text-xs">
                    <div className="flex justify-between items-center py-1 border-b border-white/[0.04]">
                      <span className="text-slate-400">{t('profile.profileCompletion')}</span>
                      <span className="font-mono font-semibold text-[#E5C76B]">{completeness}%</span>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={onOpenSecuritySettings}
                        className="py-2 px-3 rounded-xl bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.08] text-xs font-medium text-slate-200 flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                      >
                        <Shield className="w-3.5 h-3.5 text-purple-400" />
                        <span>{t('profile.securitySettings')}</span>
                      </button>
                      <button
                        type="button"
                        onClick={onOpenChangePin}
                        className="py-2 px-3 rounded-xl bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.08] text-xs font-medium text-slate-200 flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                      >
                        <Lock className="w-3.5 h-3.5 text-[#E5C76B]" />
                        <span>{t('profile.changePin')}</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* 5. Linked Payment Wallets */}
              <div>
                <button
                  type="button"
                  onClick={() => toggleProfileRow('wallets')}
                  className="w-full px-4 py-3.5 flex items-center gap-3.5 hover:bg-white/[0.025] transition-colors cursor-pointer text-left"
                >
                  <div className="w-10 h-10 rounded-xl bg-pink-500/12 border border-pink-500/25 flex items-center justify-center text-pink-400 shrink-0">
                    <Wallet className="w-5 h-5" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="text-sm font-semibold text-white leading-snug">
                      {t('profile.linkedWallets')}
                    </div>
                    <div className="text-xs text-slate-400 leading-snug">
                      {t('profile.linkedWalletsSub')}
                    </div>
                  </div>
                  <ChevronRight
                    className={cn(
                      'w-4 h-4 text-slate-500 transition-transform duration-200 shrink-0',
                      openProfileRow === 'wallets' && 'rotate-90 text-[#E5C76B]'
                    )}
                  />
                </button>
                {openProfileRow === 'wallets' && (
                  <div className="px-4 pb-4 pt-2 border-t border-white/[0.05] space-y-2 text-xs">
                    {wallets.length === 0 ? (
                      <p className="text-slate-400 text-center py-2">{t('profile.noWallets')}</p>
                    ) : (
                      wallets.map((w) => {
                        const isbKash = w.provider === 'bKash';
                        const maskNum =
                          typeof w.mobileNumber === 'string' && w.mobileNumber.length >= 7
                            ? `${w.mobileNumber.slice(0, 3)}***${w.mobileNumber.slice(-4)}`
                            : w.mobileNumber;
                        return (
                          <div
                            key={w.id}
                            className="flex items-center justify-between py-1.5 border-b border-white/[0.04]"
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              {isbKash ? <BkashLogo size="xs" /> : <NagadLogo size="xs" />}
                              <div className="min-w-0">
                                <div className="font-semibold text-white truncate">
                                  {w.provider} {w.isDefault ? '★' : ''}
                                </div>
                                <div className="text-[11px] font-mono text-slate-400">{maskNum}</div>
                              </div>
                            </div>
                            <span
                              className={cn(
                                'text-[10px] font-semibold px-2 py-0.5 rounded-md border',
                                w.isVerified
                                  ? 'text-emerald-400 bg-emerald-500/10 border-emerald-500/25'
                                  : 'text-amber-300 bg-amber-500/10 border-amber-500/25'
                              )}
                            >
                              {w.isVerified ? t('home.statusActive') : t('home.statusPending')}
                            </span>
                          </div>
                        );
                      })
                    )}

                    <div className="flex items-center justify-between py-1.5 border-b border-white/[0.04]">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div className="w-6 h-6 rounded-md bg-emerald-700/80 flex items-center justify-center text-white font-bold text-xs shrink-0">
                          ৳
                        </div>
                        <div className="min-w-0">
                          <div className="font-semibold text-white">{t('profile.cashLedger')}</div>
                          <div className="text-[11px] text-slate-400">{t('profile.cashLedgerSub')}</div>
                        </div>
                      </div>
                      <span className="text-[10px] font-semibold text-slate-300 bg-white/[0.05] border border-white/10 px-2 py-0.5 rounded-md">
                        {t('profile.alwaysAvailable')}
                      </span>
                    </div>

                    <button
                      type="button"
                      onClick={onOpenWallets}
                      className="w-full py-2 rounded-xl bg-white/[0.05] hover:bg-white/[0.09] border border-white/10 text-xs font-semibold text-[#E5C76B] cursor-pointer transition-colors"
                    >
                      {t('profile.managePayments')}
                    </button>
                  </div>
                )}
              </div>

              {/* 6. Notifications & Push Alerts */}
              <div>
                <button
                  type="button"
                  onClick={() => toggleProfileRow('notifications')}
                  className="w-full px-4 py-3.5 flex items-center gap-3.5 hover:bg-white/[0.025] transition-colors cursor-pointer text-left"
                >
                  <div
                    className={cn(
                      'w-10 h-10 rounded-xl border flex items-center justify-center shrink-0',
                      pushStatus === 'granted'
                        ? 'bg-emerald-500/12 border-emerald-500/25 text-emerald-400'
                        : pushStatus === 'denied'
                        ? 'bg-rose-500/12 border-rose-500/25 text-rose-400'
                        : 'bg-sky-500/12 border-sky-500/25 text-sky-400'
                    )}
                  >
                    {pushStatus === 'denied' ? (
                      <BellOff className="w-5 h-5" />
                    ) : (
                      <Bell className="w-5 h-5" />
                    )}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="text-sm font-semibold text-white leading-snug">
                      {t('profile.notificationsAlerts')}
                    </div>
                    <div className="text-xs text-slate-400 leading-snug">
                      {pushSummaryText} · {t('profile.emailAlerts')}: {emailSummaryText}
                    </div>
                  </div>
                  <ChevronRight
                    className={cn(
                      'w-4 h-4 text-slate-500 transition-transform duration-200 shrink-0',
                      openProfileRow === 'notifications' && 'rotate-90 text-[#E5C76B]'
                    )}
                  />
                </button>
                {openProfileRow === 'notifications' && (
                  <div className="px-4 pb-4 pt-2 border-t border-white/[0.05] space-y-2.5 text-xs">
                    <div className="flex items-center justify-between gap-3 py-1 border-b border-white/[0.04]">
                      <div>
                        <span className="text-slate-300 font-medium block">{t('profile.pushStatus')}</span>
                        <span
                          className={cn(
                            'text-[11px] font-semibold',
                            pushStatus === 'granted'
                              ? 'text-emerald-400'
                              : pushStatus === 'denied'
                              ? 'text-rose-400'
                              : 'text-slate-400'
                          )}
                        >
                          {sdkStatus === 'error' ? 'Unavailable' : pushSummaryText}
                        </span>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        {pushStatus === 'granted' ? (
                          <>
                            <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-400">
                              <Check className="w-3.5 h-3.5" /> {t('profile.enabled')}
                            </span>
                            {(pushPlatform === 'nativine-android' || pushPlatform === 'nativine-ios') &&
                              onDisablePushNotifications && (
                                <button
                                  type="button"
                                  disabled={isSubscribingPush}
                                  onClick={onDisablePushNotifications}
                                  className="px-2.5 py-1 rounded-lg bg-white/[0.06] hover:bg-white/10 border border-white/10 text-[11px] font-medium text-slate-200 cursor-pointer disabled:opacity-50"
                                >
                                  {t('profile.disabled')}
                                </button>
                              )}
                          </>
                        ) : pushStatus === 'denied' && onRecheckPushStatus ? (
                          <button
                            type="button"
                            disabled={isSubscribingPush}
                            onClick={onRecheckPushStatus}
                            className="px-2.5 py-1.5 rounded-lg bg-white/[0.06] hover:bg-white/10 border border-white/10 text-[11px] font-medium text-slate-200 flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                          >
                            <RefreshCw className={cn('w-3 h-3', isSubscribingPush && 'animate-spin')} />
                            <span>{t('profile.recheck')}</span>
                          </button>
                        ) : onEnablePushNotifications ? (
                          <button
                            type="button"
                            disabled={isSubscribingPush}
                            onClick={onEnablePushNotifications}
                            className="px-3 py-1.5 rounded-lg bg-[#D4AF37] hover:bg-[#E5C76B] text-[#040814] text-[11px] font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                          >
                            {isSubscribingPush && <RefreshCw className="w-3 h-3 animate-spin" />}
                            <span>{t('profile.enablePush')}</span>
                          </button>
                        ) : null}
                      </div>
                    </div>

                    {pushError && (
                      <div className="px-3 py-2 rounded-xl bg-amber-500/10 border border-amber-500/20 text-[11px] text-amber-200">
                        {pushError}
                      </div>
                    )}

                    <div className="flex items-center justify-between py-1 border-b border-white/[0.04]">
                      <span className="text-slate-400">{t('profile.emailAlerts')}</span>
                      <span
                        className={cn(
                          'font-semibold',
                          profile.emailNotificationsEnabled !== false
                            ? 'text-emerald-400'
                            : 'text-slate-400'
                        )}
                      >
                        {emailSummaryText}
                      </span>
                    </div>

                    {onOpenNotifications && (
                      <button
                        type="button"
                        onClick={onOpenNotifications}
                        className="w-full py-2 rounded-xl bg-white/[0.05] hover:bg-white/[0.09] border border-white/10 text-xs font-semibold text-[#E5C76B] cursor-pointer transition-colors"
                      >
                        {t('profile.openNotifications')}
                      </button>
                    )}
                  </div>
                )}
              </div>
            </div>

            {/* Log Out at the VERY BOTTOM of Profile tab */}
            <div className="pt-2">
              <button
                type="button"
                onClick={onSignOut}
                className="w-full py-3.5 px-4 rounded-2xl bg-rose-500/10 hover:bg-rose-500/15 border border-rose-500/30 text-rose-400 text-sm font-bold flex items-center justify-center gap-2 transition-colors cursor-pointer active:scale-[0.99]"
              >
                <LogOut className="w-4 h-4" />
                <span>{t('profile.logout')}</span>
              </button>
              <p className="text-[11px] text-slate-500 text-center mt-1.5">
                {t('profile.logoutHint')}
              </p>
            </div>
          </motion.div>
        ) : (
          <motion.div
            key="subtab-settings"
            initial={{ opacity: 0, x: slideDirection > 0 ? 18 : -18 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: slideDirection > 0 ? -18 : 18 }}
            transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
            className="space-y-4"
          >
            <div className="px-1">
              <h3 className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                {t('settings.sectionTitle')}
              </h3>
            </div>

            {/* Single Grouped Card List (App Settings Side — Gold Icons) */}
            <div className={cn(groupedCardClass, rowDividerClass)}>
              {/* a) Language */}
              <div className="px-4 py-3.5 flex flex-wrap sm:flex-nowrap items-center justify-between gap-3">
                <div className="flex items-center gap-3.5 min-w-0 flex-1">
                  <div className="w-10 h-10 rounded-xl bg-[#D4AF37]/12 border border-[#D4AF37]/30 flex items-center justify-center text-[#E5C76B] shrink-0">
                    <Globe className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-white leading-snug">
                      {t('settings.language')}
                    </div>
                    <div className="text-xs text-slate-400 leading-snug">
                      {t('settings.languageSub')}
                    </div>
                  </div>
                </div>

                <div className="flex items-center p-1 rounded-xl bg-black/35 border border-white/10 shrink-0">
                  <button
                    type="button"
                    onClick={() => setLanguage('en')}
                    className={cn(
                      'px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer',
                      language === 'en'
                        ? 'bg-[#D4AF37] text-[#040814] shadow-sm'
                        : 'text-slate-300 hover:text-white'
                    )}
                  >
                    English
                  </button>
                  <button
                    type="button"
                    onClick={() => setLanguage('bn')}
                    className={cn(
                      'px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer',
                      language === 'bn'
                        ? 'bg-[#D4AF37] text-[#040814] shadow-sm'
                        : 'text-slate-300 hover:text-white'
                    )}
                  >
                    বাংলা
                  </button>
                </div>
              </div>

              {/* b) Theme (Strictly Navy Gold & Pure Black only) */}
              <div className="px-4 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-center gap-3.5 min-w-0">
                  <div className="w-10 h-10 rounded-xl bg-[#D4AF37]/12 border border-[#D4AF37]/30 flex items-center justify-center text-[#E5C76B] shrink-0">
                    <Palette className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-white leading-snug">
                      {t('settings.theme')}
                    </div>
                    <div className="text-xs text-slate-400 leading-snug">
                      {t('settings.themeSub')}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-3 pl-13 sm:pl-0 shrink-0">
                  {/* Navy Gold */}
                  <button
                    type="button"
                    onClick={() => setTheme('navy-gold')}
                    className={cn(
                      'flex items-center gap-2 px-2.5 py-1.5 rounded-xl border transition-all cursor-pointer',
                      theme === 'navy-gold'
                        ? 'border-[#D4AF37] bg-[#D4AF37]/10'
                        : 'border-white/10 hover:border-white/25'
                    )}
                    aria-pressed={theme === 'navy-gold'}
                  >
                    <span
                      className="relative w-7 h-7 rounded-full border-2 border-[#D4AF37] flex items-center justify-center shrink-0"
                      style={{ backgroundColor: '#0A132C' }}
                    >
                      {theme === 'navy-gold' && (
                        <Check className="w-3.5 h-3.5 text-[#E5C76B]" strokeWidth={3} />
                      )}
                    </span>
                    <span className="text-xs font-semibold text-slate-100 whitespace-nowrap">
                      {t('settings.themeNavyGold')}
                    </span>
                  </button>

                  {/* Pure Black */}
                  <button
                    type="button"
                    onClick={() => setTheme('pure-black')}
                    className={cn(
                      'flex items-center gap-2 px-2.5 py-1.5 rounded-xl border transition-all cursor-pointer',
                      theme === 'pure-black'
                        ? 'border-[#D4AF37] bg-[#D4AF37]/10'
                        : 'border-white/10 hover:border-white/25'
                    )}
                    aria-pressed={theme === 'pure-black'}
                  >
                    <span
                      className="relative w-7 h-7 rounded-full border-2 border-[#D4AF37] flex items-center justify-center shrink-0"
                      style={{ backgroundColor: '#000000' }}
                    >
                      {theme === 'pure-black' && (
                        <Check className="w-3.5 h-3.5 text-[#E5C76B]" strokeWidth={3} />
                      )}
                    </span>
                    <span className="text-xs font-semibold text-slate-100 whitespace-nowrap">
                      {t('settings.themePureBlack')}
                    </span>
                  </button>
                </div>
              </div>

              {/* c) App Update */}
              <div>
                <button
                  type="button"
                  onClick={() => toggleSettingsRow('update')}
                  className="w-full px-4 py-3.5 flex items-center gap-3.5 hover:bg-white/[0.025] transition-colors cursor-pointer text-left"
                >
                  <div className="w-10 h-10 rounded-xl bg-[#D4AF37]/12 border border-[#D4AF37]/30 flex items-center justify-center text-[#E5C76B] shrink-0">
                    <RefreshCw className="w-5 h-5" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-sm font-semibold text-white leading-snug">
                        {t('settings.appUpdate')}
                      </span>
                      <span
                        className={cn(
                          'text-[10px] font-bold px-2 py-0.5 rounded-md border leading-none',
                          hasServerUpdate
                            ? 'text-amber-300 bg-amber-500/12 border-amber-500/30'
                            : 'text-emerald-400 bg-emerald-500/12 border-emerald-500/30'
                        )}
                      >
                        {hasServerUpdate
                          ? t('settings.statusUpdateAvailable')
                          : t('settings.statusLatest')}
                      </span>
                    </div>
                    <div className="text-xs text-slate-400 leading-snug mt-0.5 font-mono">
                      Version {runningVersion} (Build {runningBuild})
                    </div>
                  </div>
                  <ChevronRight
                    className={cn(
                      'w-4 h-4 text-slate-500 transition-transform duration-200 shrink-0',
                      openSettingsRow === 'update' && 'rotate-90 text-[#E5C76B]'
                    )}
                  />
                </button>

                {openSettingsRow === 'update' && (
                  <div className="px-4 pb-4 pt-2.5 border-t border-white/[0.05] space-y-3 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <button
                        type="button"
                        disabled={isCheckingUpdate}
                        onClick={handleCheckUpdate}
                        className="px-3.5 py-2 rounded-xl bg-[#D4AF37] hover:bg-[#E5C76B] text-[#040814] text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-60 transition-colors"
                      >
                        <RefreshCw className={cn('w-3.5 h-3.5', isCheckingUpdate && 'animate-spin')} />
                        <span>
                          {isCheckingUpdate
                            ? t('settings.checking')
                            : t('settings.checkForUpdate')}
                        </span>
                      </button>

                      {hasServerUpdate && pwaUpdateInfo?.applyUpdateNow && (
                        <button
                          type="button"
                          onClick={pwaUpdateInfo.applyUpdateNow}
                          className="px-3.5 py-2 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/35 text-emerald-300 text-xs font-bold cursor-pointer transition-colors"
                        >
                          {t('settings.applyUpdate')}
                        </button>
                      )}
                    </div>

                    {updateCheckFeedback !== 'none' && (
                      <p
                        className={cn(
                          'text-xs font-medium',
                          updateCheckFeedback === 'available'
                            ? 'text-amber-300'
                            : 'text-emerald-400'
                        )}
                      >
                        {updateCheckFeedback === 'available'
                          ? t('settings.updateFoundMsg')
                          : t('settings.upToDateMsg')}
                      </p>
                    )}

                    {/* Auto Update Toggle */}
                    <div className="flex items-center justify-between gap-3 py-2 border-y border-white/[0.06]">
                      <div>
                        <div className="text-xs font-semibold text-white">
                          {t('settings.autoUpdate')}
                        </div>
                        <div className="text-[11px] text-slate-400">
                          {t('settings.autoUpdateSub')}
                        </div>
                      </div>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={autoUpdate}
                        onClick={() => setAutoUpdate(!autoUpdate)}
                        className={cn(
                          'relative w-11 h-6 rounded-full transition-colors duration-200 cursor-pointer shrink-0 border',
                          autoUpdate
                            ? 'bg-[#D4AF37] border-[#E5C76B]'
                            : 'bg-slate-800 border-white/15'
                        )}
                      >
                        <span
                          className={cn(
                            'absolute top-0.5 left-0.5 w-4.5 h-4.5 rounded-full bg-[#040814] transition-transform duration-200',
                            autoUpdate ? 'translate-x-5' : 'translate-x-0 bg-slate-300'
                          )}
                        />
                      </button>
                    </div>

                    {/* What's New Changelog in Bangla */}
                    <div className="space-y-1.5">
                      <div className="text-xs font-semibold text-[#E5C76B]">
                        {t('settings.whatsNew')}
                      </div>
                      <ul className="space-y-1.5 text-[11.5px] text-slate-300 leading-relaxed">
                        {changelogItems.map((line, idx) => (
                          <li key={idx} className="flex items-start gap-2">
                            <span className="w-1.5 h-1.5 rounded-full bg-[#D4AF37] mt-1.5 shrink-0" />
                            <span>{line}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  </div>
                )}
              </div>

              {/* d) Notifications */}
              <button
                type="button"
                onClick={() => {
                  if (onOpenNotifications) {
                    onOpenNotifications();
                  } else {
                    handleSelectSubTab('profile');
                    setOpenProfileRow('notifications');
                  }
                }}
                className="w-full px-4 py-3.5 flex items-center gap-3.5 hover:bg-white/[0.025] transition-colors cursor-pointer text-left"
              >
                <div className="w-10 h-10 rounded-xl bg-[#D4AF37]/12 border border-[#D4AF37]/30 flex items-center justify-center text-[#E5C76B] shrink-0">
                  <Bell className="w-5 h-5" />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="text-sm font-semibold text-white leading-snug">
                    {t('settings.notifications')}
                  </div>
                  <div className="text-xs text-slate-400 leading-snug">
                    {t('settings.notificationsSub')}
                  </div>
                </div>
                <ChevronRight className="w-4 h-4 text-slate-500 shrink-0" />
              </button>

              {/* e) Help & Support */}
              <div>
                <button
                  type="button"
                  onClick={() => toggleSettingsRow('help')}
                  className="w-full px-4 py-3.5 flex items-center gap-3.5 hover:bg-white/[0.025] transition-colors cursor-pointer text-left"
                >
                  <div className="w-10 h-10 rounded-xl bg-[#D4AF37]/12 border border-[#D4AF37]/30 flex items-center justify-center text-[#E5C76B] shrink-0">
                    <HelpCircle className="w-5 h-5" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="text-sm font-semibold text-white leading-snug">
                      {t('settings.helpSupport')}
                    </div>
                    <div className="text-xs text-slate-400 leading-snug">
                      {t('settings.helpSupportSub')}
                    </div>
                  </div>
                  <ChevronRight
                    className={cn(
                      'w-4 h-4 text-slate-500 transition-transform duration-200 shrink-0',
                      openSettingsRow === 'help' && 'rotate-90 text-[#E5C76B]'
                    )}
                  />
                </button>
                {openSettingsRow === 'help' && (
                  <div className="px-4 pb-4 pt-2.5 border-t border-white/[0.05] space-y-2.5 text-xs">
                    <a
                      href="https://wa.me/8801713710607"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex items-center justify-between p-3 rounded-xl bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.08] transition-colors"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <MessageSquare className="w-4 h-4 text-emerald-400 shrink-0" />
                        <div className="min-w-0">
                          <div className="font-semibold text-white">{t('settings.whatsappSupport')}</div>
                          <div className="text-[11px] text-slate-400">{t('settings.whatsappSub')}</div>
                        </div>
                      </div>
                      <ExternalLink className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                    </a>

                    <button
                      type="button"
                      onClick={handleOpenAiSupport}
                      className="w-full flex items-center justify-between p-3 rounded-xl bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.08] transition-colors cursor-pointer text-left"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <Sparkles className="w-4 h-4 text-[#E5C76B] shrink-0" />
                        <div className="min-w-0">
                          <div className="font-semibold text-white">{t('settings.aiAgents')}</div>
                          <div className="text-[11px] text-slate-400">{t('settings.aiAgentsSub')}</div>
                        </div>
                      </div>
                      <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
                    </button>

                    <div className="pt-1 space-y-2">
                      <div className="text-[11px] font-semibold text-[#E5C76B]">
                        {t('settings.faq')}
                      </div>
                      {[
                        [t('settings.faqQ1'), t('settings.faqA1')],
                        [t('settings.faqQ2'), t('settings.faqA2')],
                        [t('settings.faqQ3'), t('settings.faqA3')],
                      ].map(([q, a]) => (
                        <div key={String(q)} className="p-2.5 rounded-xl bg-white/[0.03] border border-white/[0.05]">
                          <p className="font-semibold text-slate-100">{q}</p>
                          <p className="text-[11px] text-slate-400 mt-0.5 leading-relaxed">{a}</p>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {/* f) About */}
              <div>
                <button
                  type="button"
                  onClick={() => toggleSettingsRow('about')}
                  className="w-full px-4 py-3.5 flex items-center gap-3.5 hover:bg-white/[0.025] transition-colors cursor-pointer text-left"
                >
                  <div className="w-10 h-10 rounded-xl bg-[#D4AF37]/12 border border-[#D4AF37]/30 flex items-center justify-center text-[#E5C76B] shrink-0">
                    <Info className="w-5 h-5" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="text-sm font-semibold text-white leading-snug">
                      {t('settings.about')}
                    </div>
                    <div className="text-xs text-slate-400 leading-snug">
                      {t('settings.aboutSub')}
                    </div>
                  </div>
                  <ChevronRight
                    className={cn(
                      'w-4 h-4 text-slate-500 transition-transform duration-200 shrink-0',
                      openSettingsRow === 'about' && 'rotate-90 text-[#E5C76B]'
                    )}
                  />
                </button>
                {openSettingsRow === 'about' && (
                  <div className="px-4 pb-4 pt-2.5 border-t border-white/[0.05] space-y-2.5 text-xs">
                    <div className="flex justify-between items-center py-1 border-b border-white/[0.04]">
                      <span className="text-slate-400">T.U.T. Private Lending Authority</span>
                      <span className="font-mono font-semibold text-[#E5C76B]">
                        v{runningVersion} ({runningBuild})
                      </span>
                    </div>
                    {[
                      [t('settings.shariahPolicy'), t('settings.shariahBody')],
                      [t('settings.terms'), t('settings.termsBody')],
                      [t('settings.privacy'), t('settings.privacyBody')],
                    ].map(([heading, body]) => (
                      <div key={String(heading)} className="p-2.5 rounded-xl bg-white/[0.03] border border-white/[0.05]">
                        <p className="font-semibold text-slate-100">{heading}</p>
                        <p className="text-[11px] text-slate-400 mt-0.5 leading-relaxed">{body}</p>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* g) ADMIN ONLY: Update Management */}
              {isAdmin && (
                <button
                  type="button"
                  onClick={() => onOpenAdminUpdatePolicy?.()}
                  className="w-full px-4 py-3.5 flex items-center gap-3.5 hover:bg-[#D4AF37]/[0.06] transition-colors cursor-pointer text-left"
                >
                  <div className="w-10 h-10 rounded-xl bg-[#D4AF37]/15 border border-[#D4AF37]/40 flex items-center justify-center text-[#E5C76B] shrink-0">
                    <ShieldCheck className="w-5 h-5" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-sm font-semibold text-[#E5C76B] leading-snug">
                        {t('settings.updateManagement')}
                      </span>
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-[#D4AF37]/15 border border-[#D4AF37]/35 text-[#E5C76B] leading-none">
                        {t('settings.adminOnly')}
                      </span>
                    </div>
                    <div className="text-xs text-slate-400 leading-snug mt-0.5">
                      {t('settings.updateManagementSub')}
                    </div>
                  </div>
                  <ChevronRight className="w-4 h-4 text-[#E5C76B] shrink-0" />
                </button>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Central Version Footer */}
      <div className="pt-2 pb-1 flex items-center justify-center text-center">
        <span className="text-[11px] font-mono text-slate-500">{APP_VERSION_DISPLAY}</span>
      </div>
    </div>
  );
};
