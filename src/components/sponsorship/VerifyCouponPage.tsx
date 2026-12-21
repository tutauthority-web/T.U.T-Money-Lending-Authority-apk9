import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  XCircle,
  KeyRound,
  Ticket,
  Loader2
} from 'lucide-react';

interface VerifiedCouponInfo {
  code: string;
  businessName: string;
  offerHeadline: string;
  discountBadge: string;
  expiryDate: string;
  redeemedAt: string;
}

export const VerifyCouponPage: React.FC = () => {
  const [couponCode, setCouponCode] = useState('');
  const [pin, setPin] = useState('');
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<{
    ok: boolean;
    message: string;
    coupon?: VerifiedCouponInfo;
    redeemedAt?: string | null;
  } | null>(null);

  useEffect(() => {
    document.title = 'T.U.T. কুপন যাচাই | Verify Coupon';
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
          pin: pin.trim()
        })
      });
      const data = await resp.json().catch(() => ({}));
      if (resp.ok && data?.success) {
        setResult({
          ok: true,
          message: data.message || 'কুপন সফলভাবে যাচাই ও রিডিম হয়েছে!',
          coupon: data.coupon
        });
      } else {
        setResult({
          ok: false,
          message: data?.message || 'কুপন যাচাই করা যায়নি। কোড ও ৪-ডিজিট PIN পরীক্ষা করুন।',
          redeemedAt: data?.redeemedAt || null
        });
      }
    } catch {
      setResult({
        ok: false,
        message: 'সার্ভারের সাথে সংযোগ করা যায়নি। কিছুক্ষণ পর আবার চেষ্টা করুন।'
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
          <div className="text-center space-y-1.5">
            <div className="w-12 h-12 mx-auto rounded-2xl bg-amber-500/15 border border-amber-500/35 flex items-center justify-center text-amber-400">
              <Ticket className="w-6 h-6" />
            </div>
            <h1 className="text-xl font-black text-white">কুপন কোড ও PIN যাচাই করুন</h1>
            <p className="text-xs text-slate-400">
              কাস্টমারের দেখানো কুপন কোড এবং আপনার ৪-ডিজিট স্পনসর PIN লিখুন। যাচাই হলে কুপনটি স্বয়ংক্রিয়ভাবে Redeemed হবে।
            </p>
          </div>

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
                maxLength={4}
                value={pin}
                onChange={(e) => setPin(e.target.value.replace(/[^\d]/g, '').slice(0, 4))}
                placeholder="••••"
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
              <div className="flex items-center gap-2 font-black text-sm">
                {result.ok ? (
                  <>
                    <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0" />
                    <span className="text-emerald-300">{result.message}</span>
                  </>
                ) : (
                  <>
                    <XCircle className="w-5 h-5 text-rose-400 shrink-0" />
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
                      {new Date(result.coupon.redeemedAt).toLocaleString('en-GB')}
                    </span>
                  </div>
                </div>
              )}

              {!result.ok && result.redeemedAt && (
                <div className="text-[11px] font-mono text-rose-200/80 pt-1">
                  আগে রিডিম হয়েছিল: {new Date(result.redeemedAt).toLocaleString('en-GB')}
                </div>
              )}
            </div>
          )}
        </div>
      </main>
    </div>
  );
};
