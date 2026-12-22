import React, { useCallback, useEffect, useRef, useState } from 'react';
import jsQR from 'jsqr';
import {
  AlertTriangle,
  Camera,
  CameraOff,
  CheckCircle2,
  Clock,
  Flashlight,
  FlashlightOff,
  Keyboard,
  Loader2,
  RefreshCw,
  ShieldAlert,
  Store,
  Ticket,
  WifiOff,
  X,
  XCircle
} from 'lucide-react';
import type { MerchantScanPreview } from '../../types/sponsorship';
import { formatReadableDateTime } from '../../utils/sponsorshipEngine';
import {
  playMerchantFailureFeedback,
  playMerchantSuccessFeedback
} from '../../utils/merchantFeedback';

interface MerchantScannerOverlayProps {
  initialMode: 'scan' | 'manual';
  businessName: string;
  isCampaignExpired: boolean;
  onRedeemed: () => void;
  onClose: () => void;
  getAuthHeaders?: () => Promise<Record<string, string>>;
}

type OverlayPhase = 'scan' | 'manual' | 'checking' | 'preview' | 'confirming' | 'success' | 'failure';

interface FailureState {
  errorCode: string;
  titleBn: string;
  messageBn: string;
  subDetail?: string;
  retryable?: boolean;
  tone: 'amber' | 'rose' | 'orange' | 'slate';
}

interface SuccessReceipt {
  code: string;
  fallbackCode: string;
  businessName: string;
  offerHeadline: string;
  discountBadge: string;
  memberFirstName: string;
  redeemedAt: string;
  verifiedByName: string;
  verifiedByRole: string;
  alreadyConfirmedByYou?: boolean;
}

function buildFailureView(errorCode: string, message: string, extra?: any): FailureState {
  switch (errorCode) {
    case 'ALREADY_REDEEMED':
      return {
        errorCode,
        titleBn: 'এই কুপনটি আগেই ব্যবহার হয়েছে',
        messageBn: message || 'এই কুপনটি আগেই ব্যবহার করা হয়েছে।',
        subDetail: extra?.redeemedAt ? `ব্যবহারের সময়: ${formatReadableDateTime(extra.redeemedAt)}` : undefined,
        tone: 'amber'
      };
    case 'QR_EXPIRED':
      return {
        errorCode,
        titleBn: 'QR-এর মেয়াদ শেষ',
        messageBn: 'এই QR-এর মেয়াদ শেষ, ক্রেতাকে নতুন QR দেখাতে বলুন',
        subDetail: 'নিরাপত্তার জন্য স্ক্রিনশট গ্রহণ করা হয় না। কুপনটি এখনো সক্রিয় আছে।',
        tone: 'orange'
      };
    case 'EXPIRED':
    case 'CAMPAIGN_EXPIRED':
      return {
        errorCode,
        titleBn: 'মেয়াদ শেষ',
        messageBn: message || 'কুপনটির মেয়াদ শেষ',
        subDetail: extra?.expiryDate ? `মেয়াদ ছিল: ${extra.expiryDate}` : undefined,
        tone: 'rose'
      };
    case 'WRONG_SHOP':
      return {
        errorCode,
        titleBn: 'অন্য দোকানের কুপন',
        messageBn: 'এই কুপনটি আপনার দোকানের নয় — অন্য স্পনসরের অফার।',
        tone: 'orange'
      };
    case 'QR_INVALID':
    case 'COUPON_NOT_FOUND':
    case 'INVALID_CODE':
      return {
        errorCode,
        titleBn: 'কুপনটি পাওয়া যায়নি',
        messageBn: message || 'কুপনটি পাওয়া যায়নি অথবা QR অবৈধ।',
        tone: 'rose'
      };
    default:
      return {
        errorCode: errorCode || 'NETWORK_ERROR',
        titleBn: 'নেটওয়ার্ক সমস্যা',
        messageBn: message || 'এই মুহূর্তে যাচাই করা যাচ্ছে না, আবার চেষ্টা করুন।',
        subDetail: 'পুনরায় চেষ্টা করলে নিরাপদে স্ট্যাটাস যাচাই হবে — ডাবল রিডিম হবে না।',
        retryable: true,
        tone: 'slate'
      };
  }
}

export const MerchantScannerOverlay: React.FC<MerchantScannerOverlayProps> = ({
  initialMode,
  businessName,
  isCampaignExpired,
  onRedeemed,
  onClose,
  getAuthHeaders
}) => {
  const [phase, setPhase] = useState<OverlayPhase>(isCampaignExpired ? 'failure' : initialMode);
  const [manualCode, setManualCode] = useState('');
  const [cameraError, setCameraError] = useState('');
  const [torchSupported, setTorchSupported] = useState(false);
  const [torchOn, setTorchOn] = useState(false);
  const [preview, setPreview] = useState<MerchantScanPreview | null>(null);
  const [receipt, setReceipt] = useState<SuccessReceipt | null>(null);
  const [failure, setFailure] = useState<FailureState | null>(
    isCampaignExpired
      ? {
          errorCode: 'CAMPAIGN_EXPIRED',
          titleBn: 'ক্যাম্পেইনের মেয়াদ শেষ',
          messageBn: 'ক্যাম্পেইনের মেয়াদ শেষ হয়েছে — স্ক্যানিং বন্ধ আছে।',
          subDetail: 'মালিক ড্যাশবোর্ড থেকে ক্যাম্পেইন নবায়ন করতে পারবেন।',
          tone: 'rose'
        }
      : null
  );
  const [lastPreviewToken, setLastPreviewToken] = useState('');

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);
  const scanLockedRef = useRef(false);

  const stopCamera = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setTorchOn(false);
    setTorchSupported(false);
  }, []);

  const submitScanPreview = useCallback(
    async (payload: { qrToken?: string; manualCode?: string }) => {
      stopCamera();
      setPhase('checking');
      try {
        const extraHeaders = getAuthHeaders ? await getAuthHeaders() : {};
        const resp = await fetch('/api/merchant/scan-preview', {
          method: 'POST',
          credentials: 'include',
          headers: {
            'Content-Type': 'application/json',
            'X-Requested-With': 'tut-merchant',
            ...extraHeaders
          },
          body: JSON.stringify(payload)
        });
        const data = await resp.json().catch(() => ({}));
        if (resp.ok && data?.success && data?.preview) {
          setPreview(data.preview as MerchantScanPreview);
          setLastPreviewToken(data.preview.previewToken);
          setPhase('preview');
        } else {
          playMerchantFailureFeedback();
          setFailure(buildFailureView(data?.errorCode || 'NETWORK_ERROR', data?.message || '', data));
          setPhase('failure');
        }
      } catch {
        playMerchantFailureFeedback();
        setFailure(buildFailureView('NETWORK_ERROR', 'ইন্টারনেট সংযোগ পরীক্ষা করে আবার চেষ্টা করুন।'));
        setPhase('failure');
      }
    },
    [stopCamera, getAuthHeaders]
  );

  // Start device camera + jsQR scan loop while in 'scan' phase
  useEffect(() => {
    if (phase !== 'scan' || isCampaignExpired) {
      stopCamera();
      return;
    }

    let cancelled = false;
    scanLockedRef.current = false;
    setCameraError('');

    const start = async () => {
      if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
        setCameraError('এই ব্রাউজারে ক্যামেরা সাপোর্ট করে না। নিচে কুপন কোড লিখে যাচাই করুন।');
        return;
      }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: 'environment' },
            width: { ideal: 1280 },
            height: { ideal: 720 }
          },
          audio: false
        });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;

        const videoTrack = stream.getVideoTracks()[0];
        const caps = videoTrack?.getCapabilities?.() as any;
        setTorchSupported(Boolean(caps?.torch));

        const video = videoRef.current;
        if (video) {
          video.srcObject = stream;
          video.setAttribute('playsinline', 'true');
          await video.play().catch(() => {});
        }

        const tick = () => {
          if (cancelled || scanLockedRef.current) return;
          const v = videoRef.current;
          const c = canvasRef.current;
          if (v && c && v.readyState >= 2 && v.videoWidth > 0 && v.videoHeight > 0) {
            const targetW = Math.min(640, v.videoWidth);
            const scale = targetW / v.videoWidth;
            const targetH = Math.round(v.videoHeight * scale);
            if (c.width !== targetW) c.width = targetW;
            if (c.height !== targetH) c.height = targetH;
            const ctx = c.getContext('2d', { willReadFrequently: true });
            if (ctx) {
              ctx.drawImage(v, 0, 0, targetW, targetH);
              const imgData = ctx.getImageData(0, 0, targetW, targetH);
              const decoded = jsQR(imgData.data, imgData.width, imgData.height, {
                inversionAttempts: 'attemptBoth'
              });
              if (decoded?.data) {
                scanLockedRef.current = true;
                void submitScanPreview({ qrToken: decoded.data.trim() });
                return;
              }
            }
          }
          rafRef.current = requestAnimationFrame(tick);
        };
        rafRef.current = requestAnimationFrame(tick);
      } catch (err: any) {
        if (cancelled) return;
        const name = String(err?.name || '');
        if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
          setCameraError(
            'ক্যামেরার অনুমতি বন্ধ আছে। ব্রাউজার সেটিংস থেকে Camera Allow করুন অথবা নিচে কুপনের শেষ ৬ অক্ষর লিখে যাচাই করুন।'
          );
        } else {
          setCameraError(
            'ক্যামেরা চালু করা যায়নি। নিচে কুপন কোড বা শেষ ৬ অক্ষর লিখে যাচাই করুন।'
          );
        }
      }
    };

    void start();
    return () => {
      cancelled = true;
      stopCamera();
    };
  }, [phase, isCampaignExpired, stopCamera, submitScanPreview]);

  const toggleTorch = async () => {
    const track = streamRef.current?.getVideoTracks()[0];
    if (!track) return;
    try {
      const next = !torchOn;
      await track.applyConstraints({ advanced: [{ torch: next } as any] });
      setTorchOn(next);
    } catch {
      setTorchSupported(false);
    }
  };

  const handleConfirmRedeem = async (tokenOverride?: string) => {
    const tok = tokenOverride || preview?.previewToken || lastPreviewToken;
    if (!tok) return;
    setPhase('confirming');
    try {
      const extraHeaders = getAuthHeaders ? await getAuthHeaders() : {};
      const resp = await fetch('/api/merchant/confirm-redeem', {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'tut-merchant',
          ...extraHeaders
        },
        body: JSON.stringify({ previewToken: tok })
      });
      const data = await resp.json().catch(() => ({}));
      if (resp.ok && data?.success && data?.receipt) {
        playMerchantSuccessFeedback();
        setReceipt(data.receipt as SuccessReceipt);
        setPhase('success');
        onRedeemed();
      } else {
        playMerchantFailureFeedback();
        setFailure(buildFailureView(data?.errorCode || 'NETWORK_ERROR', data?.message || '', data));
        setPhase('failure');
      }
    } catch {
      playMerchantFailureFeedback();
      setFailure(
        buildFailureView(
          'NETWORK_ERROR',
          'নেটওয়ার্ক সমস্যা হয়েছে। আবার চেষ্টা করলে নিরাপদে স্ট্যাটাস যাচাই হবে।'
        )
      );
      setPhase('failure');
    }
  };

  const handleManualSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = manualCode.trim().toUpperCase();
    if (!cleaned) return;
    void submitScanPreview({ manualCode: cleaned });
  };

  const resetToScanNext = (mode: 'scan' | 'manual' = 'scan') => {
    setPreview(null);
    setReceipt(null);
    setFailure(null);
    setManualCode('');
    setLastPreviewToken('');
    setPhase(mode);
  };

  // Full-screen SUCCESS screen (Visual 2)
  if (phase === 'success' && receipt) {
    return (
      <div className="fixed inset-0 z-50 bg-gradient-to-b from-emerald-950 via-[#042318] to-[#041410] text-white flex flex-col items-center justify-between p-6">
        <div className="w-full max-w-md flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-full bg-white/10 text-emerald-100 hover:bg-white/20 cursor-pointer"
            aria-label="Close"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="w-full max-w-md text-center space-y-5">
          <div className="w-24 h-24 mx-auto rounded-full bg-emerald-500/20 border-2 border-emerald-400 flex items-center justify-center shadow-[0_0_50px_rgba(16,185,129,0.45)]">
            <CheckCircle2 className="w-14 h-14 text-emerald-400" />
          </div>

          <div className="space-y-1">
            <h1 className="text-2xl sm:text-3xl font-black text-emerald-300">
              কুপন সফলভাবে যাচাই হয়েছে!
            </h1>
            <p className="text-sm text-emerald-100/80">
              {receipt.alreadyConfirmedByYou
                ? 'এই রিডিমটি আগেই আপনার সেশনে নিশ্চিত হয়েছে।'
                : 'ক্রেতাকে এখন ছাড়টি প্রদান করতে পারেন।'}
            </p>
          </div>

          <div className="rounded-3xl bg-[#071A15]/90 border border-emerald-400/35 p-5 text-left space-y-3 shadow-2xl">
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="text-xs text-emerald-300 font-bold">{receipt.businessName}</div>
                <div className="text-base font-black text-white mt-0.5">{receipt.offerHeadline}</div>
              </div>
              <span className="shrink-0 px-3 py-1 rounded-xl bg-amber-400 text-slate-950 font-black text-xs">
                {receipt.discountBadge}
              </span>
            </div>

            <div className="grid grid-cols-2 gap-2.5 pt-3 border-t border-emerald-400/20 text-xs">
              <div>
                <div className="text-emerald-200/60 text-[11px]">কুপন কোড</div>
                <div className="font-mono font-black text-amber-300">{receipt.code}</div>
              </div>
              <div>
                <div className="text-emerald-200/60 text-[11px]">ক্রেতা</div>
                <div className="font-bold text-white">{receipt.memberFirstName}</div>
              </div>
              <div>
                <div className="text-emerald-200/60 text-[11px]">সময়</div>
                <div className="font-mono text-[11px] text-emerald-100">
                  {formatReadableDateTime(receipt.redeemedAt)}
                </div>
              </div>
              <div>
                <div className="text-emerald-200/60 text-[11px]">যাচাইকারী</div>
                <div className="font-bold text-emerald-200">{receipt.verifiedByName}</div>
              </div>
            </div>
          </div>
        </div>

        <div className="w-full max-w-md space-y-2.5">
          <button
            type="button"
            onClick={() => resetToScanNext('scan')}
            className="w-full py-4 rounded-2xl bg-gradient-to-r from-amber-400 to-amber-500 hover:from-amber-300 hover:to-amber-400 text-slate-950 font-black text-base cursor-pointer shadow-xl"
          >
            পরের কুপন স্ক্যান করুন
          </button>
          <button
            type="button"
            onClick={onClose}
            className="w-full py-3.5 rounded-2xl bg-white/10 hover:bg-white/15 border border-white/15 text-white font-bold text-sm cursor-pointer"
          >
            বন্ধ করুন
          </button>
        </div>
      </div>
    );
  }

  // Full-screen FAILURE screens (distinct colors per reason)
  if (phase === 'failure' && failure) {
    const toneBg =
      failure.tone === 'amber'
        ? 'from-amber-950 via-[#1E1305] to-[#0E0A04] border-amber-400/40'
        : failure.tone === 'orange'
        ? 'from-orange-950 via-[#220E05] to-[#0E0704] border-orange-400/40'
        : failure.tone === 'slate'
        ? 'from-slate-900 via-[#0C1224] to-[#060912] border-slate-400/40'
        : 'from-rose-950 via-[#230812] to-[#110409] border-rose-400/40';
    const Icon =
      failure.errorCode === 'NETWORK_ERROR'
        ? WifiOff
        : failure.errorCode === 'WRONG_SHOP'
        ? Store
        : failure.errorCode === 'QR_EXPIRED'
        ? Clock
        : failure.errorCode === 'ALREADY_REDEEMED'
        ? AlertTriangle
        : XCircle;
    const iconColor =
      failure.tone === 'amber'
        ? 'text-amber-400'
        : failure.tone === 'orange'
        ? 'text-orange-400'
        : failure.tone === 'slate'
        ? 'text-sky-300'
        : 'text-rose-400';

    return (
      <div className={`fixed inset-0 z-50 bg-gradient-to-b ${toneBg} text-white flex flex-col items-center justify-between p-6`}>
        <div className="w-full max-w-md flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-full bg-white/10 text-white hover:bg-white/20 cursor-pointer"
            aria-label="Close"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="w-full max-w-md text-center space-y-4">
          <div className="w-24 h-24 mx-auto rounded-full bg-white/10 border-2 border-white/25 flex items-center justify-center">
            <Icon className={`w-13 h-13 ${iconColor}`} />
          </div>
          <h1 className="text-2xl font-black text-white">{failure.titleBn}</h1>
          <p className="text-base font-bold text-slate-100 leading-relaxed">{failure.messageBn}</p>
          {failure.subDetail && (
            <div className="inline-block rounded-2xl bg-black/35 border border-white/15 px-4 py-2.5 text-xs text-slate-200 font-mono">
              {failure.subDetail}
            </div>
          )}
        </div>

        <div className="w-full max-w-md space-y-2.5">
          {failure.retryable && lastPreviewToken && (
            <button
              type="button"
              onClick={() => void handleConfirmRedeem(lastPreviewToken)}
              className="w-full py-3.5 rounded-2xl bg-sky-500 hover:bg-sky-400 text-slate-950 font-black text-sm cursor-pointer inline-flex items-center justify-center gap-2"
            >
              <RefreshCw className="w-4 h-4" /> আবার চেষ্টা করুন (নিরাপদ)
            </button>
          )}
          {!isCampaignExpired && (
            <>
              <button
                type="button"
                onClick={() => resetToScanNext('scan')}
                className="w-full py-4 rounded-2xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-black text-base cursor-pointer"
              >
                আবার স্ক্যান করুন
              </button>
              <button
                type="button"
                onClick={() => resetToScanNext('manual')}
                className="w-full py-3 rounded-2xl bg-white/10 border border-white/15 text-white font-bold text-xs cursor-pointer"
              >
                কোড লিখে যাচাই করুন
              </button>
            </>
          )}
          <button
            type="button"
            onClick={onClose}
            className="w-full py-3 rounded-2xl bg-black/30 text-slate-200 font-bold text-xs cursor-pointer"
          >
            হোমে ফিরে যান
          </button>
        </div>
      </div>
    );
  }

  // Preview confirmation sheet (does NOT consume coupon until user taps নিশ্চিত করুন)
  if ((phase === 'preview' || phase === 'confirming') && preview) {
    return (
      <div className="fixed inset-0 z-50 bg-[#060C1D]/95 backdrop-blur-md text-white flex flex-col items-center justify-center p-5">
        <div className="w-full max-w-md rounded-3xl bg-[#0B1430] border border-amber-500/40 p-6 space-y-5 shadow-2xl">
          <div className="flex items-start justify-between gap-3">
            <div>
              <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-emerald-300 bg-emerald-500/15 border border-emerald-500/35 px-2.5 py-0.5 rounded-lg">
                <ShieldAlert className="w-3.5 h-3.5" /> যাচাইয়ের জন্য প্রস্তুত
              </span>
              <h2 className="text-xl font-black text-white mt-2">{preview.offerHeadline}</h2>
              <p className="text-xs text-slate-400">{preview.businessName}</p>
            </div>
            <span className="shrink-0 px-3 py-1.5 rounded-xl bg-amber-400 text-slate-950 font-black text-sm">
              {preview.discountBadge}
            </span>
          </div>

          <div className="rounded-2xl bg-slate-950/75 border border-white/10 p-4 space-y-2.5 text-sm">
            <div className="flex justify-between">
              <span className="text-slate-400">ক্রেতার নাম</span>
              <span className="font-black text-white">{preview.memberFirstName}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-400">কুপন কোড</span>
              <span className="font-mono font-bold text-amber-300">{preview.code}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-400">মেয়াদ শেষ</span>
              <span className="font-mono text-slate-200">{preview.expiryDate}</span>
            </div>
          </div>

          <p className="text-[11px] text-center text-slate-400">
            নিশ্চিত না করা পর্যন্ত কুপনটি ব্যবহৃত হিসেবে গণ্য হবে না।
          </p>

          <div className="space-y-2.5">
            <button
              type="button"
              disabled={phase === 'confirming'}
              onClick={() => void handleConfirmRedeem()}
              className="w-full py-4 rounded-2xl bg-gradient-to-r from-emerald-500 to-emerald-400 hover:from-emerald-400 hover:to-emerald-300 text-slate-950 font-black text-base cursor-pointer flex items-center justify-center gap-2 disabled:opacity-60 shadow-lg"
            >
              {phase === 'confirming' ? (
                <>
                  <Loader2 className="w-5 h-5 animate-spin" /> নিশ্চিত হচ্ছে...
                </>
              ) : (
                <>
                  <CheckCircle2 className="w-5 h-5" /> নিশ্চিত করুন
                </>
              )}
            </button>

            <button
              type="button"
              disabled={phase === 'confirming'}
              onClick={() => resetToScanNext('scan')}
              className="w-full py-3 rounded-2xl bg-slate-800 hover:bg-slate-700 text-slate-200 font-bold text-xs cursor-pointer"
            >
              বাতিল করুন
            </button>
          </div>
        </div>
      </div>
    );
  }

  // Checking loader
  if (phase === 'checking') {
    return (
      <div className="fixed inset-0 z-50 bg-[#060C1D]/95 backdrop-blur-md text-white flex flex-col items-center justify-center gap-4 p-6">
        <Loader2 className="w-12 h-12 animate-spin text-amber-400" />
        <div className="text-lg font-black">কুপন যাচাই হচ্ছে...</div>
        <div className="text-xs text-slate-400">দয়া করে ১ সেকেন্ড অপেক্ষা করুন</div>
      </div>
    );
  }

  // Main SCAN or MANUAL view (manual fallback always accessible!)
  return (
    <div className="fixed inset-0 z-50 bg-[#050A18] text-white flex flex-col">
      {/* Header */}
      <div className="px-4 py-3.5 bg-[#070E24] border-b border-white/10 flex items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="text-sm font-black text-amber-400 truncate">{businessName}</div>
          <div className="text-[11px] text-slate-400">
            {phase === 'scan' ? 'ক্রেতার লাইভ QR ক্যামেরার সামনে ধরুন' : 'শেষ ৬ অক্ষর বা পুরো কোড লিখুন'}
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {phase === 'scan' && torchSupported && (
            <button
              type="button"
              onClick={() => void toggleTorch()}
              className={`p-2 rounded-xl border cursor-pointer ${
                torchOn
                  ? 'bg-amber-400 text-slate-950 border-amber-400'
                  : 'bg-slate-900 text-amber-300 border-white/15'
              }`}
              title="Torch"
            >
              {torchOn ? <FlashlightOff className="w-4 h-4" /> : <Flashlight className="w-4 h-4" />}
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl bg-slate-900 border border-white/15 text-slate-200 hover:text-white cursor-pointer"
            aria-label="Close scanner"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Mode Switch */}
      <div className="px-4 pt-3 flex gap-2">
        <button
          type="button"
          onClick={() => setPhase('scan')}
          className={`flex-1 py-2.5 rounded-xl text-xs font-black inline-flex items-center justify-center gap-1.5 cursor-pointer border ${
            phase === 'scan'
              ? 'bg-amber-400 text-slate-950 border-amber-400'
              : 'bg-slate-900 text-slate-300 border-white/10'
          }`}
        >
          <Camera className="w-4 h-4" /> QR স্ক্যান
        </button>
        <button
          type="button"
          onClick={() => setPhase('manual')}
          className={`flex-1 py-2.5 rounded-xl text-xs font-black inline-flex items-center justify-center gap-1.5 cursor-pointer border ${
            phase === 'manual'
              ? 'bg-amber-400 text-slate-950 border-amber-400'
              : 'bg-slate-900 text-slate-300 border-white/10'
          }`}
        >
          <Keyboard className="w-4 h-4" /> কোড লিখুন
        </button>
      </div>

      {/* Body */}
      <div className="flex-1 overflow-y-auto flex flex-col justify-between p-4 gap-4">
        {phase === 'scan' ? (
          <div className="flex-1 flex flex-col items-center justify-center gap-3">
            {cameraError ? (
              <div className="w-full max-w-md rounded-3xl bg-[#0B1430] border border-amber-500/35 p-6 text-center space-y-3">
                <CameraOff className="w-12 h-12 text-amber-400 mx-auto" />
                <div className="text-base font-black text-white">ক্যামেরা চালু করা যায়নি</div>
                <p className="text-xs text-slate-300 leading-relaxed">{cameraError}</p>
                <div className="rounded-xl bg-slate-950/70 border border-white/10 p-3 text-[11px] text-slate-400 text-left space-y-1">
                  <div>১. ব্রাউজারের ঠিকানা বারের Lock/Settings আইকনে চাপুন</div>
                  <div>২. Camera → Allow করুন ও পেজ রিলোড দিন</div>
                  <div>৩. অথবা নিচের বক্সে কুপনের শেষ ৬ অক্ষর লিখুন</div>
                </div>
              </div>
            ) : (
              <div className="relative w-full max-w-sm aspect-square rounded-3xl overflow-hidden bg-black border-2 border-amber-400/50 shadow-2xl">
                <video
                  ref={videoRef}
                  muted
                  playsInline
                  className="w-full h-full object-cover"
                />
                <canvas ref={canvasRef} className="hidden" />
                {/* Framing corners */}
                <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                  <div className="w-56 h-56 rounded-2xl border-2 border-amber-400 shadow-[0_0_0_9999px_rgba(0,0,0,0.45)] relative">
                    <div className="absolute inset-x-4 top-1/2 h-0.5 bg-amber-400/80 animate-pulse" />
                  </div>
                </div>
                <div className="absolute bottom-3 inset-x-3 text-center">
                  <span className="inline-block px-3 py-1 rounded-full bg-black/70 text-[11px] font-bold text-amber-300">
                    স্ক্যান হচ্ছে... PIN লাগবে না
                  </span>
                </div>
              </div>
            )}
          </div>
        ) : (
          <div className="flex-1 flex items-center justify-center">
            <div className="w-full max-w-sm rounded-3xl bg-[#0B1430] border border-white/10 p-6 space-y-4">
              <div className="text-center space-y-1">
                <Ticket className="w-10 h-10 text-amber-400 mx-auto" />
                <h2 className="text-lg font-black text-white">ম্যানুয়াল কোড যাচাই</h2>
                <p className="text-xs text-slate-400">
                  ক্রেতার QR-এর নিচে থাকা শেষ ৬ অক্ষর অথবা পুরো কুপন কোড লিখুন। কোনো PIN লাগবে না।
                </p>
              </div>
            </div>
          </div>
        )}

        {/* Always-visible manual fallback form */}
        <form
          onSubmit={handleManualSubmit}
          className="w-full max-w-md mx-auto rounded-2xl bg-[#0B1430] border border-white/15 p-3.5 space-y-2.5"
        >
          <div className="text-[11px] font-bold text-slate-300">
            ম্যানুয়াল কোড / শেষ ৬ অক্ষর (PIN লাগবে না)
          </div>
          <div className="flex gap-2">
            <input
              value={manualCode}
              onChange={(e) => setManualCode(e.target.value.toUpperCase())}
              placeholder="যেমন: AB12CD"
              autoComplete="off"
              className="flex-1 rounded-xl bg-slate-950 border border-white/15 px-3.5 py-2.5 text-sm font-mono uppercase tracking-wider text-white focus:outline-none focus:border-amber-400"
            />
            <button
              type="submit"
              disabled={!manualCode.trim()}
              className="px-4 py-2.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-black text-xs disabled:opacity-45 cursor-pointer shrink-0"
            >
              যাচাই
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
