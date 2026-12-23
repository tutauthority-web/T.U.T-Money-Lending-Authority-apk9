import React, { useEffect, useMemo, useState } from 'react';
import {
  collection,
  limit,
  onSnapshot,
  query,
  where,
  Firestore
} from 'firebase/firestore';
import {
  ArrowLeft,
  Calendar,
  Check,
  Copy,
  Crown,
  ExternalLink,
  Megaphone,
  Sparkles,
  Tag,
  Ticket,
  Loader2,
  ChevronRight,
  QrCode,
  Store,
  BarChart3,
  UserPlus,
  RefreshCw,
  AlertTriangle
} from 'lucide-react';
import { auth } from '../../firebase';
import { CouponQrModal } from './CouponQrModal';
import type {
  LiveSponsoredCampaign,
  MerchantInviteDoc,
  MyBusinessSummary,
  SponsorCategory,
  SponsorCouponDoc,
  SponsorshipConfigDoc
} from '../../types/sponsorship';
import {
  DEFAULT_SPONSORSHIP_CONFIG,
  SPONSOR_CATEGORIES,
  computeCouponEffectiveStatus,
  getMinimumLivePackagePrice,
  isBannerEligibleCampaign,
  isCampaignLiveNow,
  normalizeSponsorCategory,
  sanitizeExternalUrl
} from '../../utils/sponsorshipEngine';
import {
  focalPointToObjectPosition,
  resolveCampaignCreatives
} from '../../utils/creativeEngine';
import {
  claimSponsorCoupon,
  loadSponsorshipConfig,
  recordHonestCampaignClick,
  recordHonestDailyImpression
} from '../../services/sponsorshipService';
import { useAppPreferences } from '../../contexts/AppPreferencesContext';

interface MemberDealsViewProps {
  db: Firestore;
  userId: string;
  memberName?: string;
  memberId?: string;
  campaigns: LiveSponsoredCampaign[];
  subscriptionTier?: string;
  onBackDashboard: () => void;
  onOpenSubscription: () => void;
  addToast?: (title: string, msg: string, type?: 'info' | 'success' | 'warning') => void;
}

export const MemberDealsView: React.FC<MemberDealsViewProps> = ({
  db,
  userId,
  memberName,
  memberId,
  campaigns,
  subscriptionTier,
  onBackDashboard,
  onOpenSubscription,
  addToast
}) => {
  const { language } = useAppPreferences();
  const isBn = language === 'bn';

  const [viewMode, setViewMode] = useState<'deals' | 'coupons'>('deals');
  const [selectedCategory, setSelectedCategory] = useState<'All' | SponsorCategory>('All');
  const [config, setConfig] = useState<SponsorshipConfigDoc>(DEFAULT_SPONSORSHIP_CONFIG);
  const [myCoupons, setMyCoupons] = useState<SponsorCouponDoc[]>([]);
  const [heroIdx, setHeroIdx] = useState(0);
  const [claimingId, setClaimingId] = useState<string | null>(null);
  const [copiedCode, setCopiedCode] = useState('');
  const [qrCoupon, setQrCoupon] = useState<SponsorCouponDoc | null>(null);
  const [myBusinesses, setMyBusinesses] = useState<MyBusinessSummary[]>([]);
  const [selectedBizIdx, setSelectedBizIdx] = useState(0);
  const [pendingInvites, setPendingInvites] = useState<MerchantInviteDoc[]>([]);
  const [acceptingInviteId, setAcceptingInviteId] = useState<string | null>(null);
  const [cardGalleryIdx, setCardGalleryIdx] = useState<Record<string, number>>({});

  useEffect(() => {
    let mounted = true;
    loadSponsorshipConfig(db).then((loaded) => {
      if (mounted) setConfig(loaded);
    });
    return () => {
      mounted = false;
    };
  }, [db]);

  const loadMyBusinesses = async () => {
    try {
      const idToken = await auth.currentUser?.getIdToken();
      if (!idToken) {
        setMyBusinesses([]);
        setPendingInvites([]);
        return;
      }
      const resp = await fetch('/api/merchant/my-businesses', {
        headers: { Authorization: `Bearer ${idToken}` }
      });
      const out = await resp.json().catch(() => ({}));
      if (resp.ok && out?.success) {
        setMyBusinesses(Array.isArray(out.businesses) ? out.businesses : []);
        setPendingInvites(Array.isArray(out.pendingInvites) ? out.pendingInvites : []);
      }
    } catch {
      // Non-blocking: normal member view stays clean
    }
  };

  useEffect(() => {
    if (!userId) return;
    void loadMyBusinesses();
  }, [userId]);

  const handleAcceptInvite = async (invite: MerchantInviteDoc) => {
    if (acceptingInviteId) return;
    setAcceptingInviteId(invite.id);
    try {
      const idToken = await auth.currentUser?.getIdToken();
      if (!idToken) throw new Error('লগইন সেশন পাওয়া যায়নি।');
      const resp = await fetch(`/api/merchant/invites/${encodeURIComponent(invite.id)}/accept`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${idToken}`,
          'X-Requested-With': 'tut-merchant'
        }
      });
      const out = await resp.json().catch(() => ({}));
      if (!resp.ok || !out?.success) {
        throw new Error(out?.message || 'ইনভাইট গ্রহণ করা যায়নি।');
      }
      addToast?.('যুক্ত হয়েছে!', out.message || `${invite.businessName} এ স্টাফ হিসেবে যুক্ত হয়েছেন।`, 'success');
      await loadMyBusinesses();
    } catch (err: any) {
      addToast?.('ব্যর্থ', err?.message || 'ইনভাইট গ্রহণ করা যায়নি।', 'warning');
    } finally {
      setAcceptingInviteId(null);
    }
  };

  // Listen to only this member's claimed coupons
  useEffect(() => {
    if (!userId) return;
    const q = query(collection(db, 'sponsorship_coupons'), where('userId', '==', userId), limit(20));
    const unsub = onSnapshot(
      q,
      (snap) => {
        const list: SponsorCouponDoc[] = snap.docs.map((d) => {
          const data = d.data() as SponsorCouponDoc;
          return {
            ...data,
            id: d.id,
            status: computeCouponEffectiveStatus(data)
          };
        });
        list.sort((a, b) => String(b.claimedAt || '').localeCompare(String(a.claimedAt || '')));
        setMyCoupons(list);
      },
      (err) => {
        console.warn('Could not load member coupons:', err);
      }
    );
    return () => unsub();
  }, [db, userId]);

  const liveCampaigns = useMemo(() => {
    const legacyFakeIds = new Set(['sp-apex', 'sp-tusher', 'sp-bicon']);
    return campaigns
      .filter((c) => !legacyFakeIds.has(c.id) && isCampaignLiveNow(c))
      .sort((a, b) => {
        if (Boolean(b.isPinned) !== Boolean(a.isPinned)) return b.isPinned ? 1 : -1;
        return (b.priority || 0) - (a.priority || 0);
      });
  }, [campaigns]);

  const bannerCampaigns = useMemo(
    () => liveCampaigns.filter((c) => isBannerEligibleCampaign(c)),
    [liveCampaigns]
  );

  // Rotate hero banner calmly every 7s
  useEffect(() => {
    if (bannerCampaigns.length <= 1) {
      setHeroIdx(0);
      return;
    }
    const t = setInterval(() => {
      setHeroIdx((prev) => (prev + 1) % bannerCampaigns.length);
    }, 7000);
    return () => clearInterval(t);
  }, [bannerCampaigns.length]);

  // Honest daily impression recording: once per member per active campaign per Dhaka day
  useEffect(() => {
    if (!userId || liveCampaigns.length === 0) return;
    liveCampaigns.forEach((camp) => {
      void recordHonestDailyImpression({ db, campaign: camp, userId });
    });
  }, [db, userId, liveCampaigns]);

  const filteredCampaigns = useMemo(() => {
    if (selectedCategory === 'All') return liveCampaigns;
    return liveCampaigns.filter(
      (c) => normalizeSponsorCategory(c.category) === selectedCategory
    );
  }, [liveCampaigns, selectedCategory]);

  const claimedByCampaignId = useMemo(() => {
    const map = new Map<string, SponsorCouponDoc>();
    myCoupons.forEach((c) => map.set(c.campaignId, c));
    return map;
  }, [myCoupons]);

  const activeBanner = bannerCampaigns.length > 0 ? bannerCampaigns[heroIdx % bannerCampaigns.length] : null;
  const minPrice = useMemo(() => getMinimumLivePackagePrice(config), [config]);

  const handleCopyCode = (code: string) => {
    try {
      navigator.clipboard?.writeText(code);
      setCopiedCode(code);
      setTimeout(() => setCopiedCode(''), 1800);
      addToast?.(isBn ? 'কপি হয়েছে' : 'Copied', `${code}`, 'success');
    } catch {
      addToast?.('Coupon Code', code, 'info');
    }
  };

  const handleClaim = async (campaign: LiveSponsoredCampaign) => {
    if (claimingId) return;
    setClaimingId(campaign.id);
    try {
      const { coupon, alreadyClaimed } = await claimSponsorCoupon({
        db,
        campaign,
        userId,
        memberName,
        memberId
      });
      if (alreadyClaimed) {
        addToast?.(
          isBn ? 'আগেই নেওয়া হয়েছে' : 'Already Claimed',
          `${isBn ? 'আপনার কোড' : 'Your code'}: ${coupon.code}`,
          'info'
        );
      } else {
        addToast?.(
          isBn ? 'কুপন ক্লেইম সফল!' : 'Coupon Claimed!',
          `${isBn ? 'কোড' : 'Code'}: ${coupon.code}`,
          'success'
        );
      }
      setViewMode('coupons');
    } catch (err: any) {
      addToast?.(
        isBn ? 'ক্লেইম হয়নি' : 'Claim Failed',
        err?.message || (isBn ? 'আবার চেষ্টা করুন।' : 'Please try again.'),
        'warning'
      );
    } finally {
      setClaimingId(null);
    }
  };

  const handleOpenLink = (campaign: LiveSponsoredCampaign) => {
    const safeUrl = sanitizeExternalUrl(campaign.targetUrl);
    if (!safeUrl) return;
    void recordHonestCampaignClick(db, campaign);
    const a = document.createElement('a');
    a.href = safeUrl;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    a.click();
  };

  const activeCouponsCount = myCoupons.filter((c) => c.status === 'active').length;

  return (
    <div className="space-y-5 text-left pb-24">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={onBackDashboard}
            className="w-9 h-9 rounded-xl bg-slate-900 border border-white/10 flex items-center justify-center text-slate-300 hover:text-white cursor-pointer"
            aria-label="Back to Dashboard"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <div>
            <h2 className="text-lg font-black text-white tracking-tight flex items-center gap-2">
              <Tag className="w-4 h-4 text-amber-400" />
              <span>{isBn ? 'ডিলস ও অফার' : 'Deals & Offers'}</span>
            </h2>
            <p className="text-[11px] text-slate-400">
              {isBn
                ? 'অনুমোদিত স্পনসর অফার ও আপনার সংরক্ষিত কুপন'
                : 'Verified sponsored offers & your claimed coupons'}
            </p>
          </div>
        </div>

        {/* Deals / My Coupons toggle */}
        <div className="inline-flex rounded-xl bg-slate-950 border border-white/10 p-1">
          <button
            type="button"
            onClick={() => setViewMode('deals')}
            className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
              viewMode === 'deals'
                ? 'bg-amber-400 text-slate-950'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            {isBn ? 'অফারসমূহ' : 'Offers'}
          </button>
          <button
            type="button"
            onClick={() => setViewMode('coupons')}
            className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer flex items-center gap-1.5 ${
              viewMode === 'coupons'
                ? 'bg-amber-400 text-slate-950'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            <Ticket className="w-3.5 h-3.5" />
            <span>{isBn ? 'আমার কুপন' : 'My Coupons'}</span>
            {activeCouponsCount > 0 && (
              <span
                className={`px-1.5 py-0.5 rounded-full text-[10px] font-mono ${
                  viewMode === 'coupons'
                    ? 'bg-slate-950 text-amber-300'
                    : 'bg-amber-500/20 text-amber-300'
                }`}
              >
                {activeCouponsCount}
              </span>
            )}
          </button>
        </div>
      </div>

      {/* Pending Staff Invite Accept Banner (only shown when Firebase emailVerified === true matches) */}
      {pendingInvites.length > 0 && (
        <div className="space-y-2">
          {pendingInvites.map((inv) => (
            <div
              key={inv.id}
              className="rounded-2xl bg-emerald-500/12 border border-emerald-400/40 p-4 flex flex-wrap items-center justify-between gap-3"
            >
              <div className="flex items-start gap-3 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-emerald-500/20 border border-emerald-400/40 flex items-center justify-center text-emerald-300 shrink-0">
                  <UserPlus className="w-4.5 h-4.5" />
                </div>
                <div className="min-w-0">
                  <div className="text-xs font-black text-emerald-200">
                    স্টাফ ইনভাইট: {inv.businessName}
                  </div>
                  <div className="text-[11px] text-emerald-100/80">
                    আপনাকে কুপন স্ক্যান করার জন্য স্টাফ হিসেবে আমন্ত্রণ জানানো হয়েছে।
                  </div>
                </div>
              </div>
              <button
                type="button"
                disabled={acceptingInviteId === inv.id}
                onClick={() => void handleAcceptInvite(inv)}
                className="px-4 py-2 rounded-xl bg-emerald-400 hover:bg-emerald-300 text-slate-950 text-xs font-black cursor-pointer disabled:opacity-50 shrink-0"
              >
                {acceptingInviteId === inv.id ? 'যুক্ত হচ্ছে...' : 'গ্রহণ করুন'}
              </button>
            </div>
          ))}
        </div>
      )}

      {/* "আমার ব্যবসা" Card — STRICTLY hidden if logged-in UID has NO active merchantMembers record */}
      {myBusinesses.length > 0 && (() => {
        const activeBiz = myBusinesses[selectedBizIdx % myBusinesses.length] || myBusinesses[0];
        const isBizOwner = activeBiz.role === 'owner';
        const bizUrlBase = `/merchant/${encodeURIComponent(activeBiz.campaignToken)}?auth=firebase`;
        return (
          <section className="rounded-3xl bg-gradient-to-br from-[#132556] via-[#0C1736] to-[#081026] border border-amber-400/40 p-4 sm:p-5 space-y-3.5 shadow-xl">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-black text-amber-300">
                <Store className="w-4 h-4" />
                <span>আমার ব্যবসা</span>
                <span
                  className={`px-2 py-0.5 rounded-md text-[10px] font-black border ${
                    activeBiz.isExpired
                      ? 'bg-rose-500/15 text-rose-300 border-rose-500/35'
                      : activeBiz.status === 'live'
                      ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35'
                      : 'bg-amber-500/15 text-amber-300 border-amber-500/35'
                  }`}
                >
                  {activeBiz.isExpired ? 'মেয়াদ শেষ' : activeBiz.status === 'live' ? 'LIVE' : 'বিরতি'}
                </span>
              </div>

              {myBusinesses.length > 1 && (
                <select
                  value={selectedBizIdx % myBusinesses.length}
                  onChange={(e) => setSelectedBizIdx(Number(e.target.value))}
                  className="rounded-lg bg-slate-950/90 border border-amber-400/35 px-2.5 py-1 text-[11px] font-bold text-white"
                >
                  {myBusinesses.map((b, i) => (
                    <option key={b.campaignId} value={i}>
                      {b.businessName} ({b.role === 'owner' ? 'Owner' : 'Staff'})
                    </option>
                  ))}
                </select>
              )}
            </div>

            <div className="flex items-center justify-between gap-3 flex-wrap">
              <div className="flex items-center gap-3 min-w-0">
                {activeBiz.logoImage ? (
                  <img
                    src={activeBiz.logoImage}
                    alt={activeBiz.businessName}
                    className="w-12 h-12 rounded-xl object-cover aspect-square bg-slate-950 border border-white/15 shrink-0"
                  />
                ) : (
                  <div className="w-12 h-12 rounded-xl bg-amber-400/20 border border-amber-400/35 flex items-center justify-center text-lg font-black text-amber-300 shrink-0">
                    {activeBiz.businessName.charAt(0).toUpperCase()}
                  </div>
                )}
                <div className="min-w-0">
                  <div className="text-base font-black text-white truncate">
                    {activeBiz.businessName}
                  </div>
                  <div className="text-[11px] text-slate-300">
                    ভূমিকা: {isBizOwner ? 'মালিক (Owner)' : 'স্টাফ (Scan Only)'}
                    {activeBiz.endDate ? ` · মেয়াদ: ${activeBiz.endDate}` : ''}
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-2.5">
                {isBizOwner && (
                  <div className="rounded-xl bg-slate-950/70 border border-white/10 px-3 py-1.5 text-center">
                    <div className="text-[10px] text-slate-400">আজকের ক্লেইম</div>
                    <div className="text-base font-mono font-black text-amber-300">
                      {activeBiz.todayClaims ?? 0}
                    </div>
                  </div>
                )}
                <div className="rounded-xl bg-slate-950/70 border border-white/10 px-3 py-1.5 text-center">
                  <div className="text-[10px] text-slate-400">আজকের রিডিম</div>
                  <div className="text-base font-mono font-black text-emerald-300">
                    {activeBiz.todayRedeemed ?? 0}
                  </div>
                </div>
              </div>
            </div>

            {activeBiz.isExpired && isBizOwner && (
              <div className="rounded-xl bg-rose-500/12 border border-rose-500/35 px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs text-rose-200">
                <span className="inline-flex items-center gap-1.5 font-bold">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  ক্যাম্পেইনের মেয়াদ শেষ হয়েছে
                </span>
                <a
                  href={`/advertise?renew=${encodeURIComponent(activeBiz.campaignToken)}`}
                  className="px-3 py-1.5 rounded-lg bg-amber-400 hover:bg-amber-300 text-slate-950 text-[11px] font-black inline-flex items-center gap-1"
                >
                  <RefreshCw className="w-3 h-3" />
                  <span>এখনই নবায়ন করুন</span>
                </a>
              </div>
            )}

            <div className={`grid gap-2.5 ${isBizOwner ? 'grid-cols-2' : 'grid-cols-1'}`}>
              {isBizOwner && (
                <a
                  href={bizUrlBase}
                  className="py-2.5 px-3 rounded-xl bg-slate-950/80 hover:bg-slate-900 border border-amber-400/35 text-amber-300 text-xs font-black flex items-center justify-center gap-1.5"
                >
                  <BarChart3 className="w-4 h-4" />
                  <span>Merchant Dashboard</span>
                </a>
              )}
              <a
                href={`${bizUrlBase}&scan=1`}
                className="py-2.5 px-3 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs font-black flex items-center justify-center gap-1.5 shadow-lg shadow-amber-500/15"
              >
                <QrCode className="w-4 h-4" />
                <span>কুপন স্ক্যান করুন</span>
              </a>
            </div>
          </section>
        );
      })()}

      {viewMode === 'deals' ? (
        <>
          {/* One Rotating Sponsored Hero Banner */}
          {activeBanner && (() => {
            const heroCreatives = resolveCampaignCreatives(activeBanner);
            return (
            <div className="rounded-3xl bg-gradient-to-br from-[#12224E] via-[#0B1533] to-[#081026] border border-amber-500/35 overflow-hidden shadow-xl">
              {heroCreatives.bannerImage && (
                <div className="w-full aspect-[16/9] max-h-60 overflow-hidden bg-slate-950/60">
                  <img
                    src={heroCreatives.bannerImage}
                    alt={activeBanner.companyName}
                    className="w-full h-full object-cover"
                    style={{ objectPosition: focalPointToObjectPosition(heroCreatives.imageFocalPoints.banner) }}
                    referrerPolicy="no-referrer"
                  />
                </div>
              )}
              <div className="p-5 space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    {heroCreatives.logoImage ? (
                      <img
                        src={heroCreatives.logoImage}
                        alt={activeBanner.companyName}
                        className="w-11 h-11 rounded-xl object-cover aspect-square bg-slate-950 border border-white/10 shrink-0"
                        style={{ objectPosition: focalPointToObjectPosition(heroCreatives.imageFocalPoints.logo) }}
                        referrerPolicy="no-referrer"
                      />
                    ) : (
                      <div className="w-11 h-11 rounded-xl bg-amber-500/20 border border-amber-500/35 flex items-center justify-center font-black text-amber-300 shrink-0">
                        {activeBanner.companyName.charAt(0).toUpperCase()}
                      </div>
                    )}
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded bg-amber-500/20 border border-amber-500/40 text-amber-300">
                          Sponsored
                        </span>
                        <span className="text-[11px] font-bold text-slate-300 truncate">
                          {activeBanner.companyName}
                        </span>
                      </div>
                      <h3 className="text-base sm:text-lg font-black text-white mt-0.5 leading-snug">
                        {activeBanner.specialOffer || activeBanner.promotionText}
                      </h3>
                    </div>
                  </div>
                  {activeBanner.discountBadge && (
                    <span className="shrink-0 px-2.5 py-1 rounded-xl bg-amber-400 text-slate-950 text-xs font-black">
                      {activeBanner.discountBadge}
                    </span>
                  )}
                </div>

                {activeBanner.offerTerms && (
                  <p className="text-xs text-slate-300 line-clamp-2">{activeBanner.offerTerms}</p>
                )}

                <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                  <div className="text-[11px] font-mono text-slate-400 flex items-center gap-1.5">
                    <Calendar className="w-3.5 h-3.5 text-amber-400" />
                    <span>
                      {isBn ? 'মেয়াদ' : 'Valid till'}: {String(activeBanner.endDate || '').slice(0, 10)}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    {bannerCampaigns.length > 1 && (
                      <div className="flex gap-1 mr-1">
                        {bannerCampaigns.map((b, idx) => (
                          <button
                            key={b.id}
                            type="button"
                            onClick={() => setHeroIdx(idx)}
                            className={`h-1.5 rounded-full transition-all cursor-pointer ${
                              idx === heroIdx % bannerCampaigns.length
                                ? 'w-5 bg-amber-400'
                                : 'w-1.5 bg-white/25'
                            }`}
                            aria-label={`Banner ${idx + 1}`}
                          />
                        ))}
                      </div>
                    )}
                    {claimedByCampaignId.has(activeBanner.id) ? (
                      <button
                        type="button"
                        onClick={() => setViewMode('coupons')}
                        className="px-4 py-2 rounded-xl bg-emerald-500/20 border border-emerald-500/40 text-emerald-300 text-xs font-black cursor-pointer"
                      >
                        {isBn ? 'ক্লেইম হয়েছে' : 'Claimed'}
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={claimingId === activeBanner.id}
                        onClick={() => handleClaim(activeBanner)}
                        className="px-4 py-2 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs font-black cursor-pointer flex items-center gap-1.5 disabled:opacity-60"
                      >
                        {claimingId === activeBanner.id && (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        )}
                        <span>{isBn ? 'কুপন ক্লেইম' : 'Claim'}</span>
                      </button>
                    )}
                  </div>
                </div>
              </div>
            </div>
            );
          })()}

          {/* Category Filter Chips */}
          {liveCampaigns.length > 0 && (
            <div className="flex gap-2 overflow-x-auto hide-scrollbar pb-1">
              {(['All', ...SPONSOR_CATEGORIES] as const).map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setSelectedCategory(cat)}
                  className={`shrink-0 px-3.5 py-1.5 rounded-xl text-xs font-bold border transition-colors cursor-pointer ${
                    selectedCategory === cat
                      ? 'bg-amber-500/20 border-amber-400/60 text-amber-300'
                      : 'bg-slate-900/80 border-white/10 text-slate-400 hover:text-white'
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>
          )}

          {/* Real Active Sponsor Deals Grid OR Real T.U.T. Offer Fallback */}
          {filteredCampaigns.length > 0 ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
              {filteredCampaigns.map((camp) => {
                const claimed = claimedByCampaignId.get(camp.id);
                const safeUrl = sanitizeExternalUrl(camp.targetUrl);
                const creatives = resolveCampaignCreatives(camp);
                const slides = [
                  ...(creatives.bannerImage ? [creatives.bannerImage] : []),
                  ...creatives.galleryImages
                ];
                const curSlideIdx = (cardGalleryIdx[camp.id] || 0) % Math.max(1, slides.length);
                return (
                  <article
                    key={camp.id}
                    className="rounded-2xl bg-[#0B1430] border border-white/10 overflow-hidden flex flex-col justify-between hover:border-amber-500/35 transition-colors"
                  >
                    {slides.length > 0 && (
                      <div className="relative aspect-[16/9] w-full bg-slate-950 overflow-hidden border-b border-white/10">
                        <img
                          src={slides[curSlideIdx]}
                          alt={camp.companyName}
                          className="w-full h-full object-cover"
                          style={{ objectPosition: focalPointToObjectPosition(creatives.imageFocalPoints.banner) }}
                          referrerPolicy="no-referrer"
                        />
                        {slides.length > 1 && (
                          <div className="absolute bottom-2 inset-x-0 flex justify-center gap-1.5">
                            {slides.map((_, sIdx) => (
                              <button
                                key={sIdx}
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setCardGalleryIdx((prev) => ({ ...prev, [camp.id]: sIdx }));
                                }}
                                aria-label={`Slide ${sIdx + 1}`}
                                className={`h-1.5 rounded-full cursor-pointer transition-all ${
                                  sIdx === curSlideIdx ? 'w-4 bg-amber-400' : 'w-1.5 bg-white/55'
                                }`}
                              />
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                    <div className="p-4 flex flex-col justify-between flex-1 gap-3.5">
                    <div className="space-y-3">
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-2.5 min-w-0">
                          {creatives.logoImage ? (
                            <img
                              src={creatives.logoImage}
                              alt={camp.companyName}
                              className="w-10 h-10 rounded-xl object-cover aspect-square bg-slate-950 border border-white/10 shrink-0"
                              style={{ objectPosition: focalPointToObjectPosition(creatives.imageFocalPoints.logo) }}
                              referrerPolicy="no-referrer"
                            />
                          ) : (
                            <div className="w-10 h-10 rounded-xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center font-black text-amber-300 shrink-0">
                              {camp.companyName.charAt(0).toUpperCase()}
                            </div>
                          )}
                          <div className="min-w-0">
                            <div className="text-sm font-black text-white truncate">
                              {camp.companyName}
                            </div>
                            <div className="flex items-center gap-1.5 mt-0.5">
                              <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-300 border border-amber-500/30">
                                Sponsored
                              </span>
                              <span className="text-[10px] text-slate-400">
                                {normalizeSponsorCategory(camp.category)}
                              </span>
                            </div>
                          </div>
                        </div>

                        {camp.discountBadge && (
                          <span className="shrink-0 px-2 py-0.5 rounded-lg bg-amber-400 text-slate-950 text-[11px] font-black">
                            {camp.discountBadge}
                          </span>
                        )}
                      </div>

                      <div>
                        <h4 className="text-sm font-bold text-slate-100 leading-snug">
                          {camp.specialOffer || camp.promotionText}
                        </h4>
                        <p className="text-xs text-slate-400 mt-1 line-clamp-1">
                          {camp.offerTerms || camp.promotionText}
                        </p>
                      </div>
                    </div>

                    <div className="space-y-2.5 pt-2 border-t border-white/10">
                      <div className="flex items-center justify-between text-[11px] font-mono text-slate-400">
                        <span>
                          {isBn ? 'মেয়াদ' : 'Expires'}: {String(camp.endDate || '').slice(0, 10)}
                        </span>
                        {safeUrl && (
                          <button
                            type="button"
                            onClick={() => handleOpenLink(camp)}
                            className="text-amber-300 hover:text-amber-200 inline-flex items-center gap-1 font-sans font-bold cursor-pointer"
                          >
                            <span>{isBn ? 'ভিজিট' : 'Visit'}</span>
                            <ExternalLink className="w-3 h-3" />
                          </button>
                        )}
                      </div>

                      {claimed ? (
                        <div className="flex items-center justify-between gap-2 rounded-xl bg-emerald-500/10 border border-emerald-500/30 px-3 py-2">
                          <span className="text-xs font-mono font-bold text-emerald-300 truncate">
                            {claimed.code}
                          </span>
                          <button
                            type="button"
                            onClick={() => handleCopyCode(claimed.code)}
                            className="text-emerald-200 hover:text-white cursor-pointer shrink-0"
                            title="Copy Code"
                          >
                            {copiedCode === claimed.code ? (
                              <Check className="w-4 h-4" />
                            ) : (
                              <Copy className="w-4 h-4" />
                            )}
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          disabled={claimingId === camp.id}
                          onClick={() => handleClaim(camp)}
                          className="w-full py-2.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-black text-xs transition-colors cursor-pointer disabled:opacity-60 flex items-center justify-center gap-1.5"
                        >
                          {claimingId === camp.id ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Ticket className="w-3.5 h-3.5" />
                          )}
                          <span>{isBn ? 'কুপন ক্লেইম করুন' : 'Claim Coupon'}</span>
                        </button>
                      )}
                    </div>
                    </div>
                  </article>
                );
              })}
            </div>
          ) : (
            <div className="space-y-4">
              {liveCampaigns.length > 0 && selectedCategory !== 'All' ? (
                <div className="rounded-2xl bg-[#0B1430] border border-white/10 p-6 text-center space-y-2">
                  <p className="text-sm font-bold text-slate-200">
                    {isBn
                      ? 'এই ক্যাটাগরিতে বর্তমানে কোনো সক্রিয় অফার নেই।'
                      : 'No active sponsor offers in this category right now.'}
                  </p>
                  <button
                    type="button"
                    onClick={() => setSelectedCategory('All')}
                    className="px-4 py-1.5 rounded-xl bg-slate-800 text-xs font-bold text-amber-300 cursor-pointer"
                  >
                    {isBn ? 'সব অফার দেখুন' : 'Show All Offers'}
                  </button>
                </div>
              ) : (
                /* Zero active sponsor campaigns -> ONLY real T.U.T. own offer */
                <div className="rounded-3xl bg-[#0B1430] border border-amber-500/30 p-5 sm:p-6 space-y-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <div className="w-11 h-11 rounded-2xl bg-amber-500/15 border border-amber-500/35 flex items-center justify-center text-amber-400 shrink-0">
                        <Crown className="w-5 h-5" />
                      </div>
                      <div>
                        <span className="inline-block text-[10px] font-black px-2 py-0.5 rounded bg-amber-500/20 text-amber-300 border border-amber-500/35 mb-1">
                          T.U.T. অফার
                        </span>
                        <h3 className="text-base font-black text-white">
                          {isBn ? 'মেম্বারশিপ ও লোন লিমিট আপগ্রেড' : 'Membership & Limit Upgrade'}
                        </h3>
                      </div>
                    </div>
                  </div>

                  <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
                    {isBn
                      ? 'Bronze ফ্রি (লিমিট ৳500)। Silver ৳50/মাস (লিমিট ৳1,500) এবং Gold ৳100/মাস (লিমিট ৳2,500)। সম্পূর্ণ সুদমুক্ত ও শরীয়াহসম্মত।'
                      : 'Bronze is free (৳500 limit). Silver is ৳50/month (৳1,500 limit) and Gold is ৳100/month (৳2,500 limit). 100% interest-free & Shariah compliant.'}
                  </p>

                  <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                    <span className="text-xs text-slate-400">
                      {isBn ? 'বর্তমান প্ল্যান:' : 'Current tier:'}{' '}
                      <strong className="text-amber-300 uppercase">
                        {subscriptionTier || 'bronze'}
                      </strong>
                    </span>
                    <button
                      type="button"
                      onClick={onOpenSubscription}
                      className="px-4 py-2 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-black text-xs inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Sparkles className="w-3.5 h-3.5" />
                      <span>{isBn ? 'প্ল্যান ও অফার দেখুন' : 'View Plans & Offers'}</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </>
      ) : (
        /* MY COUPONS SECTION */
        <section className="space-y-3">
          {myCoupons.length === 0 ? (
            <div className="rounded-3xl bg-[#0B1430] border border-white/10 p-8 text-center space-y-3">
              <Ticket className="w-10 h-10 text-slate-500 mx-auto" />
              <div className="text-sm font-bold text-white">
                {isBn ? 'এখনো কোনো কুপন ক্লেইম করেননি' : 'No coupons claimed yet'}
              </div>
              <p className="text-xs text-slate-400">
                {isBn
                  ? 'সক্রিয় স্পনসর অফার থেকে কুপন ক্লেইম করলে আপনার ব্যক্তিগত কোড এখানে থাকবে।'
                  : 'Claim an active sponsor offer to receive your personal coupon code here.'}
              </p>
              <button
                type="button"
                onClick={() => setViewMode('deals')}
                className="px-4 py-2 rounded-xl bg-amber-400 text-slate-950 text-xs font-black cursor-pointer"
              >
                {isBn ? 'অফার দেখুন' : 'Browse Offers'}
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              {myCoupons.map((coupon) => {
                const badgeStyle =
                  coupon.status === 'active'
                    ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35'
                    : coupon.status === 'used'
                    ? 'bg-blue-500/15 text-blue-300 border-blue-500/35'
                    : 'bg-slate-700/40 text-slate-400 border-white/10';
                const badgeText =
                  coupon.status === 'active' ? 'Active' : coupon.status === 'used' ? 'Used' : 'Expired';

                return (
                  <div
                    key={coupon.id}
                    className="rounded-2xl bg-[#0B1430] border border-white/10 p-4 space-y-3"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-sm font-black text-white truncate">
                          {coupon.businessName}
                        </div>
                        <div className="text-xs text-slate-300 mt-0.5 line-clamp-1">
                          {coupon.offerHeadline}
                        </div>
                      </div>
                      <span
                        className={`shrink-0 px-2 py-0.5 rounded-lg text-[10px] font-black border ${badgeStyle}`}
                      >
                        {badgeText}
                      </span>
                    </div>

                    <div className="rounded-xl bg-slate-950/80 border border-white/10 px-3 py-2.5 flex items-center justify-between gap-2">
                      <div>
                        <div className="text-[10px] uppercase tracking-wider text-slate-500">
                          {isBn ? 'কুপন কোড' : 'Coupon Code'}
                        </div>
                        <div className="text-sm font-mono font-black tracking-wider text-amber-300">
                          {coupon.code}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleCopyCode(coupon.code)}
                        className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-bold text-white inline-flex items-center gap-1 cursor-pointer"
                      >
                        {copiedCode === coupon.code ? (
                          <Check className="w-3.5 h-3.5 text-emerald-400" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                        <span>{isBn ? 'কপি' : 'Copy'}</span>
                      </button>
                    </div>

                    {coupon.status === 'active' && (
                      <button
                        type="button"
                        onClick={() => setQrCoupon(coupon)}
                        className="w-full py-2.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-black text-xs inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                      >
                        <QrCode className="w-4 h-4" />
                        <span>{isBn ? 'লাইভ QR দেখান (স্ক্যানের জন্য)' : 'Show Live QR'}</span>
                      </button>
                    )}

                    <div className="flex items-center justify-between text-[11px] font-mono text-slate-400">
                      <span>{coupon.discountBadge}</span>
                      <span>
                        {isBn ? 'মেয়াদ' : 'Exp'}: {String(coupon.expiryDate || '').slice(0, 10)}
                      </span>
                    </div>
                    {coupon.status === 'used' && coupon.redeemedAt && (
                      <div className="text-[10px] font-mono text-blue-300">
                        Redeemed: {new Date(coupon.redeemedAt).toLocaleString('en-GB')}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* Bottom Advertise CTA Banner */}
      <a
        href="/advertise"
        className="block rounded-2xl bg-gradient-to-r from-[#132556] via-[#0F1E46] to-[#1A2952] border border-amber-500/35 hover:border-amber-400 p-4 sm:p-5 transition-colors shadow-lg"
      >
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-amber-400/15 border border-amber-400/40 flex items-center justify-center text-amber-300 shrink-0">
              <Megaphone className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="text-sm font-black text-white">
                আপনার ব্যবসার বিজ্ঞাপন দিন, মাত্র ৳{minPrice} থেকে
              </div>
              <div className="text-[11px] text-amber-200/80">
                T.U.T. শিক্ষার্থী সদস্যদের কাছে সরাসরি আপনার হালাল অফার পৌঁছান
              </div>
            </div>
          </div>
          <ChevronRight className="w-5 h-5 text-amber-300 shrink-0" />
        </div>
      </a>
      {qrCoupon && (
        <CouponQrModal
          coupon={qrCoupon}
          onClose={() => setQrCoupon(null)}
        />
      )}
    </div>
  );
};
