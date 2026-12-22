import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  Calendar,
  CheckCircle2,
  Clock,
  ExternalLink,
  Eye,
  KeyRound,
  Link2,
  Loader2,
  MousePointerClick,
  Printer,
  QrCode,
  Receipt,
  ShieldCheck,
  Ticket,
  X,
  XCircle
} from 'lucide-react';
import { GoogleAuthProvider, signInWithPopup } from 'firebase/auth';
import { auth } from '../../firebase';
import type { SponsorPublicRecordResponse } from '../../types/sponsorship';
import { formatReadableDateTime } from '../../utils/sponsorshipEngine';
import {
  buildCampaignVerifyUrl,
  buildMerchantUrl,
  buildSponsorRecordShareMessage
} from '../../utils/sponsorshipShare';
import { ShareActionsBar } from './ShareActionsBar';

interface SponsorRecordPageProps {
  token: string;
}

export const SponsorRecordPage: React.FC<SponsorRecordPageProps> = ({ token }) => {
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');
  const [errorCode, setErrorCode] = useState('');
  const [retrySeq, setRetrySeq] = useState(0);
  const [record, setRecord] = useState<SponsorPublicRecordResponse | null>(null);
  const [showReceipt, setShowReceipt] = useState(false);
  const [claimOpen, setClaimOpen] = useState(false);
  const [claimPin, setClaimPin] = useState('');
  const [claimBusy, setClaimBusy] = useState(false);
  const [claimMsg, setClaimMsg] = useState('');
  const [claimSuccess, setClaimSuccess] = useState(false);

  const handleClaimOwnership = async (e: React.FormEvent) => {
    e.preventDefault();
    if (claimPin.length !== 4 || claimBusy) return;
    setClaimBusy(true);
    setClaimMsg('');
    setClaimSuccess(false);
    try {
      let currentUser = auth.currentUser;
      if (!currentUser) {
        const cred = await signInWithPopup(auth, new GoogleAuthProvider());
        currentUser = cred.user;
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
        body: JSON.stringify({ campaignToken: token, pin: claimPin })
      });
      const out = await resp.json().catch(() => ({}));
      if (resp.ok && out?.success) {
        setClaimSuccess(true);
        setClaimPin('');
        setClaimMsg(out.message || 'অভিনন্দন! আপনার ব্যবসা সফলভাবে অ্যাকাউন্টে যুক্ত হয়েছে।');
      } else {
        setClaimMsg(out?.message || 'ব্যবসা যুক্ত করা যায়নি।');
      }
    } catch (err: any) {
      if (err?.code === 'auth/popup-closed-by-user') {
        setClaimMsg('Google লগইন বাতিল করা হয়েছে।');
      } else {
        setClaimMsg('Google লগইন সম্পন্ন করা যায়নি। আবার চেষ্টা করুন।');
      }
    } finally {
      setClaimBusy(false);
    }
  };

  useEffect(() => {
    let active = true;
    document.title = 'T.U.T. স্পনসরশিপ রেকর্ড | Sponsor Record';
    setLoading(true);
    setErrorMsg('');
    setErrorCode('');

    fetch(`/api/sponsorship/record/${encodeURIComponent(token)}`)
      .then(async (resp) => {
        const data = await resp.json().catch(() => ({}));
        if (!active) return;
        if (resp.ok && data?.success && data?.record) {
          setRecord(data.record as SponsorPublicRecordResponse);
          document.title = `${data.record.businessName} — T.U.T. Sponsor Record`;
        } else {
          const code = String(data?.errorCode || (resp.status >= 500 ? 'SERVER_ERROR' : 'NOT_FOUND'));
          setErrorCode(code);
          setErrorMsg(
            data?.message ||
              (code === 'SERVER_ERROR'
                ? 'সার্ভারে সাময়িক সমস্যা হয়েছে, অনুগ্রহ করে আবার চেষ্টা করুন।'
                : 'এই রেকর্ড লিংকটি পাওয়া যায়নি।')
          );
        }
      })
      .catch(() => {
        if (!active) return;
        setErrorCode('SERVER_ERROR');
        setErrorMsg('সার্ভারে সাময়িক সমস্যা হয়েছে, অনুগ্রহ করে আবার চেষ্টা করুন।');
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [token, retrySeq]);

  const currentUrl = typeof window !== 'undefined' ? window.location.href : '';

  const statusBadge = (status: SponsorPublicRecordResponse['status']) => {
    if (status === 'active') {
      return {
        label: 'লাইভ (Active)',
        cls: 'bg-emerald-500/15 border-emerald-500/35 text-emerald-300'
      };
    }
    if (status === 'paused') {
      return {
        label: 'বিরতি (Paused)',
        cls: 'bg-amber-500/15 border-amber-500/35 text-amber-300'
      };
    }
    return {
      label: 'আর্কাইভ / মেয়াদ শেষ',
      cls: 'bg-slate-500/15 border-slate-500/35 text-slate-300'
    };
  };

  return (
    <div className="min-h-screen bg-[#060C1D] text-slate-100 font-sans">
      <header className="sticky top-0 z-30 bg-[#070E24]/95 backdrop-blur-md border-b border-amber-500/20">
        <div className="max-w-4xl mx-auto px-4 py-3.5 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <a
              href="/"
              className="p-2 rounded-xl bg-slate-900/80 border border-white/10 text-slate-300 hover:text-white shrink-0"
              title="T.U.T."
            >
              <ArrowLeft className="w-4 h-4" />
            </a>
            <div className="min-w-0">
              <div className="text-sm font-black text-amber-400 truncate">
                স্থায়ী স্পনসর রেকর্ড
              </div>
              <div className="text-[11px] text-slate-400 truncate">
                T.U.T. Private Lending Authority · Read-Only
              </div>
            </div>
          </div>

          <a
            href="/advertise"
            className="shrink-0 px-3 py-1.5 rounded-xl bg-amber-500/15 border border-amber-500/35 text-amber-300 text-xs font-bold hover:bg-amber-500/25"
          >
            বিজ্ঞাপন দিন
          </a>
        </div>
      </header>

      <main className="max-w-4xl mx-auto px-4 py-6 sm:py-8 space-y-6">
        {loading ? (
          <div className="rounded-3xl bg-[#0B1430] border border-white/10 p-12 text-center space-y-3">
            <Loader2 className="w-8 h-8 animate-spin text-amber-400 mx-auto" />
            <p className="text-sm text-slate-300">রেকর্ড লোড হচ্ছে...</p>
          </div>
        ) : errorMsg || !record ? (
          <div className="rounded-3xl bg-[#0B1430] border border-rose-500/35 p-10 text-center space-y-4">
            <div className="w-14 h-14 mx-auto rounded-full bg-rose-500/15 border border-rose-500/35 flex items-center justify-center text-rose-400">
              <XCircle className="w-7 h-7" />
            </div>
            <h1 className="text-lg font-black text-white">
              {errorMsg || 'রেকর্ড পাওয়া যায়নি।'}
            </h1>
            {errorCode === 'SERVER_ERROR' ? (
              <button
                type="button"
                onClick={() => setRetrySeq((s) => s + 1)}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-amber-400 text-slate-950 text-xs font-black cursor-pointer"
              >
                আবার চেষ্টা করুন
              </button>
            ) : errorCode === 'WRONG_TYPE' ? (
              <p className="text-xs text-slate-400">
                অনুগ্রহ করে স্পনসর রেকর্ড লিংক (rec_) ব্যবহার করুন।
              </p>
            ) : errorCode === 'REVOKED' ? (
              <p className="text-xs text-slate-400">
                নতুন লিংকের জন্য অ্যাডমিনের সাথে যোগাযোগ করুন।
              </p>
            ) : null}
            <div>
              <a
                href="/advertise"
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-slate-800 border border-white/10 text-slate-200 text-xs font-bold"
              >
                বিজ্ঞাপন পেজে যান
              </a>
            </div>
          </div>
        ) : (
          <>
            {/* Campaign Hero Card */}
            <section className="rounded-3xl bg-gradient-to-br from-[#0F1E46] via-[#0B1430] to-[#081026] border border-amber-500/25 overflow-hidden shadow-2xl">
              {record.imageUrl && (
                <div className="w-full h-44 sm:h-56 bg-slate-950/60 overflow-hidden border-b border-white/10">
                  <img
                    src={record.imageUrl}
                    alt={`${record.businessName} banner`}
                    className="w-full h-full object-cover"
                  />
                </div>
              )}

              <div className="p-5 sm:p-7 space-y-5">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="flex items-start gap-3.5 min-w-0">
                    {record.logoUrl ? (
                      <img
                        src={record.logoUrl}
                        alt={record.businessName}
                        className="w-14 h-14 rounded-2xl object-cover bg-slate-950 border border-white/15 shrink-0"
                      />
                    ) : (
                      <div className="w-14 h-14 rounded-2xl bg-amber-500/15 border border-amber-500/35 flex items-center justify-center text-2xl font-black text-amber-300 shrink-0">
                        {record.businessName.charAt(0).toUpperCase()}
                      </div>
                    )}
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h1 className="text-xl sm:text-2xl font-black text-white leading-tight">
                          {record.businessName}
                        </h1>
                        <span
                          className={`px-2.5 py-0.5 rounded-lg border text-[11px] font-bold ${
                            statusBadge(record.status).cls
                          }`}
                        >
                          {statusBadge(record.status).label}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-2 text-xs text-slate-300">
                        <span>{record.category}</span>
                        <span>•</span>
                        <span className="text-amber-300 font-bold">{record.packageName}</span>
                        <span>•</span>
                        <span className="font-mono inline-flex items-center gap-1">
                          <Calendar className="w-3.5 h-3.5 text-amber-400" />
                          {record.startDate} → {record.endDate}
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="px-3 py-1.5 rounded-xl bg-amber-400/15 border border-amber-400/35 text-amber-300 text-xs font-mono font-black">
                    {record.discountBadge}
                  </div>
                </div>

                {/* Offer & Terms */}
                <div className="rounded-2xl bg-slate-950/60 border border-white/10 p-4 space-y-1.5">
                  <div className="text-sm sm:text-base font-bold text-white">
                    {record.offerHeadline}
                  </div>
                  {record.offerTerms && (
                    <p className="text-xs text-slate-300 leading-relaxed">
                      শর্তাবলী: {record.offerTerms}
                    </p>
                  )}
                </div>

                {/* Quick Actions: Dedicated Verify Link (NO PIN) & Share Record Link (NO PIN) */}
                <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                  <ShareActionsBar
                    title={`${record.businessName} — T.U.T. Sponsor Record`}
                    url={currentUrl}
                    message={buildSponsorRecordShareMessage({
                      businessName: record.businessName,
                      packageName: record.packageName,
                      startDate: record.startDate,
                      endDate: record.endDate,
                      recordUrl: currentUrl
                    })}
                    nativeLabel="Share Record"
                    compact
                  />

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setClaimOpen(true);
                        setClaimMsg('');
                        setClaimSuccess(false);
                        setClaimPin('');
                      }}
                      className="px-3.5 py-2 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 border border-amber-400/40 text-amber-300 text-xs font-black inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Link2 className="w-3.5 h-3.5" />
                      <span>আমার অ্যাকাউন্টে যুক্ত করুন</span>
                    </button>
                    <a
                      href={buildMerchantUrl(token)}
                      className="px-3.5 py-2 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs font-black inline-flex items-center gap-1.5 shadow-lg shadow-amber-500/15"
                    >
                      <QrCode className="w-3.5 h-3.5" />
                      <span>Merchant Mode (স্ক্যান ও ড্যাশবোর্ড)</span>
                    </a>
                    <a
                      href={buildCampaignVerifyUrl(record.campaignId)}
                      className="px-3.5 py-2 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/35 text-emerald-300 text-xs font-black inline-flex items-center gap-1.5"
                    >
                      <Ticket className="w-3.5 h-3.5" />
                      <span>কুপন যাচাই পেজ</span>
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  </div>
                </div>
              </div>
            </section>

            {/* Live Stats */}
            <section className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              {[
                { label: 'ভিউ (Views)', value: record.impressions, icon: Eye, tone: 'text-sky-300' },
                { label: 'ক্লিক (Clicks)', value: record.clicks, icon: MousePointerClick, tone: 'text-teal-300' },
                { label: 'ক্লেইম (Claims)', value: record.claimsCount, icon: Ticket, tone: 'text-amber-300' },
                { label: 'রিডিম (Redeemed)', value: record.redeemedCount, icon: CheckCircle2, tone: 'text-emerald-300' }
              ].map((stat) => {
                const Icon = stat.icon;
                return (
                  <div
                    key={stat.label}
                    className="rounded-2xl bg-[#0B1430] border border-white/10 p-4 space-y-1.5"
                  >
                    <div className="flex items-center justify-between text-[11px] font-bold text-slate-400">
                      <span>{stat.label}</span>
                      <Icon className={`w-4 h-4 ${stat.tone}`} />
                    </div>
                    <div className={`text-2xl font-black font-mono tabular-nums ${stat.tone}`}>
                      {Number(stat.value || 0).toLocaleString()}
                    </div>
                  </div>
                );
              })}
            </section>

            {/* Payment Record & Receipt View */}
            <section className="rounded-2xl bg-[#0B1430] border border-white/10 p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <Receipt className="w-4.5 h-4.5 text-amber-400" />
                  <h2 className="text-sm font-black text-white">পেমেন্ট তথ্য ও রসিদ</h2>
                </div>
                <button
                  type="button"
                  onClick={() => setShowReceipt(true)}
                  className="px-3.5 py-2 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs font-black inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5" /> রসিদ দেখুন / প্রিন্ট
                </button>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs">
                <div className="rounded-xl bg-slate-950/60 border border-white/5 p-3">
                  <div className="text-slate-400 text-[11px]">রসিদ নম্বর</div>
                  <div className="font-mono font-bold text-amber-300 mt-0.5">
                    {record.payment.receiptNo}
                  </div>
                </div>
                <div className="rounded-xl bg-slate-950/60 border border-white/5 p-3">
                  <div className="text-slate-400 text-[11px]">পরিশোধিত পরিমাণ</div>
                  <div className="font-mono font-black text-emerald-300 mt-0.5">
                    ৳{record.payment.paidAmount}
                    {record.payment.dueAmount > 0 ? ` (বাকি ৳${record.payment.dueAmount})` : ''}
                  </div>
                </div>
                <div className="rounded-xl bg-slate-950/60 border border-white/5 p-3">
                  <div className="text-slate-400 text-[11px]">মাধ্যম</div>
                  <div className="font-bold text-white mt-0.5">{record.payment.paymentMethod}</div>
                </div>
                <div className="rounded-xl bg-slate-950/60 border border-white/5 p-3">
                  <div className="text-slate-400 text-[11px]">TrxID</div>
                  <div className="font-mono font-bold text-slate-100 mt-0.5">
                    {record.payment.trxId || 'N/A'}
                  </div>
                </div>
                <div className="rounded-xl bg-slate-950/60 border border-white/5 p-3">
                  <div className="text-slate-400 text-[11px]">পেমেন্ট অবস্থা</div>
                  <div className="font-black uppercase text-emerald-300 mt-0.5">
                    {record.payment.paymentStatus}
                  </div>
                </div>
                <div className="rounded-xl bg-slate-950/60 border border-white/5 p-3">
                  <div className="text-slate-400 text-[11px]">তারিখ</div>
                  <div className="font-mono text-slate-200 mt-0.5">
                    {formatReadableDateTime(record.payment.recordedAt) || record.startDate}
                  </div>
                </div>
              </div>
            </section>

            {/* Coupon List (STRICT PRIVACY: code, status, claimed/redeemed dates ONLY) */}
            <section className="rounded-2xl bg-[#0B1430] border border-white/10 overflow-hidden">
              <div className="px-5 py-3.5 border-b border-white/10 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-sm font-black text-white">
                  <Ticket className="w-4 h-4 text-amber-400" />
                  <span>কুপন তালিকা ({record.coupons.length})</span>
                </div>
                <span className="inline-flex items-center gap-1 text-[11px] text-slate-400">
                  <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
                  সদস্যদের ব্যক্তিগত তথ্য সুরক্ষিত রাখা হয়েছে
                </span>
              </div>

              {record.coupons.length === 0 ? (
                <div className="p-8 text-center text-xs text-slate-400">
                  এখনো কোনো কুপন ক্লেইম হয়নি।
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-950/70 text-slate-400 uppercase text-[10px]">
                      <tr>
                        <th className="px-4 py-2.5">কুপন কোড</th>
                        <th className="px-4 py-2.5">অবস্থা</th>
                        <th className="px-4 py-2.5">ক্লেইম সময়</th>
                        <th className="px-4 py-2.5">রিডিম সময়</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/5">
                      {record.coupons.map((c) => (
                        <tr key={c.code} className="hover:bg-white/[0.02]">
                          <td className="px-4 py-3 font-mono font-bold text-amber-300">
                            {c.code}
                          </td>
                          <td className="px-4 py-3">
                            <span
                              className={`px-2 py-0.5 rounded-md text-[10px] font-black uppercase border ${
                                c.status === 'used'
                                  ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35'
                                  : c.status === 'expired'
                                  ? 'bg-rose-500/15 text-rose-300 border-rose-500/35'
                                  : 'bg-sky-500/15 text-sky-300 border-sky-500/35'
                              }`}
                            >
                              {c.status === 'used'
                                ? 'Redeemed'
                                : c.status === 'expired'
                                ? 'Expired'
                                : 'Active'}
                            </span>
                          </td>
                          <td className="px-4 py-3 font-mono text-[11px] text-slate-300">
                            <span className="inline-flex items-center gap-1">
                              <Clock className="w-3 h-3 text-slate-500" />
                              {formatReadableDateTime(c.claimedAt) || '—'}
                            </span>
                          </td>
                          <td className="px-4 py-3 font-mono text-[11px] text-slate-300">
                            {c.redeemedAt ? formatReadableDateTime(c.redeemedAt) : '—'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>

            <p className="text-[11px] text-center text-slate-500">
              এই স্থায়ী রেকর্ড পেজটি মেয়াদ শেষ হওয়ার পরেও সংরক্ষিত থাকবে। গোপনীয় PIN এখানে দেখানো হয় না।
            </p>
          </>
        )}
      </main>

      {/* Receipt Printable Modal */}
      {showReceipt && record && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white text-slate-950 rounded-2xl max-w-md w-full p-6 space-y-4 shadow-2xl">
            <div className="flex items-start justify-between border-b border-slate-200 pb-3">
              <div>
                <div className="text-[10px] font-black uppercase tracking-widest text-slate-500">
                  T.U.T. Sponsorship Receipt
                </div>
                <div className="text-base font-black text-slate-950">{record.businessName}</div>
              </div>
              <button
                type="button"
                onClick={() => setShowReceipt(false)}
                className="text-slate-500 hover:text-slate-900 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-2 text-xs">
              <div className="flex justify-between">
                <span className="text-slate-500">Receipt No</span>
                <span className="font-mono font-bold">{record.payment.receiptNo}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Package</span>
                <span className="font-bold">{record.packageName}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Campaign Dates</span>
                <span className="font-mono">
                  {record.startDate} to {record.endDate}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Payment Method</span>
                <span className="font-bold">{record.payment.paymentMethod}</span>
              </div>
              {record.payment.trxId && (
                <div className="flex justify-between">
                  <span className="text-slate-500">TrxID</span>
                  <span className="font-mono font-bold">{record.payment.trxId}</span>
                </div>
              )}
              <div className="flex justify-between border-t border-slate-200 pt-2">
                <span className="font-bold">Paid Amount</span>
                <span className="font-mono font-black text-emerald-700 text-sm">
                  ৳{record.payment.paidAmount}
                </span>
              </div>
              {record.payment.dueAmount > 0 && (
                <div className="flex justify-between">
                  <span className="text-slate-500">Due Amount</span>
                  <span className="font-mono font-bold text-rose-600">
                    ৳{record.payment.dueAmount}
                  </span>
                </div>
              )}
              <div className="flex justify-between">
                <span className="text-slate-500">Recorded Date</span>
                <span className="font-mono text-[11px]">
                  {formatReadableDateTime(record.payment.recordedAt) || record.startDate}
                </span>
              </div>
            </div>

            <div className="pt-2 border-t border-slate-200 space-y-2.5">
              <div className="text-[11px] font-bold text-slate-500">রসিদ শেয়ার করুন</div>
              <ShareActionsBar
                title={`${record.businessName} — Receipt ${record.payment.receiptNo}`}
                url={currentUrl}
                message={buildSponsorRecordShareMessage({
                  businessName: record.businessName,
                  packageName: record.packageName,
                  startDate: record.startDate,
                  endDate: record.endDate,
                  recordUrl: currentUrl
                })}
                compact
                showCopyMessage={false}
              />
              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="px-4 py-2 rounded-lg bg-slate-900 text-white text-xs font-bold cursor-pointer inline-flex items-center gap-1.5"
                >
                  <Printer className="w-3.5 h-3.5" /> Print
                </button>
                <button
                  type="button"
                  onClick={() => setShowReceipt(false)}
                  className="px-4 py-2 rounded-lg bg-slate-200 text-slate-900 text-xs font-bold cursor-pointer"
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Claim Business Ownership Modal */}
      {claimOpen && record && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-[#0B1430] border border-amber-500/35 rounded-3xl max-w-sm w-full p-6 space-y-4 shadow-2xl">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="text-base font-black text-white flex items-center gap-2">
                  <KeyRound className="w-4 h-4 text-amber-400" />
                  <span>আমার অ্যাকাউন্টে যুক্ত করুন</span>
                </h3>
                <p className="text-xs text-slate-400 mt-0.5">{record.businessName}</p>
              </div>
              <button
                type="button"
                onClick={() => setClaimOpen(false)}
                className="text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <p className="text-xs text-slate-300 leading-relaxed">
              মালিকের ৪-ডিজিট PIN দিয়ে নিশ্চিত করুন। Google লগইন না থাকলে পরের ধাপে লগইন চাইবে।
            </p>

            <form onSubmit={handleClaimOwnership} className="space-y-3">
              <input
                type="password"
                inputMode="numeric"
                maxLength={4}
                value={claimPin}
                onChange={(e) => setClaimPin(e.target.value.replace(/[^\d]/g, '').slice(0, 4))}
                placeholder="••••"
                autoComplete="off"
                className="w-full rounded-2xl bg-slate-950 border border-amber-500/35 py-3 text-center text-2xl font-mono tracking-[0.45em] text-amber-300 focus:outline-none focus:border-amber-400"
              />

              {claimMsg && (
                <div
                  className={`rounded-xl px-3 py-2 text-xs font-semibold border ${
                    claimSuccess
                      ? 'bg-emerald-500/15 border-emerald-500/35 text-emerald-300'
                      : 'bg-rose-500/15 border-rose-500/35 text-rose-200'
                  }`}
                >
                  {claimMsg}
                </div>
              )}

              <button
                type="submit"
                disabled={claimPin.length !== 4 || claimBusy}
                className="w-full py-3 rounded-2xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-black text-xs disabled:opacity-45 cursor-pointer flex items-center justify-center gap-2"
              >
                {claimBusy ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" /> যাচাই হচ্ছে...
                  </>
                ) : (
                  'Google দিয়ে যাচাই ও যুক্ত করুন'
                )}
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
