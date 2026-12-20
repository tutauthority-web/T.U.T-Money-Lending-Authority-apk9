import React, { useState, useMemo, useEffect } from 'react';
import type { Firestore } from 'firebase/firestore';
import { PromoCard } from './common/PromoCard';
import { usePromoInbox } from '../hooks/usePromoInbox';
import {
  Bell,
  BellOff,
  CheckCheck,
  Trash2,
  Settings,
  ArrowLeft,
  ArrowRight,
  CreditCard,
  AlertTriangle,
  CheckCircle2,
  ShieldCheck,
  X,
  Search,
  Award,
  Send,
  ChevronLeft,
  Mail,
  MailCheck,
  RefreshCw,
  Lock,
  Check,
  RotateCcw,
  Wallet
} from 'lucide-react';
import { SavingsWalletIcon } from './icons/SavingsWalletIcon';
import { isToday, isYesterday } from 'date-fns';
import { motion, AnimatePresence, PanInfo } from 'framer-motion';
import { UserProfile } from '../App';
import {
  UserNotificationItem,
  NotificationCategoryPreferences,
  safeFormatDistanceToNow,
  generateUserNotifications,
  notifyNotificationsChanged
} from '../utils/userNotificationsEngine';
import type { PushPlatform, NativineSdkStatus } from '../services/nativinePushService';
import { APP_VERSION_DISPLAY } from '../config/appVersion';

export type { UserNotificationItem };

interface UserNotificationsModalProps {
  isOpen: boolean;
  onClose: () => void;
  profile: UserProfile | null;
  transactions?: any[];
  onNavigateTab?: (tab: 'dashboard' | 'memos' | 'subscription' | 'savings' | 'partners' | 'profile' | 'wallets') => void;
  onRequestAction?: (type: 'loan' | 'deposit' | 'refund' | 'pay_due' | 'transfer' | 'subscription') => void;
  notificationPermission?: NotificationPermission;
  onRequestPermission?: () => void;
  pushPlatform?: PushPlatform;
  sdkStatus?: NativineSdkStatus;
  pushError?: string | null;
  isSubscribingPush?: boolean;
  pushBannerDismissed?: boolean;
  syncedPlanTag?: string;
  onDisablePushNotifications?: () => void;
  onRecheckPushStatus?: () => void;
  onDismissPushPrompt?: () => void;
  addToast?: (title: string, msg: string, type: 'success' | 'warning' | 'info') => void;
  onUpdateEmailNotifications?: (enabled: boolean) => Promise<void>;
  onUpdatePromoNotifications?: (enabled: boolean) => Promise<void>;
  db?: Firestore | null;
  onSendTestEmail?: (email: string) => Promise<boolean>;
  inlinePage?: boolean;
}

type BankingCategoryTone = 'money' | 'plan' | 'security' | 'verification';

function classifyNotificationTone(item: UserNotificationItem): BankingCategoryTone {
  if (item.type === 'security') return 'security';
  if (
    item.type === 'subscription' ||
    item.actionType === 'pay_due' ||
    /\b(due|overdue|plan|renewal|tier)\b/i.test(item.title)
  ) {
    return 'plan';
  }
  if (
    item.type === 'system' ||
    /\b(verification|verify|awaiting|approved|registration|review)\b/i.test(item.title)
  ) {
    return 'verification';
  }
  return 'money';
}

function getActionLabel(actionType?: UserNotificationItem['actionType']): string {
  switch (actionType) {
    case 'pay_due':
      return 'Settle Balance';
    case 'view_vault':
      return 'Open Vault';
    case 'view_wallets':
      return 'View Wallets';
    case 'view_subscription':
      return 'View Plan';
    case 'view_savings':
      return 'Open Savings';
    default:
      return 'Open';
  }
}

export const UserNotificationsModal: React.FC<UserNotificationsModalProps> = ({
  isOpen,
  onClose,
  profile,
  transactions = [],
  onNavigateTab,
  onRequestAction,
  notificationPermission = 'default',
  onRequestPermission,
  pushPlatform = 'web',
  sdkStatus = 'idle',
  pushError = null,
  isSubscribingPush = false,
  pushBannerDismissed = false,
  syncedPlanTag = 'free',
  onDisablePushNotifications,
  onRecheckPushStatus,
  onDismissPushPrompt,
  addToast,
  onUpdateEmailNotifications,
  onUpdatePromoNotifications,
  db,
  onSendTestEmail,
  inlinePage = true
}) => {
  const [activeFilter, setActiveFilter] = useState<'all' | 'unread' | 'financial' | 'charter' | 'security'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [isSendingTest, setIsSendingTest] = useState(false);
  const [isUpdatingEmail, setIsUpdatingEmail] = useState(false);
  const [isUpdatingPromo, setIsUpdatingPromo] = useState(false);

  const [emailEnabled, setEmailEnabled] = useState<boolean>(() => {
    return profile?.emailNotificationsEnabled !== false;
  });
  const [promoEnabled, setPromoEnabled] = useState<boolean>(() => {
    return profile?.promoNotificationsEnabled !== false;
  });

  const { promoItems, handlePromoAction, handlePromoDismiss } = usePromoInbox(db, profile);

  useEffect(() => {
    if (profile) {
      setEmailEnabled(profile.emailNotificationsEnabled !== false);
      setPromoEnabled(profile.promoNotificationsEnabled !== false);
    }
  }, [profile?.emailNotificationsEnabled, profile?.promoNotificationsEnabled]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  const [categoryPrefs, setCategoryPrefs] = useState<NotificationCategoryPreferences>(() => {
    try {
      const saved = localStorage.getItem('tut_user_notif_prefs');
      return saved ? JSON.parse(saved) : {
        loans: true,
        repayments: true,
        deposits: true,
        charter: true,
        security: true
      };
    } catch {
      return { loans: true, repayments: true, deposits: true, charter: true, security: true };
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem('tut_user_notif_prefs', JSON.stringify(categoryPrefs));
    } catch {}
  }, [categoryPrefs]);

  const [dismissedIds, setDismissedIds] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem('tut_user_dismissed_notifs');
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  const [readIds, setReadIds] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem('tut_user_read_notifs');
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem('tut_user_read_notifs', JSON.stringify(readIds));
    } catch {}
  }, [readIds]);

  useEffect(() => {
    try {
      localStorage.setItem('tut_user_dismissed_notifs', JSON.stringify(dismissedIds));
    } catch {}
  }, [dismissedIds]);

  useEffect(() => {
    if (isOpen) {
      try {
        const savedRead = localStorage.getItem('tut_user_read_notifs');
        if (savedRead) setReadIds(JSON.parse(savedRead));
        const savedDismissed = localStorage.getItem('tut_user_dismissed_notifs');
        if (savedDismissed) setDismissedIds(JSON.parse(savedDismissed));
      } catch {}
      notifyNotificationsChanged();
    } else {
      setIsSettingsOpen(false);
    }
  }, [isOpen]);

  const generatedNotifications = useMemo(() => {
    return generateUserNotifications(profile, transactions, readIds, dismissedIds, categoryPrefs);
  }, [profile, transactions, readIds, dismissedIds, categoryPrefs]);

  const filteredNotifications = useMemo(() => {
    return generatedNotifications.filter(item => {
      if (activeFilter === 'unread' && item.read) return false;
      if (activeFilter === 'financial' && !['loan', 'repayment', 'deposit', 'transfer'].includes(item.type)) return false;
      if (activeFilter === 'charter' && item.type !== 'subscription') return false;
      if (activeFilter === 'security' && !['security', 'system'].includes(item.type)) return false;

      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const matchTitle = item.title.toLowerCase().includes(q);
        const matchBody = item.body.toLowerCase().includes(q);
        const matchType = item.type.toLowerCase().includes(q);
        const matchCat = (item.categoryLabel || '').toLowerCase().includes(q);
        if (!matchTitle && !matchBody && !matchType && !matchCat) return false;
      }

      return true;
    });
  }, [generatedNotifications, activeFilter, searchQuery]);

  // Group chronologically into Today / Yesterday / Earlier
  const groupedNotifications = useMemo(() => {
    const todayItems: UserNotificationItem[] = [];
    const yesterdayItems: UserNotificationItem[] = [];
    const earlierItems: UserNotificationItem[] = [];

    filteredNotifications.forEach((item) => {
      const date = new Date(item.timestamp);
      if (isToday(date)) {
        todayItems.push(item);
      } else if (isYesterday(date)) {
        yesterdayItems.push(item);
      } else {
        earlierItems.push(item);
      }
    });

    const groups: { label: string; items: UserNotificationItem[] }[] = [];
    if (todayItems.length > 0) groups.push({ label: 'Today', items: todayItems });
    if (yesterdayItems.length > 0) groups.push({ label: 'Yesterday', items: yesterdayItems });
    if (earlierItems.length > 0) groups.push({ label: 'Earlier', items: earlierItems });
    return groups;
  }, [filteredNotifications]);

  const unreadCount = useMemo(() => {
    return generatedNotifications.filter(n => !n.read).length;
  }, [generatedNotifications]);

  const urgentItem = useMemo(() => {
    return generatedNotifications.find(n => !n.read && (n.priority === 'urgent' || n.priority === 'high'));
  }, [generatedNotifications]);

  const handleMarkAsRead = (id: string, e?: React.MouseEvent) => {
    e?.stopPropagation();
    if (!readIds.includes(id)) {
      const updated = [...readIds, id];
      setReadIds(updated);
      try {
        localStorage.setItem('tut_user_read_notifs', JSON.stringify(updated));
        notifyNotificationsChanged();
      } catch {}
    }
  };

  const handleMarkAllRead = () => {
    const allIds = Array.from(new Set([...readIds, ...generatedNotifications.map(n => n.id)]));
    setReadIds(allIds);
    try {
      localStorage.setItem('tut_user_read_notifs', JSON.stringify(allIds));
      notifyNotificationsChanged();
    } catch {}
    if (addToast) {
      addToast('All Caught Up', 'All notifications have been marked as read.', 'success');
    }
  };

  const handleDismiss = (id: string, e?: React.MouseEvent) => {
    e?.stopPropagation();
    if (dismissedIds.includes(id)) return;
    const updated = [...dismissedIds, id];
    setDismissedIds(updated);
    try {
      localStorage.setItem('tut_user_dismissed_notifs', JSON.stringify(updated));
      notifyNotificationsChanged();
    } catch {}
  };

  const handleClearAll = () => {
    const allIds = Array.from(new Set([...dismissedIds, ...generatedNotifications.map(n => n.id)]));
    setDismissedIds(allIds);
    try {
      localStorage.setItem('tut_user_dismissed_notifs', JSON.stringify(allIds));
      notifyNotificationsChanged();
    } catch {}
    if (addToast) {
      addToast('Notifications Cleared', 'All current notifications have been cleared.', 'info');
    }
  };

  const handleRestoreDismissed = () => {
    setDismissedIds([]);
    try {
      localStorage.removeItem('tut_user_dismissed_notifs');
      notifyNotificationsChanged();
    } catch {}
    if (addToast) {
      addToast('History Restored', 'Previously dismissed notifications are back in your feed.', 'success');
    }
  };

  const handleResetPreferences = () => {
    setCategoryPrefs({
      loans: true,
      repayments: true,
      deposits: true,
      charter: true,
      security: true
    });
    setDismissedIds([]);
    try {
      localStorage.removeItem('tut_user_dismissed_notifs');
      notifyNotificationsChanged();
    } catch {}
    if (addToast) {
      addToast('Preferences Reset', 'All notification categories and history have been restored.', 'success');
    }
  };

  const handleToggleEmailDispatch = async (newVal: boolean) => {
    setIsUpdatingEmail(true);
    setEmailEnabled(newVal);
    try {
      if (onUpdateEmailNotifications) {
        await onUpdateEmailNotifications(newVal);
      }
    } finally {
      setIsUpdatingEmail(false);
    }
  };

  const handleTogglePromoDispatch = async (newVal: boolean) => {
    setIsUpdatingPromo(true);
    setPromoEnabled(newVal);
    try {
      if (onUpdatePromoNotifications) {
        await onUpdatePromoNotifications(newVal);
      }
    } finally {
      setIsUpdatingPromo(false);
    }
  };

  const handleSendTestDispatch = async () => {
    const targetEmail = profile?.email;
    if (!targetEmail || !targetEmail.includes('@')) {
      if (addToast) {
        addToast('Email Required', 'Please ensure a verified email address is linked to your member account.', 'warning');
      }
      return;
    }

    setIsSendingTest(true);
    try {
      if (onSendTestEmail) {
        const ok = await onSendTestEmail(targetEmail);
        if (ok) {
          if (addToast) {
            addToast('Test Email Dispatched', `Test statement sent to ${targetEmail}. Check Inbox or Spam/Junk.`, 'success');
          }
        } else {
          if (addToast) {
            addToast('Dispatch Issue', 'Could not deliver test email. Please verify your mail configuration.', 'warning');
          }
        }
      }
    } catch (err: any) {
      if (addToast) {
        addToast('Transmission Error', err?.message || 'Failed to dispatch test.', 'warning');
      }
    } finally {
      setIsSendingTest(false);
    }
  };

  const handleNotificationAction = (item: UserNotificationItem) => {
    handleMarkAsRead(item.id);
    if (item.actionType === 'pay_due' && onRequestAction) {
      onClose();
      onRequestAction('pay_due');
    } else if (item.actionType === 'view_vault' && onNavigateTab) {
      onClose();
      onNavigateTab('memos');
    } else if (item.actionType === 'view_subscription' && onNavigateTab) {
      onClose();
      onNavigateTab('subscription');
    } else if (item.actionType === 'view_wallets' && onNavigateTab) {
      onClose();
      onNavigateTab('wallets');
    } else if (item.actionType === 'view_savings' && onNavigateTab) {
      onClose();
      onNavigateTab('savings');
    }
  };

  const getCategoryIconBox = (item: UserNotificationItem) => {
    const tone = classifyNotificationTone(item);

    if (tone === 'security') {
      return {
        boxClass: 'bg-rose-500/15 border-rose-500/35 text-rose-400',
        pillClass: 'bg-rose-500/12 text-rose-300 border-rose-500/25',
        icon: item.priority === 'urgent'
          ? <AlertTriangle className="w-5 h-5 text-rose-400" />
          : item.actionType === 'view_wallets'
          ? <Wallet className="w-5 h-5 text-rose-400" />
          : <ShieldCheck className="w-5 h-5 text-rose-400" />
      };
    }

    if (tone === 'plan') {
      return {
        boxClass: 'bg-blue-500/15 border-blue-500/35 text-blue-400',
        pillClass: 'bg-blue-500/12 text-blue-300 border-blue-500/25',
        icon: item.type === 'subscription'
          ? <Award className="w-5 h-5 text-blue-400" />
          : <CreditCard className="w-5 h-5 text-blue-400" />
      };
    }

    if (tone === 'verification') {
      return {
        boxClass: 'bg-[#D4AF37]/15 border-[#D4AF37]/40 text-[#D4AF37]',
        pillClass: 'bg-[#D4AF37]/15 text-[#D4AF37] border-[#D4AF37]/30',
        icon: <CheckCircle2 className="w-5 h-5 text-[#D4AF37]" />
      };
    }

    // Money (emerald green)
    return {
      boxClass: 'bg-emerald-500/15 border-emerald-500/35 text-emerald-400',
      pillClass: 'bg-emerald-500/12 text-emerald-300 border-emerald-500/25',
      icon: item.type === 'deposit'
        ? <SavingsWalletIcon className="w-5 h-5 text-emerald-400" />
        : item.type === 'transfer'
        ? <Send className="w-5 h-5 text-emerald-400" />
        : item.type === 'loan'
        ? <CreditCard className="w-5 h-5 text-emerald-400" />
        : <CheckCircle2 className="w-5 h-5 text-emerald-400" />
    };
  };

  if (!isOpen) return null;

  const pageShell = (
    <motion.div
      initial={inlinePage ? { opacity: 0, y: 12 } : { opacity: 0, x: 24, y: 12 }}
      animate={inlinePage ? { opacity: 1, y: 0 } : { opacity: 1, x: 0, y: 0 }}
      exit={inlinePage ? { opacity: 0, y: -12 } : { opacity: 0, x: 24, y: 12 }}
      transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
      className={
        inlinePage
          ? 'w-full max-w-4xl mx-auto space-y-4 text-left pb-24 md:pb-12 select-none'
          : 'relative z-10 w-full sm:w-[460px] bg-[#0a1128] border border-[#D4AF37]/20 sm:rounded-2xl rounded-t-2xl shadow-2xl flex flex-col max-h-[90vh] sm:max-h-full overflow-hidden'
      }
    >
      {/* Clean Banking Header */}
      <div
        className={
          inlinePage
            ? 'rounded-2xl bg-[#0a1128] border border-[#D4AF37]/20 p-4 sm:p-5 shadow-xl'
            : 'px-4 sm:px-5 py-4 bg-[#0a1128] border-b border-white/[0.08] shrink-0'
        }
      >
        <div className="space-y-2.5">
          {/* Top Row: Back + Title + Settings */}
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              {inlinePage ? (
                <button
                  type="button"
                  onClick={isSettingsOpen ? () => setIsSettingsOpen(false) : onClose}
                  className="w-10 h-10 rounded-xl bg-[#111C3D] hover:bg-[#16244E] border border-white/10 flex items-center justify-center text-slate-200 hover:text-white transition-colors cursor-pointer shrink-0"
                  title={isSettingsOpen ? 'Back to Notifications' : 'Back'}
                >
                  <ArrowLeft className="w-4 h-4" />
                </button>
              ) : isSettingsOpen ? (
                <button
                  type="button"
                  onClick={() => setIsSettingsOpen(false)}
                  className="w-9 h-9 rounded-xl bg-[#111C3D] border border-white/10 flex items-center justify-center text-slate-300 hover:text-white transition-colors cursor-pointer shrink-0"
                  title="Back to Notifications"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
              ) : (
                <div className="w-10 h-10 rounded-xl bg-[#D4AF37]/15 border border-[#D4AF37]/35 flex items-center justify-center text-[#D4AF37] shrink-0">
                  <Bell className="w-5 h-5" />
                </div>
              )}

              <h1 className="text-lg sm:text-xl font-bold text-white tracking-tight truncate">
                {isSettingsOpen ? 'Notification Settings' : 'Notifications'}
              </h1>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setIsSettingsOpen(!isSettingsOpen)}
                className={`w-9 h-9 rounded-xl border flex items-center justify-center transition-colors cursor-pointer shrink-0 ${
                  isSettingsOpen
                    ? 'bg-[#D4AF37] border-[#D4AF37] text-[#050914]'
                    : 'bg-[#111C3D] border-white/10 text-slate-300 hover:text-white hover:border-[#D4AF37]/40'
                }`}
                title={isSettingsOpen ? 'Back to Notifications' : 'Notification Preferences'}
                aria-label="Notification Preferences"
              >
                <Settings className="w-4 h-4" />
              </button>

              {!inlinePage && (
                <button
                  type="button"
                  onClick={onClose}
                  className="w-9 h-9 rounded-xl bg-[#111C3D] border border-white/10 flex items-center justify-center text-slate-400 hover:text-white transition-colors cursor-pointer shrink-0"
                  title="Close"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>
          </div>

          {/* Second Row: Unread count + Subtitle on left; Mark all read + Clear all stacked on right */}
          <div className="flex items-start justify-between gap-3 pl-[52px]">
            <div className="min-w-0 flex-1 space-y-1">
              {!isSettingsOpen && unreadCount > 0 && (
                <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-[#D4AF37] text-[#050914] tabular-nums">
                  {unreadCount} unread
                </span>
              )}
              <p className="text-xs text-slate-400 leading-relaxed">
                {isSettingsOpen
                  ? 'Email alerts, push permissions & category filters'
                  : 'Account activity, limits & due reminders'}
              </p>
            </div>

            {!isSettingsOpen && (unreadCount > 0 || generatedNotifications.length > 0) && (
              <div className="flex flex-col items-stretch gap-1.5 shrink-0">
                {unreadCount > 0 && (
                  <button
                    type="button"
                    onClick={handleMarkAllRead}
                    className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#D4AF37]/15 hover:bg-[#D4AF37]/25 border border-[#D4AF37]/40 text-[11.5px] font-semibold text-[#D4AF37] transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <CheckCheck className="w-3.5 h-3.5 shrink-0" />
                    <span>Mark all read</span>
                  </button>
                )}

                {generatedNotifications.length > 0 && (
                  <button
                    type="button"
                    onClick={handleClearAll}
                    className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#111C3D] hover:bg-rose-500/15 border border-white/10 hover:border-rose-500/35 text-[11.5px] font-semibold text-slate-300 hover:text-rose-300 transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <Trash2 className="w-3.5 h-3.5 shrink-0" />
                    <span>Clear all</span>
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      <AnimatePresence mode="wait" initial={false}>
        {isSettingsOpen ? (
          <motion.div
            key="notif-settings-panel"
            initial={{ opacity: 0, x: 14 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: -14 }}
            transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
            className={
              inlinePage
                ? 'rounded-2xl bg-[#0a1128] border border-white/[0.08] divide-y divide-white/[0.07] overflow-hidden shadow-xl'
                : 'flex-1 overflow-y-auto bg-[#0a1128] divide-y divide-white/[0.07] custom-scrollbar'
            }
          >
            {/* Email Service */}
            <div className="p-4 sm:p-5 space-y-3.5">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-3">
                  <div className="w-10 h-10 rounded-xl bg-[#D4AF37]/15 border border-[#D4AF37]/30 flex items-center justify-center text-[#D4AF37] shrink-0 mt-0.5">
                    <Mail className="w-4 h-4" />
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <h4 className="text-xs sm:text-sm font-semibold text-white">
                        Email Statements & Alerts
                      </h4>
                      <span className="text-[11px] text-slate-500">·</span>
                      <span className={`text-[11px] font-medium ${emailEnabled ? 'text-emerald-400' : 'text-slate-400'}`}>
                        {emailEnabled ? 'Active' : 'Muted'}
                      </span>
                    </div>
                    <p className="text-[11.5px] text-slate-400 mt-0.5 leading-relaxed">
                      Transaction receipts, loan approvals, and settlement notices.
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  role="switch"
                  aria-checked={emailEnabled}
                  disabled={isUpdatingEmail}
                  onClick={() => handleToggleEmailDispatch(!emailEnabled)}
                  className={`w-11 h-6 rounded-full p-0.5 transition-colors flex items-center shrink-0 cursor-pointer ${
                    emailEnabled ? 'bg-[#D4AF37] justify-end' : 'bg-slate-800 justify-start'
                  } ${isUpdatingEmail ? 'opacity-50 cursor-wait' : ''}`}
                >
                  <motion.div layout className="w-5 h-5 rounded-full bg-white shadow-sm" />
                </button>
              </div>

              <div className="flex items-center justify-between gap-3 pt-1">
                <div className="min-w-0">
                  <span className="text-[10.5px] text-slate-500 block">Delivery address</span>
                  <span className="text-xs font-medium text-slate-200 truncate block">
                    {profile?.email || 'No email linked — update in Profile'}
                  </span>
                </div>

                <button
                  type="button"
                  disabled={isSendingTest || !profile?.email}
                  onClick={handleSendTestDispatch}
                  className="px-3 py-1.5 bg-[#111C3D] hover:bg-[#172652] border border-white/10 text-slate-200 font-semibold text-[11px] rounded-lg transition-colors flex items-center gap-1.5 shrink-0 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  {isSendingTest ? (
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <MailCheck className="w-3.5 h-3.5 text-[#D4AF37]" />
                  )}
                  <span>{isSendingTest ? 'Sending...' : 'Send Test'}</span>
                </button>
              </div>

              <p className="text-[11px] text-slate-400 leading-relaxed pt-1">
                Tip: If a statement doesn&apos;t appear in your main inbox, check Spam or Promotions and mark <code className="text-slate-300">noreply@tut.org</code> as safe.
              </p>
            </div>

            {/* Promotional Offers Opt-Out (Transactional Alerts Stay Enabled) */}
            {onUpdatePromoNotifications && (
              <div className="p-4 sm:p-5 space-y-3 border-t border-white/[0.06]">
                <div className="flex flex-wrap sm:flex-nowrap items-start sm:items-center justify-between gap-3">
                  <div className="flex items-start gap-3 min-w-0">
                    <div className={`w-10 h-10 rounded-xl border flex items-center justify-center shrink-0 mt-0.5 ${
                      promoEnabled
                        ? 'bg-[#D4AF37]/15 border-[#D4AF37]/30 text-[#D4AF37]'
                        : 'bg-slate-800/80 border-white/10 text-slate-400'
                    }`}>
                      <Award className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-semibold text-white">Promotional Offers</span>
                        <span className={`text-[11px] font-medium ${promoEnabled ? 'text-emerald-400' : 'text-slate-400'}`}>
                          {promoEnabled ? 'Active' : 'Muted'}
                        </span>
                      </div>
                      <p className="text-[11.5px] text-slate-400 mt-0.5 leading-relaxed">
                        Subscription discounts, renewal reminders &amp; savings tips. Loan, deposit, and security alerts always remain active.
                      </p>
                    </div>
                  </div>

                  <button
                    type="button"
                    role="switch"
                    aria-checked={promoEnabled}
                    disabled={isUpdatingPromo}
                    onClick={() => handleTogglePromoDispatch(!promoEnabled)}
                    className={`w-11 h-6 rounded-full p-0.5 transition-colors flex items-center shrink-0 cursor-pointer ${
                      promoEnabled ? 'bg-[#D4AF37] justify-end' : 'bg-slate-800 justify-start'
                    } ${isUpdatingPromo ? 'opacity-50 cursor-wait' : ''}`}
                  >
                    <motion.div layout className="w-5 h-5 rounded-full bg-white shadow-sm" />
                  </button>
                </div>
              </div>
            )}

            {/* Device Push Alerts */}
            <div className="p-4 sm:p-5 space-y-3">
              <div className="flex flex-wrap sm:flex-nowrap items-start sm:items-center justify-between gap-3">
                <div className="flex items-start gap-3 min-w-0">
                  <div className={`w-10 h-10 rounded-xl border flex items-center justify-center shrink-0 mt-0.5 ${
                    notificationPermission === 'granted'
                      ? 'bg-emerald-500/10 border-emerald-500/25 text-emerald-400'
                      : notificationPermission === 'denied'
                        ? 'bg-rose-500/10 border-rose-500/25 text-rose-400'
                        : 'bg-[#D4AF37]/15 border-[#D4AF37]/30 text-[#D4AF37]'
                  }`}>
                    {notificationPermission === 'denied' ? <BellOff className="w-4 h-4" /> : <Bell className="w-4 h-4" />}
                  </div>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                      <h4 className="text-xs sm:text-sm font-semibold text-white">
                        {pushPlatform === 'nativine-android'
                          ? 'Android Push Notifications'
                          : pushPlatform === 'nativine-ios'
                            ? 'Mobile Push Notifications'
                            : 'Device Push Alerts'}
                      </h4>
                      <span className="text-[11px] text-slate-500" aria-hidden="true">·</span>
                      <span className={`text-[11px] font-medium ${
                        notificationPermission === 'granted'
                          ? 'text-emerald-400'
                          : notificationPermission === 'denied'
                            ? 'text-rose-400'
                            : sdkStatus === 'error'
                              ? 'text-amber-400'
                              : 'text-slate-300'
                      }`}>
                        {notificationPermission === 'granted'
                          ? 'Enabled'
                          : notificationPermission === 'denied'
                            ? 'Declined'
                            : sdkStatus === 'error'
                              ? 'Service Unavailable'
                              : 'Not Enabled'}
                      </span>
                    </div>
                    <p className="text-[11.5px] text-slate-400 mt-0.5 leading-relaxed">
                      {notificationPermission === 'granted'
                        ? 'Real-time alerts for loan approvals, deposits, and due reminders are active on this device.'
                        : notificationPermission === 'denied'
                          ? pushPlatform === 'nativine-android' || pushPlatform === 'nativine-ios'
                            ? 'Permission was declined. Turn notifications back on in Android App Settings -> Apps -> T.U.T. -> Notifications.'
                            : 'Browser notifications were declined. Enable alerts in your browser site settings if needed.'
                          : 'Receive instant alerts on your device when loan statuses or payment receipts update.'}
                    </p>
                    {notificationPermission === 'granted' && (pushPlatform === 'nativine-android' || pushPlatform === 'nativine-ios') && (
                      <div className="flex flex-wrap items-center gap-2 mt-1.5 text-[11px] text-slate-400">
                        <span>Account linked</span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono text-slate-300">Plan tag: {syncedPlanTag}</span>
                      </div>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0 ml-12 sm:ml-0">
                  {notificationPermission === 'granted' ? (
                    <>
                      <span className="w-8 h-8 rounded-full bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-400 shrink-0" title="Enabled">
                        <Check className="w-4 h-4" />
                      </span>
                      {(pushPlatform === 'nativine-android' || pushPlatform === 'nativine-ios') && onDisablePushNotifications && (
                        <button
                          type="button"
                          disabled={isSubscribingPush}
                          onClick={onDisablePushNotifications}
                          className="px-2.5 py-1.5 rounded-lg bg-[#111C3D] border border-white/10 text-[11px] font-medium text-slate-300 transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap"
                        >
                          Disable
                        </button>
                      )}
                    </>
                  ) : notificationPermission === 'denied' ? (
                    onRecheckPushStatus ? (
                      <button
                        type="button"
                        disabled={isSubscribingPush}
                        onClick={onRecheckPushStatus}
                        className="px-3 py-1.5 rounded-lg bg-[#111C3D] border border-white/10 text-slate-200 text-xs font-medium transition-colors flex items-center gap-1.5 shrink-0 cursor-pointer disabled:opacity-50 whitespace-nowrap"
                      >
                        <RefreshCw className={`w-3.5 h-3.5 ${isSubscribingPush ? 'animate-spin' : ''}`} />
                        <span>Recheck Status</span>
                      </button>
                    ) : null
                  ) : onRequestPermission ? (
                    <button
                      type="button"
                      disabled={isSubscribingPush}
                      onClick={onRequestPermission}
                      className="px-3.5 py-2 bg-[#D4AF37] hover:bg-[#e1be49] text-[#050914] rounded-lg text-xs font-bold transition-colors shrink-0 cursor-pointer disabled:opacity-60 flex items-center gap-1.5 whitespace-nowrap"
                    >
                      {isSubscribingPush && <RefreshCw className="w-3.5 h-3.5 animate-spin" />}
                      <span>{isSubscribingPush ? 'Enabling...' : 'Enable Notifications'}</span>
                    </button>
                  ) : null}
                </div>
              </div>

              {pushError && (
                <div className="px-3 py-2 rounded-xl bg-amber-500/[0.08] border border-amber-500/25 flex items-center justify-between gap-2 text-[11.5px] text-amber-200">
                  <div className="flex items-center gap-2 min-w-0">
                    <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                    <span className="leading-snug">{pushError}</span>
                  </div>
                  {onRecheckPushStatus && (
                    <button
                      type="button"
                      disabled={isSubscribingPush}
                      onClick={onRecheckPushStatus}
                      className="text-[11px] font-semibold text-amber-300 hover:text-white shrink-0 cursor-pointer"
                    >
                      Retry
                    </button>
                  )}
                </div>
              )}
            </div>

            {/* Category Toggles */}
            <div className="p-4 sm:p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h4 className="text-xs font-semibold text-slate-200">Alert Categories</h4>
                <button
                  type="button"
                  onClick={handleResetPreferences}
                  className="text-[11px] font-semibold text-[#D4AF37] hover:underline transition-colors cursor-pointer"
                >
                  Reset Defaults
                </button>
              </div>

              <div className={inlinePage ? 'grid grid-cols-1 md:grid-cols-2 gap-x-6 divide-y md:divide-y-0 divide-white/[0.05]' : 'divide-y divide-white/[0.05]'}>
                {[
                  {
                    key: 'loans' as const,
                    icon: <CreditCard className="w-4 h-4 text-emerald-400" />,
                    title: 'Loans & Approvals',
                    desc: 'Disbursals, requests, and status updates',
                  },
                  {
                    key: 'repayments' as const,
                    icon: <CheckCircle2 className="w-4 h-4 text-blue-400" />,
                    title: 'Repayments & Due Dates',
                    desc: 'Upcoming reminders and settlement confirmations',
                  },
                  {
                    key: 'deposits' as const,
                    icon: <SavingsWalletIcon className="w-4 h-4 text-emerald-400" />,
                    title: 'Deposits & Refunds',
                    desc: 'Reserve vault deposits and refund payouts',
                  },
                  {
                    key: 'charter' as const,
                    icon: <Award className="w-4 h-4 text-blue-400" />,
                    title: 'Plan & Credit Limits',
                    desc: 'Tier renewals and high utilization advisories',
                  },
                ].map((cat) => {
                  const enabled = categoryPrefs[cat.key];
                  return (
                    <div key={cat.key} className="flex items-center justify-between py-2.5 gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <span className="shrink-0">{cat.icon}</span>
                        <div className="min-w-0">
                          <p className="text-xs font-medium text-slate-200 truncate">{cat.title}</p>
                          <p className="text-[11px] text-slate-500 truncate">{cat.desc}</p>
                        </div>
                      </div>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={enabled}
                        onClick={() => setCategoryPrefs(prev => ({ ...prev, [cat.key]: !enabled }))}
                        className={`w-9 h-5 rounded-full p-0.5 transition-colors flex items-center shrink-0 cursor-pointer ${
                          enabled ? 'bg-[#D4AF37] justify-end' : 'bg-slate-800 justify-start'
                        }`}
                      >
                        <motion.div layout className="w-4 h-4 rounded-full bg-white shadow-sm" />
                      </button>
                    </div>
                  );
                })}

                <div className="flex items-center justify-between py-2.5 gap-3 opacity-85">
                  <div className="flex items-center gap-3 min-w-0">
                    <ShieldCheck className="w-4 h-4 text-rose-400 shrink-0" />
                    <div className="min-w-0">
                      <p className="text-xs font-medium text-slate-200">
                        Security & Verification <span className="text-[10.5px] text-slate-500 font-normal">· Required</span>
                      </p>
                      <p className="text-[11px] text-slate-500 truncate">Identity and wallet security notices</p>
                    </div>
                  </div>
                  <Lock className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                </div>
              </div>
            </div>

            {dismissedIds.length > 0 && (
              <div className="p-4 sm:px-5 flex items-center justify-between">
                <span className="text-xs text-slate-400">
                  {dismissedIds.length} dismissed alert{dismissedIds.length === 1 ? '' : 's'} hidden
                </span>
                <button
                  type="button"
                  onClick={handleRestoreDismissed}
                  className="text-xs font-semibold text-[#D4AF37] hover:underline flex items-center gap-1.5 cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Restore all</span>
                </button>
              </div>
            )}

            <div className="px-4 sm:px-5 py-3 flex items-center justify-between text-[11px] font-mono text-slate-500">
              <span>T.U.T. Private Lending Authority</span>
              <span>{APP_VERSION_DISPLAY}</span>
            </div>
          </motion.div>
        ) : (
          <motion.div
            key="notif-feed-panel"
            initial={{ opacity: 0, x: -12 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: 12 }}
            transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
            className={
              inlinePage
                ? 'rounded-2xl bg-[#0a1128] border border-white/[0.08] overflow-hidden shadow-xl'
                : 'flex-1 flex flex-col bg-[#0a1128] overflow-hidden'
            }
          >
            {/* Search & Horizontally Scrollable Gold Tabs */}
            <div className="p-4 border-b border-white/[0.08] space-y-3 shrink-0 bg-[#080F24]">
              <div className="relative">
                <Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  placeholder="Filter alerts by keyword..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="w-full pl-9 pr-8 py-2 rounded-xl bg-[#0F1936] border border-white/10 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-[#D4AF37]/60 transition-colors"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-200 cursor-pointer"
                    title="Clear search"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              {/* Horizontally Scrollable Category Tabs — never truncated */}
              <div className="flex items-center gap-2 overflow-x-auto pb-1 hide-scrollbar">
                {[
                  { id: 'all', label: 'All' },
                  { id: 'unread', label: unreadCount > 0 ? `Unread (${unreadCount})` : 'Unread' },
                  { id: 'financial', label: 'Money' },
                  { id: 'charter', label: 'Plan' },
                  { id: 'security', label: 'Security' }
                ].map(tab => {
                  const selected = activeFilter === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setActiveFilter(tab.id as any)}
                      className={`shrink-0 whitespace-nowrap px-3.5 py-1.5 rounded-xl text-xs font-semibold transition-all cursor-pointer ${
                        selected
                          ? 'bg-[#D4AF37] text-[#050914] font-bold shadow-md shadow-[#D4AF37]/20'
                          : 'bg-[#101A3B] text-slate-300 border border-white/10 hover:text-white hover:border-[#D4AF37]/35'
                      }`}
                    >
                      {tab.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Push Opt-in Banner (if permission default & not dismissed) */}
            {notificationPermission === 'default' && !pushBannerDismissed && onRequestPermission && (
              <div className="px-4 py-3 bg-[#D4AF37]/[0.08] border-b border-[#D4AF37]/25 flex flex-wrap sm:flex-nowrap items-center justify-between gap-3 shrink-0">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-9 h-9 rounded-xl bg-[#D4AF37]/15 border border-[#D4AF37]/35 flex items-center justify-center text-[#D4AF37] shrink-0">
                    <Bell className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-white truncate">
                      {pushPlatform === 'nativine-android' || pushPlatform === 'nativine-ios'
                        ? 'Turn on mobile push alerts'
                        : 'Turn on device alerts'}
                    </p>
                    <p className="text-[11px] text-slate-400 truncate">
                      Get instant alerts for loan approvals, deposits, and due dates.
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0 ml-12 sm:ml-0">
                  {onDismissPushPrompt && (
                    <button
                      type="button"
                      onClick={onDismissPushPrompt}
                      className="px-2.5 py-1.5 rounded-lg text-[11px] font-medium text-slate-400 hover:text-white transition-colors cursor-pointer whitespace-nowrap"
                    >
                      Not now
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={isSubscribingPush}
                    onClick={onRequestPermission}
                    className="px-3 py-1.5 rounded-lg bg-[#D4AF37] hover:bg-[#e1be49] text-[#050914] text-[11px] font-bold transition-colors cursor-pointer disabled:opacity-60 flex items-center gap-1.5 whitespace-nowrap"
                  >
                    {isSubscribingPush && <RefreshCw className="w-3 h-3 animate-spin" />}
                    <span>{isSubscribingPush ? 'Enabling...' : 'Enable Notifications'}</span>
                  </button>
                </div>
              </div>
            )}

            {/* Rich Promotional Notification Cards (Hidden if opted out) */}
            {promoEnabled && promoItems.length > 0 && activeFilter === 'all' && !searchQuery.trim() && (
              <div className="px-4 py-3 space-y-3 border-b border-white/[0.06] bg-[#060c1a]/60">
                {promoItems.map((promo) => (
                  <PromoCard
                    key={promo.id}
                    id={promo.id}
                    campaignId={promo.campaignId}
                    title={promo.title}
                    body={promo.body}
                    ctaLabel={promo.ctaLabel}
                    bannerUrl={promo.bannerUrl}
                    targetUrl={promo.targetUrl}
                    tierAccent={promo.tierAccent}
                    originalPrice={promo.originalPrice}
                    discountedPrice={promo.discountedPrice}
                    discountPercent={promo.discountPercent}
                    offerEndAt={promo.offerEndAt}
                    compact
                    onAction={(url, id) => {
                      handlePromoAction(url, id);
                      onClose();
                    }}
                    onDismiss={handlePromoDismiss}
                  />
                ))}
              </div>
            )}

            {/* Urgent Advisory Strip */}
            {activeFilter === 'all' && !searchQuery && urgentItem && (
              <div className="px-4 py-2.5 bg-amber-500/[0.08] border-b border-amber-500/25 flex items-center justify-between gap-3 shrink-0">
                <div className="flex items-center gap-2 min-w-0">
                  <AlertTriangle className="w-4 h-4 text-[#D4AF37] shrink-0" />
                  <p className="text-xs font-medium text-amber-100 truncate">
                    {urgentItem.title}
                  </p>
                </div>
                {urgentItem.actionType && (
                  <button
                    type="button"
                    onClick={() => handleNotificationAction(urgentItem)}
                    className="text-xs font-bold text-[#D4AF37] hover:underline flex items-center gap-1 shrink-0 cursor-pointer"
                  >
                    <span>{urgentItem.actionType === 'pay_due' ? 'Pay Now' : 'Review'}</span>
                    <ArrowRight className="w-3 h-3" />
                  </button>
                )}
              </div>
            )}

            {/* Chronologically Grouped Notification Feed */}
            <div className={inlinePage ? 'min-h-[300px] p-3 sm:p-4 space-y-5' : 'flex-1 overflow-y-auto custom-scrollbar min-h-[240px] p-3 sm:p-4 space-y-5'}>
              {filteredNotifications.length === 0 ? (
                <div className="py-16 px-6 text-center space-y-3">
                  <div className="w-12 h-12 rounded-2xl bg-[#101A3B] border border-[#D4AF37]/20 flex items-center justify-center text-[#D4AF37] mx-auto">
                    <BellOff className="w-5 h-5" />
                  </div>
                  <h4 className="text-sm font-semibold text-white">
                    {searchQuery ? 'No matching alerts' : activeFilter === 'unread' ? 'No unread alerts' : 'You’re all caught up'}
                  </h4>
                  <p className="text-xs text-slate-400 max-w-[280px] mx-auto leading-relaxed">
                    {searchQuery
                      ? 'Try clearing your search filter or switching tabs.'
                      : 'Updates about loans, deposits, and plan limits appear here automatically.'}
                  </p>
                  {dismissedIds.length > 0 && !searchQuery && activeFilter === 'all' && (
                    <button
                      type="button"
                      onClick={handleRestoreDismissed}
                      className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#D4AF37] hover:underline pt-1 cursor-pointer"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>Restore {dismissedIds.length} dismissed alert{dismissedIds.length === 1 ? '' : 's'}</span>
                    </button>
                  )}
                </div>
              ) : (
                <AnimatePresence initial={false}>
                  {groupedNotifications.map((group) => (
                    <div key={group.label} className="space-y-2.5">
                      <div className="px-1 flex items-center justify-between">
                        <span className="text-[11px] font-bold uppercase tracking-wider text-[#D4AF37]/90">
                          {group.label}
                        </span>
                        <span className="text-[10.5px] text-slate-500">
                          Swipe left to delete
                        </span>
                      </div>

                      <div className="space-y-2.5">
                        {group.items.map((notif) => {
                          const isUnread = !notif.read;
                          const timeFormatted = safeFormatDistanceToNow(notif.timestamp);
                          const { boxClass, pillClass, icon } = getCategoryIconBox(notif);

                          const handleSwipeEnd = (_event: MouseEvent | TouchEvent | PointerEvent, info: PanInfo) => {
                            if (info.offset.x < -75 || info.velocity.x < -450) {
                              handleDismiss(notif.id);
                            }
                          };

                          return (
                            <div
                              key={notif.id}
                              className="relative rounded-2xl overflow-hidden bg-rose-600/90"
                            >
                              {/* Swipe Left Delete Backdrop */}
                              <div className="absolute inset-0 flex items-center justify-end px-5 text-white pointer-events-none">
                                <div className="flex items-center gap-1.5 text-xs font-bold">
                                  <Trash2 className="w-4 h-4" />
                                  <span>Delete</span>
                                </div>
                              </div>

                              <motion.div
                                layout
                                drag="x"
                                dragConstraints={{ left: -120, right: 0 }}
                                dragElastic={{ left: 0.2, right: 0.04 }}
                                dragSnapToOrigin
                                onDragEnd={handleSwipeEnd}
                                initial={{ opacity: 0, y: 6 }}
                                animate={{ opacity: 1, y: 0 }}
                                exit={{ opacity: 0, x: -180, height: 0 }}
                                transition={{ duration: 0.18 }}
                                onClick={() => {
                                  if (notif.actionType) {
                                    handleNotificationAction(notif);
                                  } else {
                                    handleMarkAsRead(notif.id);
                                  }
                                }}
                                className={`relative z-10 p-3.5 sm:p-4 rounded-2xl border transition-colors cursor-pointer ${
                                  isUnread
                                    ? 'bg-[#101C3F] border-white/10 border-l-[3px] border-l-[#D4AF37] hover:bg-[#14234E]'
                                    : 'bg-[#081024] border-white/[0.06] opacity-75 hover:opacity-95'
                                }`}
                              >
                                <div className="flex items-start gap-3">
                                  {/* 48x48 Category Icon */}
                                  <div className={`w-12 h-12 rounded-2xl border flex items-center justify-center shrink-0 ${boxClass}`}>
                                    {icon}
                                  </div>

                                  {/* Card Content */}
                                  <div className="flex-1 min-w-0">
                                    {/* Row 1: Title Left + Time & Unread Gold Dot Right */}
                                    <div className="flex items-start justify-between gap-2">
                                      <h4 className={`text-sm leading-snug line-clamp-1 ${isUnread ? 'font-bold text-white' : 'font-semibold text-slate-300'}`}>
                                        {notif.title}
                                      </h4>
                                      <div className="flex items-center gap-1.5 shrink-0 pt-0.5">
                                        <span className="text-[11px] font-medium text-slate-400 whitespace-nowrap">
                                          {timeFormatted}
                                        </span>
                                        {isUnread && (
                                          <span
                                            className="w-2.5 h-2.5 rounded-full bg-[#D4AF37] shrink-0 shadow-[0_0_8px_rgba(212,175,55,0.65)]"
                                            title="Unread"
                                          />
                                        )}
                                      </div>
                                    </div>

                                    {/* Row 2: Body clamped to 2 lines */}
                                    <p className={`text-xs mt-1 leading-relaxed line-clamp-2 ${isUnread ? 'text-slate-300' : 'text-slate-400'}`}>
                                      {notif.body}
                                    </p>

                                    {/* Row 3: Category Pill Left + Action Button Right (No duplicate time) */}
                                    <div className="flex items-center justify-between gap-2 mt-2.5">
                                      <div className="flex items-center gap-1.5 min-w-0">
                                        {notif.categoryLabel && (
                                          <span className={`inline-flex items-center px-2 py-0.5 rounded-md border text-[10.5px] font-semibold ${pillClass}`}>
                                            {notif.categoryLabel}
                                          </span>
                                        )}
                                        {notif.priority === 'urgent' && (
                                          <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-rose-500/15 border border-rose-500/30 text-[10.5px] font-semibold text-rose-300">
                                            Action needed
                                          </span>
                                        )}
                                      </div>

                                      {notif.actionType && (
                                        <button
                                          type="button"
                                          onClick={(e) => {
                                            e.stopPropagation();
                                            handleNotificationAction(notif);
                                          }}
                                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#D4AF37]/15 hover:bg-[#D4AF37]/25 border border-[#D4AF37]/35 text-[11px] font-bold text-[#D4AF37] shrink-0 cursor-pointer transition-colors"
                                        >
                                          <span>{getActionLabel(notif.actionType)}</span>
                                          <ArrowRight className="w-3 h-3" />
                                        </button>
                                      )}
                                    </div>
                                  </div>
                                </div>
                              </motion.div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                </AnimatePresence>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Quiet Footer */}
      <div
        className={
          inlinePage
            ? 'px-4 py-3 rounded-2xl bg-[#0a1128] border border-white/[0.08] flex items-center justify-between text-[11px] text-slate-400'
            : 'px-4 py-2.5 bg-[#0a1128] border-t border-white/[0.08] flex items-center justify-between text-[11px] text-slate-400 shrink-0'
        }
      >
        <span>T.U.T. Member Alerts</span>
        {!isSettingsOpen ? (
          <button
            type="button"
            onClick={() => setIsSettingsOpen(true)}
            className="text-[#D4AF37] hover:underline font-semibold transition-colors cursor-pointer"
          >
            Preferences
          </button>
        ) : (
          <button
            type="button"
            onClick={() => setIsSettingsOpen(false)}
            className="text-[#D4AF37] hover:underline font-semibold transition-colors cursor-pointer"
          >
            Done
          </button>
        )}
      </div>
    </motion.div>
  );

  if (inlinePage) {
    return pageShell;
  }

  return (
    <div className="fixed inset-0 z-[120] flex items-end sm:items-stretch sm:justify-end sm:p-3.5 bg-slate-950/75 backdrop-blur-sm">
      <div className="fixed inset-0" onClick={onClose} />
      {pageShell}
    </div>
  );
};
