import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  Cell
} from 'recharts';
import {
  AlertTriangle,
  ArrowUpRight,
  BarChart3,
  CheckCircle2,
  Clock,
  Eye,
  ExternalLink,
  Image as ImageIcon,
  Laptop,
  Link2,
  Loader2,
  Mail,
  Plus,
  RefreshCw,
  ShieldAlert,
  Ticket,
  Trash2,
  UserPlus,
  Users
} from 'lucide-react';
import type {
  CampaignCreativesBundle,
  CreativeChangeRequestDoc,
  MerchantDashboardData,
  MerchantInviteDoc,
  MerchantMemberDoc
} from '../../types/sponsorship';
import { formatBanglaTimeAgo } from '../../utils/merchantAnalytics';
import { formatReadableDateTime } from '../../utils/sponsorshipEngine';
import {
  buildCampaignVerifyUrl,
  buildMerchantUrl,
  buildSponsorOwnerShareMessage,
  buildSponsorRecordUrl
} from '../../utils/sponsorshipShare';
import { ShareActionsBar } from './ShareActionsBar';
import { CreativeManager } from './CreativeManager';

interface DeltaPillProps {
  delta: number | null;
  label?: string;
}

const DeltaPill: React.FC<DeltaPillProps> = ({ delta, label }) => {
  if (delta === null) {
    return <span className="text-[10px] text-slate-500">{label || 'পূর্বের তথ্য নেই'}</span>;
  }
  const positive = delta >= 0;
  return (
    <span
      className={`text-[10px] font-mono font-bold ${
        positive ? 'text-emerald-400' : 'text-rose-400'
      }`}
    >
      {positive ? `+${delta}%` : `${delta}%`} {label || 'আগের ৭ দিনের তুলনায়'}
    </span>
  );
};

interface OwnerDashboardProps {
  data: MerchantDashboardData;
  section: 'coupons' | 'report' | 'history' | 'creatives' | 'profile';
  onRefresh: (dateFrom?: string, dateTo?: string) => Promise<void>;
  onOpenScan: () => void;
  onLock: () => Promise<void>;
  notify: (msg: string) => void;
  getAuthHeaders?: () => Promise<Record<string, string>>;
}

export const MerchantOwnerSections: React.FC<OwnerDashboardProps> = ({
  data,
  section,
  onRefresh,
  notify,
  getAuthHeaders
}) => {
  const [couponFilter, setCouponFilter] = useState<'all' | 'active' | 'used' | 'expired'>('all');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [filteringRange, setFilteringRange] = useState(false);

  // Staff management state
  const [staffName, setStaffName] = useState('');
  const [staffPin, setStaffPin] = useState('');
  const [staffBusy, setStaffBusy] = useState(false);
  const [staffMsg, setStaffMsg] = useState('');
  const [revoking, setRevoking] = useState(false);

  // Email staff invites & linked Firebase accounts state
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteBusy, setInviteBusy] = useState(false);
  const [inviteMsg, setInviteMsg] = useState('');
  const [invites, setInvites] = useState<MerchantInviteDoc[]>([]);
  const [linkedMembers, setLinkedMembers] = useState<MerchantMemberDoc[]>([]);
  const [revokingMemberId, setRevokingMemberId] = useState('');

  // Creatives Manager state
  const [creativesLoading, setCreativesLoading] = useState(false);
  const [creativesSaving, setCreativesSaving] = useState(false);
  const [creativesIsLive, setCreativesIsLive] = useState(false);
  const [creativesBundle, setCreativesBundle] = useState<CampaignCreativesBundle>({
    bannerImage: '',
    popupImage: '',
    logoImage: '',
    galleryImages: [],
    videoUrl: '',
    imageFocalPoints: { banner: { x: 50, y: 50 }, popup: { x: 50, y: 50 }, logo: { x: 50, y: 50 } }
  });
  const [pendingCreativeReq, setPendingCreativeReq] = useState<CreativeChangeRequestDoc | null>(null);
  const [lastReviewedCreativeReq, setLastReviewedCreativeReq] = useState<CreativeChangeRequestDoc | null>(null);
  const [creativeMeta, setCreativeMeta] = useState({
    businessName: data.campaign.businessName,
    category: 'Others',
    offerHeadline: '',
    offerTerms: '',
    discountBadge: 'OFFER',
    endDate: data.campaign.endDate
  });
  const [creativeFeedback, setCreativeFeedback] = useState('');

  const buildHeaders = useCallback(
    async (withJson = false): Promise<Record<string, string>> => {
      const extra = getAuthHeaders ? await getAuthHeaders() : {};
      return {
        ...(withJson ? { 'Content-Type': 'application/json' } : {}),
        'X-Requested-With': 'tut-merchant',
        ...extra
      };
    },
    [getAuthHeaders]
  );

  const loadInvitesAndMembers = useCallback(async () => {
    try {
      const headers = await buildHeaders(false);
      const resp = await fetch('/api/merchant/invites', { credentials: 'include', headers });
      const out = await resp.json().catch(() => ({}));
      if (resp.ok && out?.success) {
        setInvites(Array.isArray(out.invites) ? out.invites : []);
        setLinkedMembers(Array.isArray(out.members) ? out.members : []);
      }
    } catch {
      // Non-blocking
    }
  }, [buildHeaders]);

  const loadCreatives = useCallback(async () => {
    setCreativesLoading(true);
    setCreativeFeedback('');
    try {
      const headers = await buildHeaders(false);
      const resp = await fetch('/api/merchant/creatives', { credentials: 'include', headers });
      const out = await resp.json().catch(() => ({}));
      if (resp.ok && out?.success) {
        setCreativesIsLive(Boolean(out.isLive));
        if (out.creatives) setCreativesBundle(out.creatives as CampaignCreativesBundle);
        setPendingCreativeReq(out.pendingRequest || null);
        setLastReviewedCreativeReq(out.lastReviewedRequest || null);
        if (out.campaignMeta) setCreativeMeta(out.campaignMeta);
      }
    } catch {
      setCreativeFeedback('ক্রিয়েটিভ লোড করা যায়নি।');
    } finally {
      setCreativesLoading(false);
    }
  }, [buildHeaders]);

  useEffect(() => {
    if (section === 'profile') void loadInvitesAndMembers();
    if (section === 'creatives') void loadCreatives();
  }, [section, loadInvitesAndMembers, loadCreatives]);

  const filteredCoupons = useMemo(() => {
    if (couponFilter === 'all') return data.coupons;
    return data.coupons.filter((c) => c.status === couponFilter);
  }, [data.coupons, couponFilter]);

  const renewUrl = `/advertise?renew=${encodeURIComponent(data.campaign.campaignToken)}`;
  const recordUrl = data.campaign.recordToken
    ? buildSponsorRecordUrl(data.campaign.recordToken)
    : '';
  const verifyUrl = buildCampaignVerifyUrl(data.campaign.campaignId);
  const merchantUrl = buildMerchantUrl(data.campaign.campaignToken);

  const handleApplyDateRange = async () => {
    setFilteringRange(true);
    try {
      await onRefresh(dateFrom, dateTo);
    } finally {
      setFilteringRange(false);
    }
  };

  const handleAddStaff = async (e: React.FormEvent) => {
    e.preventDefault();
    setStaffMsg('');
    setStaffBusy(true);
    try {
      const headers = await buildHeaders(true);
      const resp = await fetch('/api/merchant/staff', {
        method: 'POST',
        credentials: 'include',
        headers,
        body: JSON.stringify({ name: staffName.trim(), pin: staffPin.trim() })
      });
      const out = await resp.json().catch(() => ({}));
      if (resp.ok && out?.success) {
        setStaffName('');
        setStaffPin('');
        setStaffMsg(out.message || 'স্টাফ যোগ হয়েছে।');
        notify(out.message || 'স্টাফ যোগ হয়েছে।');
        await onRefresh(dateFrom, dateTo);
      } else {
        setStaffMsg(out?.message || 'স্টাফ যোগ করা যায়নি।');
      }
    } catch {
      setStaffMsg('নেটওয়ার্ক সমস্যা। আবার চেষ্টা করুন।');
    } finally {
      setStaffBusy(false);
    }
  };

  const handleRemoveStaff = async (staffId: string) => {
    setStaffBusy(true);
    try {
      const headers = await buildHeaders(false);
      const resp = await fetch(`/api/merchant/staff/${encodeURIComponent(staffId)}`, {
        method: 'DELETE',
        credentials: 'include',
        headers
      });
      const out = await resp.json().catch(() => ({}));
      if (resp.ok && out?.success) {
        notify(out.message || 'স্টাফ সরানো হয়েছে।');
        await onRefresh(dateFrom, dateTo);
      } else {
        notify(out?.message || 'সরানো যায়নি।');
      }
    } finally {
      setStaffBusy(false);
    }
  };

  const handleRevokeAll = async (keepCurrent: boolean) => {
    setRevoking(true);
    try {
      const headers = await buildHeaders(true);
      const resp = await fetch('/api/merchant/revoke-sessions', {
        method: 'POST',
        credentials: 'include',
        headers,
        body: JSON.stringify({ keepCurrent })
      });
      const out = await resp.json().catch(() => ({}));
      if (resp.ok && out?.success) {
        notify(out.message || 'সেশন বাতিল হয়েছে।');
        if (!keepCurrent) {
          window.location.reload();
          return;
        }
        await onRefresh(dateFrom, dateTo);
      } else {
        notify(out?.message || 'বাতিল করা যায়নি।');
      }
    } finally {
      setRevoking(false);
    }
  };

  const handleSendEmailInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inviteEmail.trim() || inviteBusy) return;
    setInviteBusy(true);
    setInviteMsg('');
    try {
      const headers = await buildHeaders(true);
      const resp = await fetch('/api/merchant/invites', {
        method: 'POST',
        credentials: 'include',
        headers,
        body: JSON.stringify({ email: inviteEmail.trim() })
      });
      const out = await resp.json().catch(() => ({}));
      if (resp.ok && out?.success) {
        setInviteEmail('');
        setInviteMsg(out.message || 'ইনভাইট পাঠানো হয়েছে।');
        notify(out.message || 'ইনভাইট পাঠানো হয়েছে।');
        await loadInvitesAndMembers();
      } else {
        setInviteMsg(out?.message || 'ইনভাইট পাঠানো যায়নি।');
      }
    } catch {
      setInviteMsg('নেটওয়ার্ক সমস্যা। আবার চেষ্টা করুন।');
    } finally {
      setInviteBusy(false);
    }
  };

  const handleRevokeLinkedMember = async (memberId: string) => {
    setRevokingMemberId(memberId);
    try {
      const headers = await buildHeaders(true);
      const resp = await fetch(`/api/merchant/members/${encodeURIComponent(memberId)}/revoke`, {
        method: 'POST',
        credentials: 'include',
        headers
      });
      const out = await resp.json().catch(() => ({}));
      if (resp.ok && out?.success) {
        notify(out.message || 'অ্যাক্সেস সাথে সাথে বাতিল হয়েছে।');
        await loadInvitesAndMembers();
      } else {
        notify(out?.message || 'বাতিল করা যায়নি।');
      }
    } finally {
      setRevokingMemberId('');
    }
  };

  const handleSaveCreatives = async () => {
    if (creativesSaving) return;
    setCreativesSaving(true);
    setCreativeFeedback('');
    try {
      const headers = await buildHeaders(true);
      const resp = await fetch('/api/merchant/creatives', {
        method: 'POST',
        credentials: 'include',
        headers,
        body: JSON.stringify({ creatives: creativesBundle })
      });
      const out = await resp.json().catch(() => ({}));
      if (resp.ok && out?.success) {
        setCreativeFeedback(out.message || 'সংরক্ষণ হয়েছে।');
        notify(out.message || 'সংরক্ষণ হয়েছে।');
        await loadCreatives();
      } else {
        setCreativeFeedback(out?.message || 'সংরক্ষণ করা যায়নি।');
      }
    } catch {
      setCreativeFeedback('নেটওয়ার্ক সমস্যা। আবার চেষ্টা করুন।');
    } finally {
      setCreativesSaving(false);
    }
  };

  // Expiry archive banner (reusable)
  const expiryBanner = data.daysProgress.isExpired && (
    <div className="rounded-2xl bg-amber-500/15 border border-amber-400/45 p-4 flex flex-wrap items-center justify-between gap-3">
      <div className="flex items-start gap-2.5">
        <AlertTriangle className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
        <div>
          <div className="text-sm font-black text-amber-200">আর্কাইভ মোড — ক্যাম্পেইনের মেয়াদ শেষ</div>
          <div className="text-xs text-amber-100/80">
            নতুন কুপন স্ক্যানিং বন্ধ আছে। আপনার সব রিপোর্ট ও রেকর্ড স্থায়ীভাবে সংরক্ষিত আছে।
          </div>
        </div>
      </div>
      <a
        href={renewUrl}
        className="px-4 py-2 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs font-black inline-flex items-center gap-1.5"
      >
        <span>ক্যাম্পেইন নবায়ন করুন</span>
        <ArrowUpRight className="w-3.5 h-3.5" />
      </a>
    </div>
  );

  // COUPONS TAB (Owner sees full coupon list with status filters)
  if (section === 'coupons') {
    return (
      <div className="space-y-4">
        {expiryBanner}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-black text-white flex items-center gap-2">
            <Ticket className="w-4 h-4 text-amber-400" />
            <span>সব কুপন ({data.coupons.length})</span>
          </h2>
          <div className="flex flex-wrap gap-1.5">
            {(
              [
                { id: 'all', label: 'সব' },
                { id: 'active', label: 'সক্রিয়' },
                { id: 'used', label: 'ব্যবহৃত' },
                { id: 'expired', label: 'মেয়াদোত্তীর্ণ' }
              ] as const
            ).map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setCouponFilter(f.id)}
                className={`px-3 py-1 rounded-lg text-[11px] font-bold border cursor-pointer ${
                  couponFilter === f.id
                    ? 'bg-amber-400 text-slate-950 border-amber-400'
                    : 'bg-[#0B1430] text-slate-300 border-white/10'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>

        {filteredCoupons.length === 0 ? (
          <div className="rounded-2xl bg-[#0B1430] border border-white/10 p-8 text-center text-xs text-slate-400">
            এই ফিল্টারে কোনো কুপন নেই।
          </div>
        ) : (
          <div className="space-y-2">
            {filteredCoupons.map((c) => (
              <div
                key={c.id}
                className="rounded-2xl bg-[#0B1430] border border-white/10 px-4 py-3 flex items-center justify-between gap-3"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="font-mono font-black text-sm text-amber-300">{c.code}</span>
                    <span className="text-[11px] text-slate-400 font-mono">({c.fallbackCode})</span>
                  </div>
                  <div className="text-xs text-slate-300 mt-0.5">
                    {c.memberFirstName} · ক্লেইম: {formatBanglaTimeAgo(c.claimedAt)}
                    {c.verifiedByName ? ` · যাচাই: ${c.verifiedByName}` : ''}
                  </div>
                </div>
                <span
                  className={`shrink-0 px-2.5 py-1 rounded-lg text-[10px] font-black uppercase border ${
                    c.status === 'used'
                      ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35'
                      : c.status === 'expired'
                      ? 'bg-rose-500/15 text-rose-300 border-rose-500/35'
                      : 'bg-sky-500/15 text-sky-300 border-sky-500/35'
                  }`}
                >
                  {c.status === 'used' ? 'ব্যবহৃত' : c.status === 'expired' ? 'মেয়াদ শেষ' : 'সক্রিয়'}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    );
  }

  // HISTORY TAB (Owner full redemption audit list with who redeemed + device + time ago)
  if (section === 'history') {
    return (
      <div className="space-y-4">
        <h2 className="text-base font-black text-white flex items-center gap-2">
          <Clock className="w-4 h-4 text-amber-400" />
          <span>রিডিম হিস্ট্রি ({data.recentRedemptions.length})</span>
        </h2>

        {data.recentRedemptions.length === 0 ? (
          <div className="rounded-2xl bg-[#0B1430] border border-white/10 p-8 text-center text-xs text-slate-400">
            এখনো কোনো কুপন রিডিম হয়নি।
          </div>
        ) : (
          <div className="space-y-2.5">
            {data.recentRedemptions.map((r) => (
              <div
                key={r.id}
                className="rounded-2xl bg-[#0B1430] border border-white/10 p-3.5 flex items-start justify-between gap-3"
              >
                <div className="min-w-0 space-y-0.5">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-sm font-black text-white">{r.memberFirstName}</span>
                    <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-amber-400/15 text-amber-300">
                      {r.discountBadge}
                    </span>
                  </div>
                  <div className="text-xs text-slate-300 font-mono">{r.couponCode}</div>
                  <div className="text-[11px] text-slate-400">
                    যাচাইকারী: <strong className="text-emerald-300">{r.verifiedByName}</strong>
                    {r.deviceInfo ? ` · ${r.deviceInfo}` : ''}
                  </div>
                </div>
                <div className="text-right shrink-0">
                  <div className="text-[11px] font-bold text-amber-300">
                    {formatBanglaTimeAgo(r.redeemedAt)}
                  </div>
                  <div className="text-[10px] font-mono text-slate-500">
                    {formatReadableDateTime(r.redeemedAt)}
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    );
  }

  // CREATIVES TAB (Owner only — live edits go to admin approval queue!)
  if (section === 'creatives') {
    return (
      <div className="space-y-4">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-base font-black text-white flex items-center gap-2">
            <ImageIcon className="w-4 h-4 text-amber-400" />
            <span>ক্রিয়েটিভ ম্যানেজার</span>
          </h2>
          {creativesIsLive ? (
            <span className="px-2.5 py-1 rounded-lg bg-amber-500/15 border border-amber-400/35 text-[10.5px] font-bold text-amber-300">
              লাইভ ক্যাম্পেইন — অনুমোদন সাপেক্ষে আপডেট
            </span>
          ) : (
            <span className="px-2.5 py-1 rounded-lg bg-emerald-500/15 border border-emerald-400/35 text-[10.5px] font-bold text-emerald-300">
              সরাসরি সংরক্ষণ হবে
            </span>
          )}
        </div>

        {pendingCreativeReq && (
          <div className="rounded-2xl bg-amber-500/15 border border-amber-400/40 p-3.5 text-xs text-amber-100 flex items-start gap-2.5">
            <Clock className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
            <div>
              <div className="font-black text-amber-300">আপনার নতুন ছবির পরিবর্তন অ্যাডমিন অনুমোদনের অপেক্ষায় আছে</div>
              <p className="text-[11px] text-amber-100/80 mt-0.5">
                অনুমোদন না হওয়া পর্যন্ত পুরনো ছবিই সদস্যদের কাছে লাইভ দেখানো হচ্ছে।
              </p>
            </div>
          </div>
        )}

        {!pendingCreativeReq && lastReviewedCreativeReq?.status === 'rejected' && (
          <div className="rounded-2xl bg-rose-500/15 border border-rose-500/40 p-3.5 text-xs text-rose-100 flex items-start gap-2.5">
            <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
            <div>
              <div className="font-black text-rose-300">আগের ছবির পরিবর্তনটি অনুমোদিত হয়নি</div>
              <p className="text-[11px] text-rose-100/85 mt-0.5">
                কারণ: {lastReviewedCreativeReq.rejectionReason || 'উল্লেখ করা হয়নি'}। পুরনো ছবি চালু আছে।
              </p>
            </div>
          </div>
        )}

        {creativesLoading ? (
          <div className="rounded-2xl bg-[#0B1430] border border-white/10 p-10 text-center space-y-2">
            <Loader2 className="w-6 h-6 animate-spin text-amber-400 mx-auto" />
            <div className="text-xs text-slate-400">ক্রিয়েটিভ লোড হচ্ছে...</div>
          </div>
        ) : (
          <div className="rounded-3xl bg-[#0B1430] border border-white/10 p-4 space-y-4">
            <CreativeManager
              value={creativesBundle}
              onChange={setCreativesBundle}
              previewMeta={creativeMeta}
              compact
            />

            {creativeFeedback && (
              <div className="rounded-xl bg-amber-500/10 border border-amber-400/35 px-3.5 py-2.5 text-xs text-amber-200">
                {creativeFeedback}
              </div>
            )}

            <button
              type="button"
              disabled={creativesSaving}
              onClick={() => void handleSaveCreatives()}
              className="w-full py-3.5 rounded-2xl bg-gradient-to-r from-amber-400 to-amber-500 hover:from-amber-300 hover:to-amber-400 text-slate-950 font-black text-sm disabled:opacity-50 cursor-pointer flex items-center justify-center gap-2"
            >
              {creativesSaving ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" /> সংরক্ষণ হচ্ছে...
                </>
              ) : creativesIsLive ? (
                'অনুমোদনের জন্য পাঠান'
              ) : (
                'ক্রিয়েটিভ সংরক্ষণ করুন'
              )}
            </button>
          </div>
        )}
      </div>
    );
  }

  // PROFILE & STAFF SETTINGS TAB (Owner only)
  if (section === 'profile') {
    const ownerShareMsg = buildSponsorOwnerShareMessage({
      businessName: data.campaign.businessName,
      packageName: data.campaign.packageName,
      startDate: data.campaign.startDate,
      endDate: data.campaign.endDate,
      receiptNo: data.campaign.receiptNo || undefined,
      merchantUrl,
      recordUrl: recordUrl || verifyUrl,
      verifyUrl,
      pin: '•••• (আপনার গোপন PIN)'
    });

    return (
      <div className="space-y-4">
        {expiryBanner}

        {/* Package & Payment Summary */}
        <section className="rounded-3xl bg-[#0B1430] border border-amber-500/25 p-4 space-y-3">
          <div className="flex items-start justify-between gap-2">
            <div>
              <div className="text-xs text-amber-300 font-bold">{data.campaign.packageName}</div>
              <div className="text-base font-black text-white">{data.campaign.businessName}</div>
            </div>
            <span className="px-2.5 py-1 rounded-xl bg-emerald-500/15 border border-emerald-500/35 text-emerald-300 text-xs font-mono font-black">
              ৳{data.campaign.paidAmount}
            </span>
          </div>
          <div className="grid grid-cols-2 gap-2 text-xs">
            <div className="rounded-xl bg-slate-950/60 p-2.5 border border-white/5">
              <div className="text-slate-400 text-[10px]">রসিদ নম্বর</div>
              <div className="font-mono font-bold text-amber-300">{data.campaign.receiptNo || '—'}</div>
            </div>
            <div className="rounded-xl bg-slate-950/60 p-2.5 border border-white/5">
              <div className="text-slate-400 text-[10px]">মেয়াদ</div>
              <div className="font-mono text-slate-200">{data.campaign.endDate}</div>
            </div>
          </div>
          <a
            href={renewUrl}
            className="w-full py-3 rounded-2xl bg-gradient-to-r from-amber-400 to-amber-500 text-slate-950 font-black text-sm flex items-center justify-center gap-2"
          >
            <span>ক্যাম্পেইন নবায়ন করুন</span>
            <ArrowUpRight className="w-4 h-4" />
          </a>
        </section>

        {/* Staff Management */}
        <section className="rounded-3xl bg-[#0B1430] border border-white/10 p-4 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-sm font-black text-white">
              <Users className="w-4 h-4 text-amber-400" />
              <span>স্টাফ পরিচালনা ({data.staffList.length})</span>
            </div>
          </div>
          <p className="text-[11px] text-slate-400">
            স্টাফরা শুধু কুপন স্ক্যান ও আজকের রিডিম তালিকা দেখতে পারবেন। টাকা, প্যাকেজ বা রিপোর্ট দেখতে পারবেন না।
          </p>

          <form onSubmit={handleAddStaff} className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <input
              required
              value={staffName}
              onChange={(e) => setStaffName(e.target.value)}
              placeholder="স্টাফের নাম (যেমন: রাকিব)"
              className="rounded-xl bg-slate-950 border border-white/15 px-3 py-2.5 text-xs text-white focus:outline-none focus:border-amber-400"
            />
            <input
              required
              type="password"
              inputMode="numeric"
              maxLength={4}
              value={staffPin}
              onChange={(e) => setStaffPin(e.target.value.replace(/[^\d]/g, '').slice(0, 4))}
              placeholder="৪-ডিজিট স্টাফ PIN"
              className="rounded-xl bg-slate-950 border border-white/15 px-3 py-2.5 text-xs font-mono text-white focus:outline-none focus:border-amber-400"
            />
            <button
              type="submit"
              disabled={staffBusy || staffName.trim().length < 2 || staffPin.length !== 4}
              className="rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black text-xs px-4 py-2.5 inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-45"
            >
              <UserPlus className="w-3.5 h-3.5" />
              <span>স্টাফ যোগ</span>
            </button>
          </form>
          {staffMsg && <div className="text-xs text-amber-300">{staffMsg}</div>}

          {data.staffList.length === 0 ? (
            <div className="text-xs text-slate-500 text-center py-2">এখনো কোনো স্টাফ যোগ করা হয়নি।</div>
          ) : (
            <div className="space-y-2">
              {data.staffList.map((st) => (
                <div
                  key={st.id}
                  className="rounded-xl bg-slate-950/70 border border-white/10 px-3.5 py-2.5 flex items-center justify-between gap-2"
                >
                  <div>
                    <div className="text-sm font-bold text-white">{st.name}</div>
                    <div className="text-[11px] text-slate-400">
                      মোট রিডিম: <strong className="text-emerald-300">{st.redeemedCount}</strong>
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={staffBusy}
                    onClick={() => void handleRemoveStaff(st.id)}
                    className="p-2 rounded-lg bg-rose-500/15 border border-rose-500/30 text-rose-300 hover:bg-rose-500/25 cursor-pointer"
                    title="Remove Staff"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Email Staff Invite & Linked Google Accounts */}
        <section className="rounded-3xl bg-[#0B1430] border border-white/10 p-4 space-y-4">
          <div className="flex items-center gap-2 text-sm font-black text-white">
            <Link2 className="w-4 h-4 text-amber-400" />
            <span>যুক্ত অ্যাকাউন্ট ও ইমেইল ইনভাইট</span>
          </div>
          <p className="text-[11px] text-slate-400">
            স্টাফের Google ইমেইল দিয়ে ইনভাইট পাঠান। সে ভেরিফাইড ইমেইলে লগইন করলে Deals পেজে ইনভাইট গ্রহণ করে PIN ছাড়াই স্ক্যান করতে পারবে।
          </p>

          <form onSubmit={handleSendEmailInvite} className="flex flex-col sm:flex-row gap-2">
            <div className="relative flex-1">
              <Mail className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="email"
                required
                value={inviteEmail}
                onChange={(e) => setInviteEmail(e.target.value)}
                placeholder="staff@gmail.com"
                className="w-full rounded-xl bg-slate-950 border border-white/15 pl-8 pr-3 py-2.5 text-xs text-white focus:outline-none focus:border-amber-400"
              />
            </div>
            <button
              type="submit"
              disabled={inviteBusy || !inviteEmail.includes('@')}
              className="rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-black text-xs px-4 py-2.5 cursor-pointer disabled:opacity-45 shrink-0"
            >
              {inviteBusy ? 'পাঠানো হচ্ছে...' : 'ইনভাইট পাঠান'}
            </button>
          </form>
          {inviteMsg && <div className="text-xs text-amber-300">{inviteMsg}</div>}

          {/* Pending invites */}
          {invites.filter((i) => i.status === 'pending').length > 0 && (
            <div className="space-y-1.5">
              <div className="text-[11px] font-bold text-slate-400">অপেক্ষমাণ ইনভাইট</div>
              {invites
                .filter((i) => i.status === 'pending')
                .map((inv) => (
                  <div
                    key={inv.id}
                    className="rounded-xl bg-amber-500/10 border border-amber-400/25 px-3 py-2 flex items-center justify-between gap-2 text-xs"
                  >
                    <span className="font-mono text-amber-200 truncate">{inv.invitedEmail}</span>
                    <span className="text-[10px] font-bold text-amber-300 shrink-0">পেন্ডিং স্টাফ</span>
                  </div>
                ))}
            </div>
          )}

          {/* Active linked accounts */}
          <div className="space-y-2">
            <div className="text-[11px] font-bold text-slate-400">
              সক্রিয় যুক্ত অ্যাকাউন্ট ({linkedMembers.length})
            </div>
            {linkedMembers.length === 0 ? (
              <div className="text-xs text-slate-500 text-center py-1">
                এখনো কোনো Google অ্যাকাউন্ট যুক্ত করা হয়নি।
              </div>
            ) : (
              linkedMembers.map((m) => (
                <div
                  key={m.id}
                  className="rounded-xl bg-slate-950/70 border border-white/10 px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs"
                >
                  <div className="min-w-0">
                    <div className="font-bold text-white flex items-center gap-1.5">
                      <span className="truncate">{m.memberName || m.memberEmail || 'Account'}</span>
                      <span
                        className={`px-1.5 py-0.5 rounded text-[10px] font-black uppercase ${
                          m.role === 'owner'
                            ? 'bg-amber-400/20 text-amber-300'
                            : 'bg-sky-500/20 text-sky-300'
                        }`}
                      >
                        {m.role === 'owner' ? 'মালিক' : 'স্টাফ'}
                      </span>
                    </div>
                    <div className="text-[11px] font-mono text-slate-400 truncate">
                      {m.memberEmail || m.uid}
                    </div>
                  </div>
                  {m.role !== 'owner' && (
                    <button
                      type="button"
                      disabled={revokingMemberId === m.id}
                      onClick={() => void handleRevokeLinkedMember(m.id)}
                      className="px-2.5 py-1.5 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/35 text-rose-300 text-[11px] font-bold cursor-pointer shrink-0 disabled:opacity-50"
                    >
                      {revokingMemberId === m.id ? '...' : 'বাতিল'}
                    </button>
                  )}
                </div>
              ))
            )}
          </div>
        </section>

        {/* Active Devices / Lost Phone Revoke */}
        <section className="rounded-3xl bg-[#0B1430] border border-white/10 p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-sm font-black text-white">
              <Laptop className="w-4 h-4 text-sky-400" />
              <span>চালু ডিভাইস ({data.activeSessions.length})</span>
            </div>
            <button
              type="button"
              disabled={revoking}
              onClick={() => void handleRevokeAll(true)}
              className="px-3 py-1.5 rounded-lg bg-rose-500/15 border border-rose-500/35 text-rose-300 text-[11px] font-bold cursor-pointer"
            >
              অন্য সব ডিভাইস লগআউট
            </button>
          </div>

          <div className="space-y-2">
            {data.activeSessions.map((s) => (
              <div
                key={s.id}
                className="rounded-xl bg-slate-950/70 border border-white/10 px-3 py-2.5 flex items-center justify-between gap-2 text-xs"
              >
                <div className="min-w-0">
                  <div className="font-bold text-white flex items-center gap-1.5">
                    <span>{s.actorName}</span>
                    <span className="text-[10px] px-1.5 py-0.5 rounded bg-white/10 text-amber-300 uppercase">
                      {s.role}
                    </span>
                    {s.isCurrent && (
                      <span className="text-[10px] text-emerald-400">(এই ডিভাইস)</span>
                    )}
                  </div>
                  <div className="text-[11px] text-slate-400 truncate">{s.deviceInfo}</div>
                </div>
                <div className="text-[10px] text-slate-500 text-right shrink-0">
                  {s.lastScanAt ? `স্ক্যান: ${formatBanglaTimeAgo(s.lastScanAt)}` : 'কোনো স্ক্যান নেই'}
                </div>
              </div>
            ))}
          </div>

          <button
            type="button"
            disabled={revoking}
            onClick={() => void handleRevokeAll(false)}
            className="w-full py-2.5 rounded-xl bg-rose-600/20 hover:bg-rose-600/30 border border-rose-500/40 text-rose-200 text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <ShieldAlert className="w-4 h-4" />
            <span>সব ডিভাইস থেকে লগআউট (ফোন হারালে)</span>
          </button>
        </section>

        {/* Share Links */}
        <section className="rounded-3xl bg-[#0B1430] border border-white/10 p-4 space-y-3">
          <div className="text-sm font-black text-white">লিংক শেয়ার করুন</div>
          <div className="flex flex-wrap gap-2 text-xs">
            {recordUrl && (
              <a
                href={recordUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="px-3 py-1.5 rounded-lg bg-slate-900 border border-white/10 text-amber-300 font-bold inline-flex items-center gap-1"
              >
                রেকর্ড পেজ <ExternalLink className="w-3 h-3" />
              </a>
            )}
            <a
              href={verifyUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="px-3 py-1.5 rounded-lg bg-slate-900 border border-white/10 text-emerald-300 font-bold inline-flex items-center gap-1"
            >
              যাচাই লিংক <ExternalLink className="w-3 h-3" />
            </a>
          </div>
          <ShareActionsBar
            title={`${data.campaign.businessName} — T.U.T.`}
            url={recordUrl || merchantUrl}
            message={ownerShareMsg}
            compact
            onFeedback={notify}
          />
        </section>
      </div>
    );
  }

  // REPORT / DENSE OWNER DASHBOARD (Visual 3)
  return (
    <div className="space-y-4">
      {expiryBanner}

      {/* Business Package + Days Remaining Progress Bar */}
      <section className="rounded-3xl bg-gradient-to-br from-[#12224E] via-[#0B1430] to-[#081026] border border-amber-500/35 p-4 sm:p-5 space-y-3 shadow-xl">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <span className="inline-block px-2 py-0.5 rounded bg-amber-400/20 border border-amber-400/40 text-amber-300 text-[10px] font-black">
              {data.campaign.packageName}
            </span>
            <h2 className="text-lg font-black text-white mt-1">{data.campaign.businessName}</h2>
          </div>
          <button
            type="button"
            onClick={() => void onRefresh(dateFrom, dateTo)}
            className="p-2 rounded-xl bg-slate-900/80 border border-white/10 text-amber-300 hover:bg-slate-800 cursor-pointer"
            title="Refresh"
          >
            <RefreshCw className={`w-4 h-4 ${filteringRange ? 'animate-spin' : ''}`} />
          </button>
        </div>

        <div className="space-y-1.5">
          <div className="flex justify-between text-xs">
            <span className="text-slate-300">
              {data.daysProgress.isExpired
                ? 'মেয়াদ শেষ হয়েছে'
                : `${data.daysProgress.remainingDays} দিন বাকি`}
            </span>
            <span className="font-mono text-amber-300">
              {data.campaign.startDate} → {data.campaign.endDate}
            </span>
          </div>
          <div className="h-2.5 rounded-full bg-slate-950 overflow-hidden border border-white/10">
            <div
              className={`h-full rounded-full transition-all ${
                data.daysProgress.isExpired
                  ? 'bg-rose-500'
                  : 'bg-gradient-to-r from-amber-400 to-emerald-400'
              }`}
              style={{ width: `${data.daysProgress.progressPercent}%` }}
            />
          </div>
        </div>

        <a
          href={renewUrl}
          className="w-full py-2.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-black text-xs inline-flex items-center justify-center gap-1.5"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>ক্যাম্পেইন নবায়ন করুন</span>
        </a>
      </section>

      {/* Date Range Filter */}
      <section className="rounded-2xl bg-[#0B1430] border border-white/10 p-3 flex flex-wrap items-center gap-2">
        <input
          type="date"
          value={dateFrom}
          onChange={(e) => setDateFrom(e.target.value)}
          className="flex-1 min-w-[125px] rounded-lg bg-slate-950 border border-white/10 px-2.5 py-1.5 text-[11px] font-mono text-white"
        />
        <span className="text-xs text-slate-500">→</span>
        <input
          type="date"
          value={dateTo}
          onChange={(e) => setDateTo(e.target.value)}
          className="flex-1 min-w-[125px] rounded-lg bg-slate-950 border border-white/10 px-2.5 py-1.5 text-[11px] font-mono text-white"
        />
        <button
          type="button"
          disabled={filteringRange}
          onClick={() => void handleApplyDateRange()}
          className="px-3.5 py-1.5 rounded-lg bg-amber-400 text-slate-950 font-black text-xs cursor-pointer"
        >
          দেখুন
        </button>
      </section>

      {/* 3 Dense Real KPI Cards */}
      <section className="grid grid-cols-3 gap-2.5">
        <div className="rounded-2xl bg-[#0B1430] border border-white/10 p-3 space-y-1">
          <div className="flex items-center justify-between text-[11px] text-slate-400 font-bold">
            <span>ভিউ</span>
            <Eye className="w-3.5 h-3.5 text-sky-400" />
          </div>
          <div className="text-2xl font-black font-mono tabular-nums text-white">
            {data.kpis.views.current.toLocaleString()}
          </div>
          <DeltaPill delta={data.kpis.views.deltaPercent} label="৭ দিন" />
        </div>

        <div className="rounded-2xl bg-[#0B1430] border border-white/10 p-3 space-y-1">
          <div className="flex items-center justify-between text-[11px] text-slate-400 font-bold">
            <span>ক্লেইম</span>
            <Ticket className="w-3.5 h-3.5 text-amber-400" />
          </div>
          <div className="text-2xl font-black font-mono tabular-nums text-amber-300">
            {data.kpis.claims.current.toLocaleString()}
          </div>
          <DeltaPill delta={data.kpis.claims.deltaPercent} label="৭ দিন" />
        </div>

        <div className="rounded-2xl bg-[#0B1430] border border-white/10 p-3 space-y-1">
          <div className="flex items-center justify-between text-[11px] text-slate-400 font-bold">
            <span>রিডিম</span>
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
          </div>
          <div className="text-2xl font-black font-mono tabular-nums text-emerald-300">
            {data.kpis.redeemed.current.toLocaleString()}
          </div>
          <DeltaPill delta={data.kpis.redeemed.deltaPercent} label="৭ দিন" />
        </div>
      </section>

      {/* Conversion Funnel (Exact Honest Math) */}
      <section className="rounded-3xl bg-[#0B1430] border border-white/10 p-4 space-y-3">
        <div className="text-sm font-black text-white flex items-center gap-2">
          <BarChart3 className="w-4 h-4 text-amber-400" />
          <span>কনভার্শন ফানেল</span>
        </div>

        <div className="space-y-3 text-xs">
          {[
            {
              label: 'ক্লেইম হার (Claims / Views)',
              value: `${data.funnel.claimRate}%`,
              pct: data.funnel.claimRate,
              color: 'bg-sky-400',
              sub: `${data.funnel.claims} ÷ ${data.funnel.views}`
            },
            {
              label: 'ভিজিট / ব্যবহার হার (Redeemed / Claims)',
              value: `${data.funnel.visitRate}%`,
              pct: data.funnel.visitRate,
              color: 'bg-amber-400',
              sub: `${data.funnel.redeemed} ÷ ${data.funnel.claims}`
            },
            {
              label: 'মোট রূপান্তর হার (Redeemed / Views)',
              value: `${data.funnel.overallRate}%`,
              pct: data.funnel.overallRate,
              color: 'bg-emerald-400',
              sub: `${data.funnel.redeemed} ÷ ${data.funnel.views}`
            }
          ].map((row) => (
            <div key={row.label} className="space-y-1">
              <div className="flex justify-between gap-2">
                <span className="text-slate-300 font-semibold">{row.label}</span>
                <span className="font-mono font-black text-white">
                  {row.value}{' '}
                  <span className="text-[10px] text-slate-500 font-normal">({row.sub})</span>
                </span>
              </div>
              <div className="h-2 rounded-full bg-slate-950 overflow-hidden">
                <div
                  className={`h-full rounded-full ${row.color}`}
                  style={{ width: `${Math.min(100, row.pct)}%` }}
                />
              </div>
            </div>
          ))}
        </div>
        {data.funnel.claimsExceedViews && (
          <p className="text-[10px] text-slate-400">
            নোট: সরাসরি শেয়ার হওয়া কুপন ক্লেইমের কারণে ক্লেইম সংখ্যা ভিউ-এর চেয়ে বেশি হতে পারে (সর্বোচ্চ ১০০% দেখানো হয়েছে)।
          </p>
        )}
      </section>

      {/* 7-Day Views Bar Chart */}
      <section className="rounded-3xl bg-[#0B1430] border border-white/10 p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="text-sm font-black text-white">গত ৭ দিনের ভিউ</div>
          <div className="text-xs font-mono text-amber-300 font-bold">
            গড়: {data.dailyAverageViews}/দিন
          </div>
        </div>
        <div className="h-44 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={data.chart7Days} margin={{ top: 6, right: 6, left: -24, bottom: 0 }}>
              <XAxis
                dataKey="labelBn"
                tick={{ fill: '#94A3B8', fontSize: 10 }}
                axisLine={false}
                tickLine={false}
              />
              <YAxis
                allowDecimals={false}
                tick={{ fill: '#64748B', fontSize: 10 }}
                axisLine={false}
                tickLine={false}
              />
              <Tooltip
                cursor={{ fill: 'rgba(255,255,255,0.04)' }}
                contentStyle={{
                  backgroundColor: '#071029',
                  borderColor: 'rgba(245,158,11,0.35)',
                  borderRadius: '12px',
                  fontSize: '11px',
                  color: '#fff'
                }}
              />
              <Bar dataKey="views" name="ভিউ" radius={[8, 8, 2, 2]}>
                {data.chart7Days.map((entry, idx) => (
                  <Cell
                    key={entry.dateKey}
                    fill={idx === data.chart7Days.length - 1 ? '#F59E0B' : '#1E3A7B'}
                  />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
      </section>

      {/* Live Recent Redemptions */}
      <section className="rounded-3xl bg-[#0B1430] border border-white/10 p-4 space-y-3">
        <div className="text-sm font-black text-white">সাম্প্রতিক রিডিম (লাইভ)</div>
        {data.recentRedemptions.length === 0 ? (
          <div className="text-xs text-slate-400 text-center py-4">এখনো কোনো রিডিম হয়নি।</div>
        ) : (
          <div className="divide-y divide-white/5">
            {data.recentRedemptions.slice(0, 8).map((r) => (
              <div key={r.id} className="py-2.5 flex items-center justify-between gap-2 text-xs">
                <div className="min-w-0">
                  <div className="font-bold text-white truncate">
                    {r.memberFirstName} ·{' '}
                    <span className="text-amber-300">{r.discountBadge}</span>
                  </div>
                  <div className="text-[11px] text-slate-400 truncate">
                    যাচাইকারী: {r.verifiedByName}
                  </div>
                </div>
                <div className="text-[11px] font-bold text-emerald-300 shrink-0">
                  {formatBanglaTimeAgo(r.redeemedAt)}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Share Report Links */}
      <section className="rounded-3xl bg-[#0B1430] border border-white/10 p-4 space-y-2.5">
        <div className="text-sm font-black text-white">রিপোর্ট ও লিংক শেয়ার করুন</div>
        <ShareActionsBar
          title={`${data.campaign.businessName} — রিপোর্ট`}
          url={recordUrl || merchantUrl}
          message={buildSponsorOwnerShareMessage({
            businessName: data.campaign.businessName,
            packageName: data.campaign.packageName,
            startDate: data.campaign.startDate,
            endDate: data.campaign.endDate,
            receiptNo: data.campaign.receiptNo || undefined,
            merchantUrl,
            recordUrl: recordUrl || verifyUrl,
            verifyUrl,
            pin: '•••• (গোপন PIN)'
          })}
          compact
          onFeedback={notify}
        />
      </section>
    </div>
  );
};
