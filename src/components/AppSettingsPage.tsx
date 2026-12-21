import React, { useState } from 'react';
import { motion } from 'motion/react';
import {
  ArrowLeft,
  Bell,
  Check,
  ChevronRight,
  ExternalLink,
  Globe,
  HelpCircle,
  Info,
  MessageSquare,
  Palette,
  RefreshCw,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';
import { APP_BUILD, APP_VERSION, APP_VERSION_DISPLAY, type UpdateLevel } from '../config/appVersion';
import { APP_WHATS_NEW_BN } from '../i18n/translations';
import { useAppPreferences } from '../contexts/AppPreferencesContext';

const cn = (...inputs: ClassValue[]) => twMerge(clsx(inputs));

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

export interface AppSettingsPageProps {
  isAdmin: boolean;
  onBack: () => void;
  onOpenNotifications: () => void;
  onOpenAdminUpdatePolicy: () => void;
  pwaUpdateInfo?: PwaUpdateSummary;
}

export const AppSettingsPage: React.FC<AppSettingsPageProps> = ({
  isAdmin,
  onBack,
  onOpenNotifications,
  onOpenAdminUpdatePolicy,
  pwaUpdateInfo,
}) => {
  const { language, theme, autoUpdate, setLanguage, setTheme, setAutoUpdate, t } = useAppPreferences();

  const [openRow, setOpenRow] = useState<string | null>(null);
  const [isCheckingUpdate, setIsCheckingUpdate] = useState(false);
  const [updateCheckFeedback, setUpdateCheckFeedback] = useState<'none' | 'latest' | 'available'>('none');

  const toggleRow = (id: string) => {
    setOpenRow((prev) => (prev === id ? null : id));
  };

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

  const changelogItems =
    pwaUpdateInfo?.changelog && pwaUpdateInfo.changelog.length > 0
      ? pwaUpdateInfo.changelog
      : APP_WHATS_NEW_BN;

  const groupedCardClass =
    'rounded-2xl bg-[#0B1222] border border-white/[0.08] overflow-hidden shadow-lg';
  const rowDividerClass = 'divide-y divide-white/[0.06]';

  return (
    <motion.div
      initial={{ opacity: 0, x: 24 }}
      animate={{ opacity: 1, x: 0 }}
      exit={{ opacity: 0, x: 24 }}
      transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
      className="w-full max-w-3xl space-y-4 text-left pb-24 md:pb-10 mx-auto"
    >
      {/* Page Header with Back Button */}
      <div className="flex items-center gap-3 pb-2.5 border-b border-white/[0.07]">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center justify-center w-9.5 h-9.5 rounded-xl bg-[#0B1222] hover:bg-white/[0.06] border border-white/10 text-slate-200 hover:text-[#E5C76B] hover:border-[#D4AF37]/40 transition-colors cursor-pointer shrink-0"
          aria-label={t('settings.back')}
          title={t('settings.back')}
        >
          <ArrowLeft className="w-4.5 h-4.5" />
        </button>
        <div className="min-w-0">
          <h1 className="text-base sm:text-lg font-bold text-white tracking-tight truncate">
            {t('profile.tabAppSettings')}
          </h1>
          <p className="text-xs text-slate-400 truncate leading-tight">
            {t('settings.subtitle')}
          </p>
        </div>
      </div>

      <div className="px-1">
        <h2 className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
          {t('settings.sectionTitle')}
        </h2>
      </div>

      {/* Single Grouped Card List — App Settings Only (Gold Icons) */}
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
            onClick={() => toggleRow('update')}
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
                openRow === 'update' && 'rotate-90 text-[#E5C76B]'
              )}
            />
          </button>

          {openRow === 'update' && (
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
          onClick={onOpenNotifications}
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
            onClick={() => toggleRow('help')}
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
                openRow === 'help' && 'rotate-90 text-[#E5C76B]'
              )}
            />
          </button>
          {openRow === 'help' && (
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
            onClick={() => toggleRow('about')}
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
                openRow === 'about' && 'rotate-90 text-[#E5C76B]'
              )}
            />
          </button>
          {openRow === 'about' && (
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
            onClick={onOpenAdminUpdatePolicy}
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

      {/* Central Version Footer */}
      <div className="pt-2 pb-1 flex items-center justify-center text-center">
        <span className="text-[11px] font-mono text-slate-500">{APP_VERSION_DISPLAY}</span>
      </div>
    </motion.div>
  );
};
