import React, { useCallback, useEffect, useState } from 'react';
import {
  BadgeCheck,
  BarChart3,
  CheckCircle2,
  Clock,
  History,
  Home,
  Image as ImageIcon,
  KeyRound,
  Keyboard,
  Link2,
  Loader2,
  Lock,
  QrCode,
  ShieldAlert,
  Ticket,
  User,
  XCircle
} from 'lucide-react';
import { GoogleAuthProvider, onAuthStateChanged, signInWithPopup } from 'firebase/auth';
import { auth } from '../../firebase';
import type {
  MerchantDashboardData,
  MerchantHomeData,
  MerchantPublicInfo,
  MerchantSessionView
} from '../../types/sponsorship';
import { formatBanglaTimeAgo } from '../../utils/merchantAnalytics';
import { MerchantScannerOverlay } from './MerchantScannerOverlay';
import { MerchantOwnerSections } from './MerchantDashboardSection';

interface MerchantModePageProps {
  campaignToken: string;
}

type MerchantTab = 'home' | 'coupons' | 'report' | 'history' | 'creatives' | 'profile';

export const MerchantModePage: React.FC<MerchantModePageProps> = ({ campaignToken }) => {
  const [loading, setLoading] = useState(true);
  const [fatalError, setFatalError] = useState('');
  const [fatalErrorCode, setFatalErrorCode] = useState('');
  const [retrySeq, setRetrySeq] = useState(0);
  const [campaign, setCampaign] = useState<MerchantPublicInfo | null>(null);
  const [session, setSession] = useState<MerchantSessionView | null>(null);
  const [homeData, setHomeData] = useState<MerchantHomeData | null>(null);
  const [dashboardData, setDashboardData] = useState<MerchantDashboardData | null>(null);
  const [tab, setTab] = useState<MerchantTab>(() => {
    if (typeof window !== 'undefined') {
      const t = new URLSearchParams(window.location.search).get('tab');
      if (t === 'coupons' || t === 'report' || t === 'history' || t === 'creatives' || t === 'profile') {
        return t;
      }
    }
    return 'home';
  });

  // Firebase Auth user tracking (for zero-PIN linked account access & Claim Owner)
  const [fbReady, setFbReady] = useState(false);
  const [fbUserEmail, setFbUserEmail] = useState('');
  const [claimBusy, setClaimBusy] = useState(false);
  const [claimMsg, setClaimMsg] = useState('');

  // Shift login state
  const [pin, setPin] = useState('');
  const [loginBusy, setLoginBusy] = useState(false);
  const [loginError, setLoginError] = useState('');
  const [lockedUntilMs, setLockedUntilMs] = useState(0);

  // Scanner overlay state
  const [scannerMode, setScannerMode] = useState<'scan' | 'manual' | null>(() => {
    if (typeof window !== 'undefined') {
      const s = new URLSearchParams(window.location.search).get('scan');
      if (s === '1') return 'scan';
    }
    return null;
  });
  const [toastMsg, setToastMsg] = useState('');

  const notify = useCallback((msg: string) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg((prev) => (prev === msg ? '' : prev)), 2600);
  }, []);

  useEffect(() => {
    const fallbackTimer = window.setTimeout(() => {
      setFbReady(true);
    }, 1500);
    const unsub = onAuthStateChanged(auth, (u) => {
      window.clearTimeout(fallbackTimer);
      setFbUserEmail(u?.email || '');
      setFbReady(true);
    });
    return () => {
      window.clearTimeout(fallbackTimer);
      unsub();
    };
  }, []);

  const getAuthHeaders = useCallback(async (): Promise<Record<string, string>> => {
    const out: Record<string, string> = { 'X-Campaign-Id': campaignToken };
    try {
      const idToken = await auth.currentUser?.getIdToken();
      if (idToken) {
        out.Authorization = `Bearer ${idToken}`;
      }
    } catch {
      // Fall back to PIN session cookie if present
    }
    return out;
  }, [campaignToken]);

  const fetchHome = useCallback(async () => {
    const authHeaders = await getAuthHeaders();
    const resp = await fetch('/api/merchant/home', {
      credentials: 'include',
      headers: { 'X-Requested-With': 'tut-merchant', ...authHeaders }
    });
    const out = await resp.json().catch(() => ({}));
    if (resp.status === 401 || resp.status === 403) {
      setSession(null);
      setHomeData(null);
      setDashboardData(null);
      return false;
    }
    if (resp.ok && out?.success && out?.data) {
      const h = out.data as MerchantHomeData;
      setHomeData(h);
      setCampaign(h.campaign);
      setSession(h.session);
      // Enforce staff tab restriction even on direct URL (?tab=report, ?tab=history, ?tab=creatives)
      if (h.session.role === 'staff' && (tab === 'report' || tab === 'history' || tab === 'creatives')) {
        setTab('home');
      }
      return true;
    }
    return false;
  }, [tab, getAuthHeaders]);

  const fetchOwnerDashboard = useCallback(async (from?: string, to?: string) => {
    const qs = new URLSearchParams();
    if (from) qs.set('from', from);
    if (to) qs.set('to', to);
    const authHeaders = await getAuthHeaders();
    const resp = await fetch(`/api/merchant/dashboard${qs.toString() ? `?${qs.toString()}` : ''}`, {
      credentials: 'include',
      headers: { 'X-Requested-With': 'tut-merchant', ...authHeaders }
    });
    const out = await resp.json().catch(() => ({}));
    if (resp.ok && out?.success && out?.data) {
      setDashboardData(out.data as MerchantDashboardData);
    } else if (resp.status === 403) {
      setDashboardData(null);
      setTab('home');
    }
  }, [getAuthHeaders]);

  // Initial context check — auto-opens Merchant Mode via 12h PIN cookie OR linked Firebase Auth UID!
  useEffect(() => {
    if (!fbReady) return;
    let active = true;
    document.title = 'T.U.T. Merchant Mode';
    setLoading(true);
    setFatalError('');
    setFatalErrorCode('');

    (async () => {
      try {
        const authHeaders = await getAuthHeaders();
        const resp = await fetch(`/api/merchant/context/${encodeURIComponent(campaignToken)}`, {
          credentials: 'include',
          headers: authHeaders
        });
        const out = await resp.json().catch(() => ({}));
        if (!active) return;
        if (!resp.ok || !out?.success || !out?.campaign) {
          const code = String(out?.errorCode || (resp.status >= 500 ? 'SERVER_ERROR' : 'NOT_FOUND'));
          setFatalErrorCode(code);
          setFatalError(
            out?.message ||
              (code === 'SERVER_ERROR'
                ? 'সার্ভারে সাময়িক সমস্যা হয়েছে, অনুগ্রহ করে আবার চেষ্টা করুন।'
                : 'এই Merchant লিংকটি পাওয়া যায়নি।')
          );
          return;
        }
        setCampaign(out.campaign as MerchantPublicInfo);
        document.title = `${out.campaign.businessName} — Merchant Mode`;
        if (out.unlocked && out.session) {
          setSession(out.session as MerchantSessionView);
          await fetchHome();
          if (out.session.role === 'owner') {
            await fetchOwnerDashboard();
          } else {
            setTab((prev) =>
              prev === 'report' || prev === 'history' || prev === 'creatives' ? 'home' : prev
            );
          }
        }
      } catch {
        if (active) {
          setFatalErrorCode('SERVER_ERROR');
          setFatalError('সার্ভারে সাময়িক সমস্যা হয়েছে, অনুগ্রহ করে আবার চেষ্টা করুন।');
        }
      } finally {
        if (active) setLoading(false);
      }
    })();

    return () => {
      active = false;
    };
  }, [campaignToken, fbReady, retrySeq, getAuthHeaders, fetchHome, fetchOwnerDashboard]);

  // Live refresh every 12 seconds when tab visible (no page reload!)
  useEffect(() => {
    if (!session) return;
    const t = setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
      void fetchHome();
      if (session.role === 'owner') {
        void fetchOwnerDashboard();
      }
    }, 12000);
    return () => clearInterval(t);
  }, [session, fetchHome, fetchOwnerDashboard]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (pin.length !== 4 || loginBusy) return;
    setLoginBusy(true);
    setLoginError('');
    try {
      const resp = await fetch('/api/merchant/login', {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'tut-merchant'
        },
        body: JSON.stringify({ campaignToken, pin })
      });
      const out = await resp.json().catch(() => ({}));
      if (resp.ok && out?.success && out?.session) {
        setPin('');
        setLockedUntilMs(0);
        setSession(out.session as MerchantSessionView);
        setCampaign(out.campaign as MerchantPublicInfo);
        await fetchHome();
        if (out.session.role === 'owner') {
          await fetchOwnerDashboard();
        } else {
          setTab('home');
        }
        notify('Merchant Mode চালু হয়েছে (১২ ঘণ্টার সেশন)');
      } else {
        setPin('');
        if (out?.lockedUntilMs) setLockedUntilMs(Number(out.lockedUntilMs));
        setLoginError(out?.message || 'PIN সঠিক নয়');
      }
    } catch {
      setLoginError('নেটওয়ার্ক সমস্যা। আবার চেষ্টা করুন।');
    } finally {
      setLoginBusy(false);
    }
  };

  const handleLock = async () => {
    try {
      await fetch('/api/merchant/logout', {
        method: 'POST',
        credentials: 'include',
        headers: { 'X-Requested-With': 'tut-merchant' }
      });
    } finally {
      setSession(null);
      setHomeData(null);
      setDashboardData(null);
      setScannerMode(null);
      setPin('');
      setTab('home');
      notify('ডিভাইস লক করা হয়েছে। আবার PIN দিতে হবে।');
    }
  };

  const handleClaimOwnerAccount = async () => {
    if (claimBusy) return;
    setClaimBusy(true);
    setClaimMsg('');
    try {
      let currentUser = auth.currentUser;
      if (!currentUser) {
        const provider = new GoogleAuthProvider();
        const cred = await signInWithPopup(auth, provider);
        currentUser = cred.user;
        setFbUserEmail(currentUser.email || '');
      }
      const idToken = await currentUser.getIdToken();
      const resp = await fetch('/api/merchant/claim-owner', {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'tut-merchant',
          Authorization: `Bearer ${idToken}`
        },
        body: JSON.stringify({ campaignToken })
      });
      const out = await resp.json().catch(() => ({}));
      if (resp.ok && out?.success) {
        const msg = out.message || 'আপনার ব্যবসা সফলভাবে অ্যাকাউন্টে যুক্ত হয়েছে!';
        setClaimMsg(msg);
        notify(msg);
      } else {
        setClaimMsg(out?.message || 'ব্যবসা যুক্ত করা যায়নি।');
      }
    } catch (err: any) {
      if (err?.code === 'auth/popup-closed-by-user') {
        setClaimMsg('লগইন বাতিল করা হয়েছে।');
      } else {
        setClaimMsg('Google লগইন সম্পন্ন করা যায়নি। আবার চেষ্টা করুন।');
      }
    } finally {
      setClaimBusy(false);
    }
  };

  const switchTab = (next: MerchantTab) => {
    if (session?.role === 'staff' && (next === 'report' || next === 'history' || next === 'creatives')) {
      notify('এই পেজটি দেখার অনুমতি শুধু মালিকের আছে।');
      return;
    }
    setTab(next);
    if (next !== 'home' && session?.role === 'owner') {
      void fetchOwnerDashboard();
    }
  };

  const handleAfterRedeem = () => {
    void fetchHome();
    if (session?.role === 'owner') {
      void fetchOwnerDashboard();
    }
  };

  const renderDeltaBadge = (delta: number | null) => {
    if (delta === null) return <span className="text-[10px] text-slate-500">গতকালের তুলনায় —</span>;
    const pos = delta >= 0;
    return (
      <span className={`text-[10px] font-mono font-bold ${pos ? 'text-emerald-400' : 'text-rose-400'}`}>
        {pos ? `+${delta}%` : `${delta}%`} গতকালের তুলনায়
      </span>
    );
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-[#060C1D] text-white flex flex-col items-center justify-center gap-3 p-6">
        <Loader2 className="w-8 h-8 animate-spin text-amber-400" />
        <div className="text-sm font-bold text-slate-300">Merchant Mode লোড হচ্ছে...</div>
      </div>
    );
  }

  if (fatalError || !campaign) {
    return (
      <div className="min-h-screen bg-[#060C1D] text-white flex items-center justify-center p-5">
        <div className="max-w-sm w-full rounded-3xl bg-[#0B1430] border border-rose-500/35 p-8 text-center space-y-4">
          <XCircle className="w-12 h-12 text-rose-400 mx-auto" />
          <h1 className="text-lg font-black">{fatalError || 'লিংক পাওয়া যায়নি'}</h1>
          {fatalErrorCode === 'SERVER_ERROR' ? (
            <button
              type="button"
              onClick={() => setRetrySeq((s) => s + 1)}
              className="inline-block px-5 py-2.5 rounded-xl bg-amber-400 text-slate-950 font-black text-xs cursor-pointer"
            >
              আবার চেষ্টা করুন
            </button>
          ) : fatalErrorCode === 'WRONG_TYPE' ? (
            <p className="text-xs text-slate-400">
              অনুগ্রহ করে Merchant লিংক (mer_) ব্যবহার করুন।
            </p>
          ) : fatalErrorCode === 'REVOKED' ? (
            <p className="text-xs text-slate-400">
              নতুন লিংকের জন্য অ্যাডমিনের সাথে যোগাযোগ করুন।
            </p>
          ) : null}
          <div>
            <a
              href="/advertise"
              className="inline-block px-5 py-2.5 rounded-xl bg-slate-800 border border-white/10 text-slate-200 font-bold text-xs"
            >
              বিজ্ঞাপন পেজে যান
            </a>
          </div>
        </div>
      </div>
    );
  }

  // LOCKED SHIFT LOGIN SCREEN (PIN once per 12h!)
  if (!session) {
    const isLockedOut = lockedUntilMs > Date.now();
    return (
      <div className="min-h-screen bg-[#060C1D] text-white flex flex-col items-center justify-center p-5">
        <div className="w-full max-w-sm rounded-3xl bg-[#0B1430] border border-amber-500/30 p-6 sm:p-7 space-y-6 shadow-2xl">
          <div className="text-center space-y-2.5">
            {campaign.logoUrl ? (
              <img
                src={campaign.logoUrl}
                alt={campaign.businessName}
                className="w-16 h-16 mx-auto rounded-2xl object-cover bg-slate-950 border border-white/15"
              />
            ) : (
              <div className="w-16 h-16 mx-auto rounded-2xl bg-amber-500/15 border border-amber-500/35 flex items-center justify-center text-2xl font-black text-amber-300">
                {campaign.businessName.charAt(0).toUpperCase()}
              </div>
            )}
            <div className="flex items-center justify-center gap-1.5">
              <h1 className="text-xl font-black text-white">{campaign.businessName}</h1>
              <BadgeCheck className="w-5 h-5 text-amber-400 shrink-0" />
            </div>
            <p className="text-xs text-slate-400">
              শিফটে একবার ৪-ডিজিট Owner বা Staff PIN দিন। এরপর ১২ ঘণ্টা শুধু QR স্ক্যান করে কুপন যাচাই করতে পারবেন।
            </p>
          </div>

          <form onSubmit={handleLogin} className="space-y-4">
            <div className="space-y-2">
              <label className="text-xs font-bold text-slate-300 flex items-center gap-1.5 justify-center">
                <KeyRound className="w-3.5 h-3.5 text-amber-400" />
                <span>গোপন ৪-ডিজিট PIN</span>
              </label>
              <input
                autoFocus
                type="password"
                inputMode="numeric"
                maxLength={4}
                value={pin}
                disabled={isLockedOut || loginBusy}
                onChange={(e) => setPin(e.target.value.replace(/[^\d]/g, '').slice(0, 4))}
                placeholder="••••"
                autoComplete="off"
                className="w-full rounded-2xl bg-slate-950 border border-amber-500/35 py-4 text-center text-3xl font-mono tracking-[0.45em] text-amber-300 focus:outline-none focus:border-amber-400"
              />
            </div>

            {loginError && (
              <div className="rounded-xl bg-rose-500/15 border border-rose-500/40 px-3.5 py-2.5 text-xs text-rose-200 flex items-start gap-2">
                <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5 text-rose-400" />
                <span>{loginError}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={pin.length !== 4 || loginBusy || isLockedOut}
              className="w-full py-3.5 rounded-2xl bg-gradient-to-r from-amber-400 to-amber-500 hover:from-amber-300 hover:to-amber-400 text-slate-950 font-black text-sm disabled:opacity-45 cursor-pointer flex items-center justify-center gap-2"
            >
              {loginBusy ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" /> যাচাই হচ্ছে...
                </>
              ) : (
                'Merchant Mode চালু করুন'
              )}
            </button>
          </form>

          <p className="text-[11px] text-center text-slate-500">
            ৫ বার ভুল PIN দিলে নিরাপত্তার জন্য ১৫ মিনিট লক থাকবে।
          </p>
        </div>
      </div>
    );
  }

  const isOwner = session.role === 'owner';
  const roleLabel = isOwner ? 'মালিক (Owner)' : `স্টাফ: ${session.actorName}`;
  const navItems: Array<{ id: MerchantTab; label: string; icon: any }> = isOwner
    ? [
        { id: 'home', label: 'হোম', icon: Home },
        { id: 'coupons', label: 'কুপন', icon: Ticket },
        { id: 'report', label: 'রিপোর্ট', icon: BarChart3 },
        { id: 'creatives', label: 'ক্রিয়েটিভ', icon: ImageIcon },
        { id: 'history', label: 'হিস্ট্রি', icon: History },
        { id: 'profile', label: 'প্রোফাইল', icon: User }
      ]
    : [
        { id: 'home', label: 'হোম', icon: Home },
        { id: 'coupons', label: 'আজকের তালিকা', icon: Ticket },
        { id: 'profile', label: 'প্রোফাইল', icon: User }
      ];

  return (
    <div className="min-h-screen bg-[#060C1D] text-slate-100 pb-24">
      {/* Top Bar */}
      <header className="sticky top-0 z-30 bg-[#070E24]/95 backdrop-blur-md border-b border-amber-500/20">
        <div className="max-w-lg mx-auto px-4 py-3 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            {campaign.logoUrl ? (
              <img
                src={campaign.logoUrl}
                alt={campaign.businessName}
                className="w-10 h-10 rounded-xl object-cover bg-slate-950 border border-white/15 shrink-0"
              />
            ) : (
              <div className="w-10 h-10 rounded-xl bg-amber-500/15 border border-amber-500/35 flex items-center justify-center font-black text-amber-300 shrink-0">
                {campaign.businessName.charAt(0).toUpperCase()}
              </div>
            )}
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <span className="text-sm font-black text-white truncate">{campaign.businessName}</span>
                <BadgeCheck className="w-4 h-4 text-amber-400 shrink-0" />
              </div>
              <div className="inline-flex items-center gap-1.5 text-[11px] font-bold text-emerald-400">
                <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
                <span>Merchant Mode চালু · {roleLabel}</span>
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={() => void handleLock()}
            className="shrink-0 px-3 py-2 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/35 text-rose-200 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
            title="Lock device"
          >
            <Lock className="w-3.5 h-3.5" />
            <span>লক</span>
          </button>
        </div>
      </header>

      {/* Subtle Toast */}
      {toastMsg && (
        <div className="fixed top-16 left-1/2 -translate-x-1/2 z-40 px-4 py-2 rounded-xl bg-emerald-500 text-slate-950 font-black text-xs shadow-2xl">
          {toastMsg}
        </div>
      )}

      {/* Main Content */}
      <main className="max-w-lg mx-auto px-4 py-5 space-y-5">
        {tab === 'home' && (
          <>
            {/* Owner claim-to-Google-account CTA */}
            {isOwner && (
              <div className="rounded-2xl bg-[#0B1430] border border-amber-500/30 p-3.5 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-xs font-black text-amber-300 flex items-center gap-1.5">
                      <Link2 className="w-3.5 h-3.5" />
                      <span>অ্যাকাউন্ট লিংক</span>
                    </div>
                    <div className="text-[11px] text-slate-400">
                      {fbUserEmail
                        ? `লগইন: ${fbUserEmail}`
                        : 'Google অ্যাকাউন্টে যুক্ত করলে ভবিষ্যতে PIN ছাড়াই Deals থেকে খুলতে পারবেন।'}
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={claimBusy}
                    onClick={() => void handleClaimOwnerAccount()}
                    className="px-3 py-1.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 text-[11px] font-black cursor-pointer shrink-0 disabled:opacity-50"
                  >
                    {claimBusy ? 'যুক্ত হচ্ছে...' : 'আমার অ্যাকাউন্টে যুক্ত করুন'}
                  </button>
                </div>
                {claimMsg && (
                  <div className="text-[11px] text-emerald-300 font-semibold">{claimMsg}</div>
                )}
              </div>
            )}

            {/* Expiry warning */}
            {campaign.isExpired && (
              <div className="rounded-2xl bg-amber-500/15 border border-amber-400/45 p-3.5 text-xs text-amber-200 flex items-center justify-between gap-3">
                <span>ক্যাম্পেইনের মেয়াদ শেষ হয়েছে — স্ক্যানিং বন্ধ।</span>
                {isOwner && (
                  <a
                    href={`/advertise?renew=${encodeURIComponent(campaign.campaignToken)}`}
                    className="px-3 py-1.5 rounded-lg bg-amber-400 text-slate-950 font-black shrink-0"
                  >
                    নবায়ন
                  </a>
                )}
              </div>
            )}

            {/* HUGE GOLD SCAN BUTTON (Visual 1) */}
            <button
              type="button"
              onClick={() => setScannerMode('scan')}
              className="w-full py-6 px-5 rounded-3xl bg-gradient-to-br from-amber-300 via-amber-400 to-amber-500 hover:from-amber-200 hover:to-amber-400 text-slate-950 shadow-[0_12px_36px_rgba(245,158,11,0.35)] flex flex-col items-center justify-center gap-2.5 cursor-pointer transition-transform active:scale-[0.99]"
            >
              <div className="w-16 h-16 rounded-2xl bg-slate-950/15 flex items-center justify-center">
                <QrCode className="w-10 h-10 text-slate-950" />
              </div>
              <div className="text-2xl font-black tracking-tight">কুপন স্ক্যান করুন</div>
              <div className="text-xs font-bold text-slate-900/80">
                ক্যামেরা দিয়ে ৩ সেকেন্ডে যাচাই — PIN লাগবে না
              </div>
            </button>

            {/* Secondary Manual Code Button */}
            <button
              type="button"
              onClick={() => setScannerMode('manual')}
              className="w-full py-3.5 rounded-2xl bg-[#0B1430] hover:bg-[#111E46] border border-amber-500/30 text-amber-300 font-black text-sm inline-flex items-center justify-center gap-2 cursor-pointer"
            >
              <Keyboard className="w-4 h-4" />
              <span>কোড লিখে যাচাই করুন</span>
            </button>

            {/* Today Stats (vs yesterday) */}
            <div className="grid grid-cols-2 gap-3">
              <div className="rounded-2xl bg-[#0B1430] border border-white/10 p-4 space-y-1">
                <div className="flex items-center justify-between text-xs text-slate-400 font-bold">
                  <span>আজকের রিডিম</span>
                  <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                </div>
                <div className="text-3xl font-black font-mono tabular-nums text-emerald-300">
                  {homeData?.todayRedeemed.current ?? 0}
                </div>
                {renderDeltaBadge(homeData?.todayRedeemed.deltaPercent ?? null)}
              </div>

              <div className="rounded-2xl bg-[#0B1430] border border-white/10 p-4 space-y-1">
                <div className="flex items-center justify-between text-xs text-slate-400 font-bold">
                  <span>আজকের ক্লেইম</span>
                  <Ticket className="w-4 h-4 text-amber-400" />
                </div>
                <div className="text-3xl font-black font-mono tabular-nums text-amber-300">
                  {homeData?.todayClaims.current ?? 0}
                </div>
                {renderDeltaBadge(homeData?.todayClaims.deltaPercent ?? null)}
              </div>
            </div>

            {/* Recent Verifications */}
            <section className="rounded-3xl bg-[#0B1430] border border-white/10 overflow-hidden">
              <div className="px-4 py-3 border-b border-white/10 flex items-center justify-between">
                <span className="text-sm font-black text-white">সাম্প্রতিক যাচাই</span>
                <span className="text-[11px] font-mono text-slate-400">
                  {homeData?.recentVerifications.length ?? 0} টি
                </span>
              </div>
              {!homeData || homeData.recentVerifications.length === 0 ? (
                <div className="p-6 text-center text-xs text-slate-400">
                  এখনো কোনো কুপন স্ক্যান করা হয়নি।
                </div>
              ) : (
                <div className="divide-y divide-white/5">
                  {homeData.recentVerifications.slice(0, 6).map((r) => (
                    <div key={r.id} className="px-4 py-3 flex items-center justify-between gap-2 text-xs">
                      <div className="min-w-0">
                        <div className="font-bold text-white truncate">
                          {r.memberFirstName} ·{' '}
                          <span className="text-amber-300 font-mono">{r.discountBadge}</span>
                        </div>
                        <div className="text-[11px] text-slate-400 truncate">
                          {r.couponCode} · যাচাইকারী: {r.verifiedByName}
                        </div>
                      </div>
                      <span className="text-[11px] font-bold text-emerald-300 shrink-0">
                        {formatBanglaTimeAgo(r.redeemedAt)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </>
        )}

        {/* STAFF reduced tabs (NO money, NO package/payment, NO analytics) */}
        {!isOwner && tab === 'coupons' && (
          <section className="space-y-3">
            <h2 className="text-base font-black text-white flex items-center gap-2">
              <Clock className="w-4 h-4 text-emerald-400" />
              <span>আজকের রিডিম তালিকা</span>
            </h2>
            {!homeData || homeData.recentVerifications.length === 0 ? (
              <div className="rounded-2xl bg-[#0B1430] border border-white/10 p-8 text-center text-xs text-slate-400">
                আজ এখনো কোনো কুপন যাচাই করা হয়নি।
              </div>
            ) : (
              <div className="space-y-2">
                {homeData.recentVerifications.map((r) => (
                  <div
                    key={r.id}
                    className="rounded-2xl bg-[#0B1430] border border-white/10 p-3.5 flex items-center justify-between gap-2 text-xs"
                  >
                    <div>
                      <div className="font-black text-white">{r.memberFirstName}</div>
                      <div className="font-mono text-amber-300">{r.couponCode}</div>
                      <div className="text-[11px] text-slate-400">যাচাইকারী: {r.verifiedByName}</div>
                    </div>
                    <div className="text-[11px] font-bold text-emerald-300">
                      {formatBanglaTimeAgo(r.redeemedAt)}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        )}

        {!isOwner && tab === 'profile' && (
          <section className="rounded-3xl bg-[#0B1430] border border-white/10 p-5 space-y-4">
            <div>
              <div className="text-xs text-emerald-400 font-bold">স্টাফ সেশন</div>
              <div className="text-lg font-black text-white">{session.actorName}</div>
              <div className="text-xs text-slate-400">{session.deviceInfo}</div>
            </div>
            <button
              type="button"
              onClick={() => void handleLock()}
              className="w-full py-3 rounded-2xl bg-rose-500/15 border border-rose-500/35 text-rose-200 font-black text-sm inline-flex items-center justify-center gap-2 cursor-pointer"
            >
              <Lock className="w-4 h-4" /> ডিভাইস লক করুন
            </button>
          </section>
        )}

        {/* OWNER full dashboard / coupons / report / creatives / history / profile */}
        {isOwner && tab !== 'home' && (
          dashboardData ? (
            <MerchantOwnerSections
              data={dashboardData}
              section={tab}
              onRefresh={fetchOwnerDashboard}
              onOpenScan={() => setScannerMode('scan')}
              onLock={handleLock}
              notify={notify}
              getAuthHeaders={getAuthHeaders}
            />
          ) : (
            <div className="rounded-2xl bg-[#0B1430] border border-white/10 p-10 text-center space-y-2">
              <Loader2 className="w-6 h-6 animate-spin text-amber-400 mx-auto" />
              <div className="text-xs text-slate-400">ড্যাশবোর্ড লোড হচ্ছে...</div>
            </div>
          )
        )}
      </main>

      {/* Bottom Navigation */}
      <nav className="fixed bottom-0 inset-x-0 z-30 bg-[#070E24]/95 backdrop-blur-md border-t border-white/10">
        <div className="max-w-lg mx-auto px-1 py-2 flex items-center justify-around overflow-x-auto">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => switchTab(item.id)}
                className={`flex flex-col items-center gap-0.5 px-2.5 py-1 rounded-xl text-[10px] font-bold cursor-pointer transition-colors shrink-0 ${
                  active ? 'text-amber-400' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <Icon className={`w-5 h-5 ${active ? 'text-amber-400' : 'text-slate-400'}`} />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Full-screen Scanner & Manual Code Overlay */}
      {scannerMode && (
        <MerchantScannerOverlay
          initialMode={scannerMode}
          businessName={campaign.businessName}
          isCampaignExpired={campaign.isExpired}
          onRedeemed={handleAfterRedeem}
          onClose={() => setScannerMode(null)}
          getAuthHeaders={getAuthHeaders}
        />
      )}
    </div>
  );
};
