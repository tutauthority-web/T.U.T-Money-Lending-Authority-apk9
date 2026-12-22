import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  Calendar,
  CheckCircle2,
  KeyRound,
  Loader2,
  QrCode,
  Ticket,
  XCircle
} from 'lucide-react';
import { formatReadableDateTime } from '../../utils/sponsorshipEngine';
import { buildMerchantUrl } from '../../utils/sponsorshipShare';

interface VerifiedCouponInfo {
  code: string;
  businessName: string;
  offerHeadline: string;
  discountBadge: string;
  expiryDate: string;
  redeemedAt: string;
}

interface CampaignHeaderInfo {
  id: string;
  businessName: string;
  category: string;
  logoUrl: string;
  offerHeadline: string;
  discountBadge: string;
  startDate: string;
  endDate: string;
  status: string;
}

export const VerifyCouponPage: React.FC = () => {
  const [campaignId, setCampaignId] = useState('');
  const [campaignInfo, setCampaignInfo] = useState<CampaignHeaderInfo | null>(null);
  const [couponCode, setCouponCode] = useState('');
  const [pin, setPin] = useState('');
  const [loading, setLoading] = useState(false);
  const [merchantRedirectUrl, setMerchantRedirectUrl] = useState('');
  const [result, setResult] = useState<{
    ok: boolean;
    message: string;
    coupon?: VerifiedCouponInfo;
    redeemedAt?: string | null;
    expiryDate?: string | null;
  } | null>(null);

  useEffect(() => {
    document.title = 'T.U.T. কুপন যাচাই | Verify Coupon';
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const cid = (params.get('campaign') || '').trim();
    if (!cid) return;
    setCampaignId(cid);

    fetch(`/api/sponsorship/verify-campaign-info?campaign=${encodeURIComponent(cid)}`)
      .then(async (resp) => {
        const data = await resp.json().catch(() => ({}));
        if (resp.ok && data?.success && data?.campaign) {
          setCampaignInfo(data.campaign as CampaignHeaderInfo);
          document.title = `${data.campaign.businessName} — কুপন যাচাই`;
        }
      })
      .catch(() => {
        // Non-blocking header enhancement
      });
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setResult(null);
    setLoading(true);
    try {
      const resp = await fetch('/api/sponsorship/verify-coupon', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          couponCode: couponCode.trim().toUpperCase(),
          pin: pin.trim(),
          ...(campaignId ? { campaignId } : {})
        })
      });
      const data = await resp.json().catch(() => ({}));
      if (resp.ok && data?.success) {
        setResult({
          ok: true,
          message: data.message || 'কুপন সফলভাবে যাচাই ও রিডিম হয়েছে!',
          coupon: data.coupon
        });

        // Upgrade into a 12-hour Merchant Mode session using the verified PIN (never in URL)
        const targetToken = String(
          data?.merchantToken || data?.coupon?.campaignId || campaignId || ''
        ).trim();
        if (targetToken && typeof window !== 'undefined') {
          try {
            const loginResp = await fetch('/api/merchant/login', {
              method: 'POST',
              credentials: 'include',
              headers: {
                'Content-Type': 'application/json',
                'X-Requested-With': 'tut-merchant'
              },
              body: JSON.stringify({
                campaignToken: targetToken,
                pin: pin.trim()
              })
            });
            const loginData = await loginResp.json().catch(() => ({}));
            if (loginResp.ok && loginData?.success && loginData?.redirectPath) {
              setMerchantRedirectUrl(loginData.redirectPath);
              window.setTimeout(() => {
                window.location.href = loginData.redirectPath;
              }, 1600);
            }
          } catch {
            // Leave fallback success state visible if auto-upgrade fails
          }
        }
      } else {
        setResult({
          ok: false,
          message: data?.message || 'এই মুহূর্তে যাচাই করা যাচ্ছে না, একটু পরে আবার চেষ্টা করুন',
          redeemedAt: data?.redeemedAt || null,
          expiryDate: data?.expiryDate || null
        });
      }
    } catch {
      setResult({
        ok: false,
        message: 'এই মুহূর্তে যাচাই করা যাচ্ছে না, একটু পরে আবার চেষ্টা করুন'
      });
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#060C1D] text-slate-100 font-sans flex flex-col">
      <header className="bg-[#070E24]/95 border-b border-amber-500/20">
        <div className="max-w-lg mx-auto px-4 py-3.5 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <a
              href="/"
              className="p-2 rounded-xl bg-slate-900/80 border border-white/10 text-slate-300 hover:text-white"
              title="Back to App"
            >
              <ArrowLeft className="w-4 h-4" />
            </a>
            <div>
              <div className="text-sm font-black text-amber-400">কুপন যাচাই</div>
              <div className="text-[11px] text-slate-400">T.U.T. Sponsor Verification</div>
            </div>
          </div>
          <a
            href="/advertise"
            className="text-xs font-bold text-amber-300 hover:text-amber-200"
          >
            বিজ্ঞাপন দিন
          </a>
        </div>
      </header>

      <main className="flex-1 flex items-center justify-center p-4">
        <div className="w-full max-w-md rounded-3xl bg-[#0B1430] border border-white/10 p-6 sm:p-7 space-y-6 shadow-2xl">
          {campaignInfo ? (
            <div className="rounded-2xl bg-[#071029] border border-amber-500/25 p-4 flex items-start gap-3">
              {campaignInfo.logoUrl ? (
                <img
                  src={campaignInfo.logoUrl}
                  alt={campaignInfo.businessName}
                  className="w-12 h-12 rounded-xl object-cover bg-slate-950 border border-white/10 shrink-0"
                />
              ) : (
                <div className="w-12 h-12 rounded-xl bg-amber-500/15 border border-amber-500/35 flex items-center justify-center text-lg font-black text-amber-300 shrink-0">
                  {campaignInfo.businessName.charAt(0).toUpperCase()}
                </div>
              )}
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-black text-white truncate">
                    {campaignInfo.businessName}
                  </span>
                  {campaignInfo.discountBadge && (
                    <span className="px-2 py-0.5 rounded bg-amber-400/15 text-amber-300 text-[10px] font-mono font-black">
                      {campaignInfo.discountBadge}
                    </span>
                  )}
                </div>
                <div className="text-xs text-slate-300 line-clamp-2">
                  {campaignInfo.offerHeadline}
                </div>
                <div className="text-[11px] font-mono text-slate-400 flex items-center gap-1.5">
                  <Calendar className="w-3 h-3 text-amber-400" />
                  <span>
                    {campaignInfo.startDate} → {campaignInfo.endDate}
                  </span>
                </div>
                <a
                  href={buildMerchantUrl(campaignInfo.id)}
                  className="mt-2 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-400/15 hover:bg-amber-400/25 border border-amber-400/35 text-amber-300 text-[11px] font-bold"
                >
                  <QrCode className="w-3.5 h-3.5" />
                  <span>Merchant Mode খুলুন (PIN একবারই দিন)</span>
                </a>
              </div>
            </div>
          ) : (
            <div className="text-center space-y-1.5">
              <div className="w-12 h-12 mx-auto rounded-2xl bg-amber-500/15 border border-amber-500/35 flex items-center justify-center text-amber-400">
                <Ticket className="w-6 h-6" />
              </div>
              <h1 className="text-xl font-black text-white">কুপন কোড ও PIN যাচাই করুন</h1>
              <p className="text-xs text-slate-400">
                কাস্টমারের দেখানো কুপন কোড এবং আপনার ৪-ডিজিট স্পনসর PIN লিখুন। যাচাই হলে কুপনটি স্বয়ংক্রিয়ভাবে Redeemed হবে।
              </p>
            </div>
          )}

          {campaignInfo && (
            <div className="text-center space-y-1">
              <h1 className="text-lg font-black text-white">কুপন কোড ও PIN লিখুন</h1>
              <p className="text-xs text-slate-400">
                শুধু কাস্টমারের কুপন কোড এবং আপনার গোপন ৪-ডিজিট PIN দিন।
              </p>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            <label className="block space-y-1.5">
              <span className="text-xs font-bold text-slate-300 flex items-center gap-1.5">
                <Ticket className="w-3.5 h-3.5 text-amber-400" /> কুপন কোড
              </span>
              <input
                required
                value={couponCode}
                onChange={(e) => setCouponCode(e.target.value.toUpperCase())}
                placeholder="TUT-XXXX-XXXXXX"
                autoComplete="off"
                className="w-full rounded-xl bg-slate-950/70 border border-white/15 px-3.5 py-3 text-sm font-mono uppercase tracking-wider text-white focus:outline-none focus:border-amber-400"
              />
            </label>

            <label className="block space-y-1.5">
              <span className="text-xs font-bold text-slate-300 flex items-center gap-1.5">
                <KeyRound className="w-3.5 h-3.5 text-amber-400" /> ৪-ডিজিট স্পনসর PIN
              </span>
              <input
                required
                inputMode="numeric"
                type="password"
                maxLength={4}
                value={pin}
                onChange={(e) => setPin(e.target.value.replace(/[^\d]/g, '').slice(0, 4))}
                placeholder="••••"
                autoComplete="off"
                className="w-full rounded-xl bg-slate-950/70 border border-white/15 px-3.5 py-3 text-base font-mono tracking-[0.4em] text-center text-white focus:outline-none focus:border-amber-400"
              />
            </label>

            <button
              type="submit"
              disabled={loading}
              className="w-full py-3 rounded-2xl bg-gradient-to-r from-amber-400 to-amber-500 hover:from-amber-300 hover:to-amber-400 text-slate-950 font-black text-sm disabled:opacity-60 cursor-pointer flex items-center justify-center gap-2"
            >
              {loading ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" /> যাচাই হচ্ছে...
                </>
              ) : (
                'যাচাই ও রিডিম করুন'
              )}
            </button>
          </form>

          {result && (
            <div
              className={`rounded-2xl p-4 border space-y-2 ${
                result.ok
                  ? 'bg-emerald-500/10 border-emerald-500/40'
                  : 'bg-rose-500/10 border-rose-500/40'
              }`}
            >
              <div className="flex items-start gap-2 font-black text-sm">
                {result.ok ? (
                  <>
                    <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" />
                    <span className="text-emerald-300">{result.message}</span>
                  </>
                ) : (
                  <>
                    <XCircle className="w-5 h-5 text-rose-400 shrink-0 mt-0.5" />
                    <span className="text-rose-200">{result.message}</span>
                  </>
                )}
              </div>

              {result.ok && result.coupon && (
                <div className="text-xs text-slate-200 space-y-1 pt-2 border-t border-emerald-500/20">
                  <div className="flex justify-between">
                    <span className="text-slate-400">ব্যবসা</span>
                    <span className="font-bold">{result.coupon.businessName}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-400">অফার</span>
                    <span className="font-bold text-right">{result.coupon.offerHeadline}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-400">ডিসকাউন্ট</span>
                    <span className="font-mono font-black text-amber-300">
                      {result.coupon.discountBadge}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-400">রিডিম সময়</span>
                    <span className="font-mono text-[11px]">
                      {formatReadableDateTime(result.coupon.redeemedAt)}
                    </span>
                  </div>
                </div>
              )}

              {!result.ok && result.expiryDate && (
                <div className="text-[11px] font-mono text-rose-200/80 pt-1">
                  মেয়াদ শেষের তারিখ: {result.expiryDate}
                </div>
              )}

              {result.ok && merchantRedirectUrl && (
                <div className="pt-2 border-t border-emerald-500/20 space-y-2">
                  <p className="text-[11px] text-emerald-200">
                    ১২ ঘণ্টার Merchant Mode সেশন চালু হয়েছে! সরাসরি স্ক্যান মোডে নেওয়া হচ্ছে...
                  </p>
                  <a
                    href={merchantRedirectUrl}
                    className="w-full py-2.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs font-black inline-flex items-center justify-center gap-1.5"
                  >
                    <QrCode className="w-4 h-4" />
                    <span>এখনই Merchant Mode খুলুন</span>
                  </a>
                </div>
              )}
            </div>
          )}
        </div>
      </main>
    </div>
  );
};
