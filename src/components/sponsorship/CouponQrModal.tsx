import React, { useCallback, useEffect, useState } from 'react';
import QRCode from 'qrcode';
import {
  Check,
  Copy,
  Loader2,
  RefreshCw,
  ShieldCheck,
  X,
  XCircle
} from 'lucide-react';
import { auth } from '../../firebase';
import type { SponsorCouponDoc } from '../../types/sponsorship';
import { extractManualFallbackCode, formatCountdownMMSS } from '../../utils/merchantAnalytics';
import { copyTextSafely } from '../../utils/sponsorshipShare';

interface CouponQrModalProps {
  coupon: SponsorCouponDoc;
  onClose: () => void;
}

export const CouponQrModal: React.FC<CouponQrModalProps> = ({ coupon, onClose }) => {
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');
  const [qrDataUrl, setQrDataUrl] = useState('');
  const [expiresAtMs, setExpiresAtMs] = useState(0);
  const [ttlSec, setTtlSec] = useState(60);
  const [secondsLeft, setSecondsLeft] = useState(60);
  const [fallbackCode, setFallbackCode] = useState(() => extractManualFallbackCode(coupon.code));
  const [copied, setCopied] = useState(false);

  const mintQrToken = useCallback(async () => {
    setLoading(true);
    setErrorMsg('');
    try {
      const currentUser = auth.currentUser;
      if (!currentUser) {
        setErrorMsg('QR দেখার জন্য পুনরায় লগইন করুন।');
        setLoading(false);
        return;
      }
      const idToken = await currentUser.getIdToken();
      const resp = await fetch('/api/sponsorship/coupon-qr-token', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`
        },
        body: JSON.stringify({ couponId: coupon.id })
      });
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok || !data?.success || !data?.qrToken) {
        setErrorMsg(data?.message || 'এই মুহূর্তে QR তৈরি করা যাচ্ছে না।');
        setQrDataUrl('');
        return;
      }

      const dataUrl = await QRCode.toDataURL(String(data.qrToken), {
        width: 320,
        margin: 2,
        errorCorrectionLevel: 'M',
        color: {
          dark: '#060C1D',
          light: '#FFFFFF'
        }
      });

      const expMs = Number(data.expiresAtMs || Date.now() + 60000);
      const ttl = Math.max(15, Number(data.ttlSeconds || 60));
      setQrDataUrl(dataUrl);
      setExpiresAtMs(expMs);
      setTtlSec(ttl);
      setSecondsLeft(Math.max(1, Math.ceil((expMs - Date.now()) / 1000)));
      if (data.fallbackCode) {
        setFallbackCode(String(data.fallbackCode));
      }
    } catch {
      setErrorMsg('নেটওয়ার্ক সমস্যা। আবার চেষ্টা করুন।');
    } finally {
      setLoading(false);
    }
  }, [coupon.id]);

  // Initial mint on open
  useEffect(() => {
    void mintQrToken();
  }, [mintQrToken]);

  // Live 1s countdown & automatic 60s rotation
  useEffect(() => {
    if (!expiresAtMs || errorMsg) return;
    const timer = setInterval(() => {
      const rem = Math.ceil((expiresAtMs - Date.now()) / 1000);
      if (rem <= 0) {
        setSecondsLeft(0);
        void mintQrToken();
      } else {
        setSecondsLeft(rem);
      }
    }, 500);
    return () => clearInterval(timer);
  }, [expiresAtMs, errorMsg, mintQrToken]);

  // Auto-close if coupon becomes used in real time via parent listener
  useEffect(() => {
    if (coupon.status === 'used') {
      onClose();
    }
  }, [coupon.status, onClose]);

  const handleCopyFallback = async () => {
    const ok = await copyTextSafely(fallbackCode);
    if (ok) {
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    }
  };

  // Ring geometry for visible 60s countdown
  const radius = 18;
  const circumference = 2 * Math.PI * radius;
  const ratio = Math.min(1, Math.max(0, secondsLeft / Math.max(1, ttlSec)));
  const dashOffset = circumference * (1 - ratio);
  const ringColor = secondsLeft <= 12 ? '#F43F5E' : secondsLeft <= 25 ? '#F59E0B' : '#10B981';

  return (
    <div
      className="fixed inset-0 z-50 bg-black/85 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-sm rounded-3xl bg-[#0B1430] border border-amber-500/35 p-5 sm:p-6 space-y-4 shadow-2xl text-center"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top bar */}
        <div className="flex items-start justify-between gap-2 text-left">
          <div className="min-w-0">
            <div className="text-[11px] font-bold text-amber-400 uppercase tracking-wider">
              {coupon.discountBadge}
            </div>
            <h3 className="text-base font-black text-white truncate">{coupon.businessName}</h3>
            <p className="text-xs text-slate-300 line-clamp-1">{coupon.offerHeadline}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-xl bg-slate-900 border border-white/10 text-slate-300 hover:text-white cursor-pointer shrink-0"
            aria-label="Close"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* QR Box */}
        <div className="rounded-2xl bg-white p-4 flex flex-col items-center justify-center min-h-[260px] shadow-inner relative">
          {loading && !qrDataUrl ? (
            <div className="py-12 space-y-2 text-slate-600">
              <Loader2 className="w-8 h-8 animate-spin mx-auto text-amber-600" />
              <div className="text-xs font-bold">নিরাপদ QR তৈরি হচ্ছে...</div>
            </div>
          ) : errorMsg ? (
            <div className="py-10 px-3 space-y-3 text-slate-800">
              <XCircle className="w-10 h-10 text-rose-500 mx-auto" />
              <p className="text-xs font-bold text-rose-700">{errorMsg}</p>
              <button
                type="button"
                onClick={() => void mintQrToken()}
                className="px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" /> আবার চেষ্টা করুন
              </button>
            </div>
          ) : (
            <>
              <img
                src={qrDataUrl}
                alt="Coupon QR Code"
                className={`w-56 h-56 object-contain transition-opacity duration-200 ${
                  loading ? 'opacity-50' : 'opacity-100'
                }`}
              />
              {/* Rotating countdown ring */}
              <div className="mt-2 inline-flex items-center gap-2 rounded-full bg-slate-950 text-white px-3 py-1">
                <svg className="w-10 h-10 -rotate-90" viewBox="0 0 44 44">
                  <circle
                    cx="22"
                    cy="22"
                    r={radius}
                    fill="none"
                    stroke="#1E293B"
                    strokeWidth="4"
                  />
                  <circle
                    cx="22"
                    cy="22"
                    r={radius}
                    fill="none"
                    stroke={ringColor}
                    strokeWidth="4"
                    strokeLinecap="round"
                    strokeDasharray={circumference}
                    strokeDashoffset={dashOffset}
                  />
                </svg>
                <div className="text-left leading-tight pr-1">
                  <div className="font-mono font-black text-sm tabular-nums">
                    {formatCountdownMMSS(secondsLeft)}
                  </div>
                  <div className="text-[10px] text-slate-300">প্রতি ৬০ সে. আপডেট</div>
                </div>
              </div>
            </>
          )}
        </div>

        {/* Manual fallback code (last 6 chars) */}
        <div className="rounded-2xl bg-slate-950/80 border border-white/10 p-3 flex items-center justify-between gap-2 text-left">
          <div>
            <div className="text-[10px] text-slate-400">QR কাজ না করলে শেষ ৬ অক্ষর দিন</div>
            <div className="font-mono font-black text-lg tracking-[0.25em] text-amber-300">
              {fallbackCode}
            </div>
          </div>
          <button
            type="button"
            onClick={handleCopyFallback}
            className="px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-bold text-white inline-flex items-center gap-1.5 cursor-pointer"
          >
            {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
            <span>{copied ? 'কপি হয়েছে' : 'কপি'}</span>
          </button>
        </div>

        <div className="text-[11px] text-slate-400 flex items-center justify-center gap-1.5">
          <ShieldCheck className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
          <span>স্ক্রিনশট গ্রহণযোগ্য নয় — শুধু লাইভ QR দেখান</span>
        </div>
      </div>
    </div>
  );
};
