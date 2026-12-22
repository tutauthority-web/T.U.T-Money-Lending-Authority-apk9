import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Check,
  CheckCircle2,
  Copy,
  Megaphone,
  MessageCircle,
  ShieldCheck,
  Sparkles,
  Upload,
  Users,
  AlertCircle,
  Loader2
} from 'lucide-react';
import { db } from '../../firebase';
import {
  loadSponsorshipConfig,
  submitSponsorApplication
} from '../../services/sponsorshipService';
import {
  DEFAULT_SPONSORSHIP_CONFIG,
  SPONSOR_CATEGORIES,
  SPONSOR_CATEGORY_LABELS_BN,
  SPONSOR_PACKAGE_ORDER,
  normalizeBangladeshWhatsapp,
  resolveEffectivePackagePrice
} from '../../utils/sponsorshipEngine';
import type {
  SponsorCategory,
  SponsorPackageId,
  SponsorPaymentMethod,
  SponsorshipConfigDoc
} from '../../types/sponsorship';
import {
  buildAdvertiseShareMessage,
  buildAdvertiseUrl
} from '../../utils/sponsorshipShare';
import { ShareActionsBar } from './ShareActionsBar';

async function compressLogoToDataUrl(file: File, maxDim: number = 320): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (ev) => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        let w = img.width;
        let h = img.height;
        if (w > h && w > maxDim) {
          h = Math.round((h * maxDim) / w);
          w = maxDim;
        } else if (h >= w && h > maxDim) {
          w = Math.round((w * maxDim) / h);
          h = maxDim;
        }
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Image processing unavailable'));
          return;
        }
        ctx.drawImage(img, 0, 0, w, h);
        resolve(canvas.toDataURL('image/jpeg', 0.82));
      };
      img.onerror = () => reject(new Error('ছবিটি পড়া যায়নি'));
      img.src = String(ev.target?.result || '');
    };
    reader.onerror = () => reject(new Error('ফাইলটি পড়া যায়নি'));
    reader.readAsDataURL(file);
  });
}

export const AdvertisePage: React.FC = () => {
  const [config, setConfig] = useState<SponsorshipConfigDoc>(DEFAULT_SPONSORSHIP_CONFIG);
  const [loadingConfig, setLoadingConfig] = useState(true);

  const [selectedPackage, setSelectedPackage] = useState<SponsorPackageId>('banner');
  const [businessName, setBusinessName] = useState('');
  const [category, setCategory] = useState<SponsorCategory>('Coaching');
  const [ownerName, setOwnerName] = useState('');
  const [whatsappNumber, setWhatsappNumber] = useState('');
  const [offerHeadline, setOfferHeadline] = useState('');
  const [offerTerms, setOfferTerms] = useState('');
  const [discountBadge, setDiscountBadge] = useState('');
  const [targetUrl, setTargetUrl] = useState('');
  const [logoUrl, setLogoUrl] = useState('');
  const [bannerUrl, setBannerUrl] = useState('');

  const [paymentMethod, setPaymentMethod] = useState<SponsorPaymentMethod>('bKash');
  const [senderNumber, setSenderNumber] = useState('');
  const [trxId, setTrxId] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [submittedResult, setSubmittedResult] = useState<{
    applicationId: string;
    expectedAmount: number;
    isFoundingPrice: boolean;
  } | null>(null);
  const [copiedKey, setCopiedKey] = useState('');
  const [renewFromCampaignId, setRenewFromCampaignId] = useState('');
  const [renewBannerName, setRenewBannerName] = useState('');

  const logoInputRef = useRef<HTMLInputElement | null>(null);
  const bannerInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    document.title = 'T.U.T. স্পনসরশিপ ও বিজ্ঞাপন | Advertise With Us';
    let mounted = true;
    loadSponsorshipConfig(db)
      .then((loaded) => {
        if (mounted) setConfig(loaded);
      })
      .finally(() => {
        if (mounted) setLoadingConfig(false);
      });
    return () => {
      mounted = false;
    };
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const renewRef = (params.get('renew') || '').trim();
    if (!renewRef) return;

    let mounted = true;
    fetch(`/api/sponsorship/renew-info?ref=${encodeURIComponent(renewRef)}`)
      .then(async (resp) => {
        const data = await resp.json().catch(() => ({}));
        if (!mounted || !resp.ok || !data?.success || !data?.prefill) return;
        const p = data.prefill;
        setRenewFromCampaignId(String(p.previousCampaignId || ''));
        setRenewBannerName(String(p.businessName || ''));
        if (p.businessName) setBusinessName(String(p.businessName));
        if (p.category && SPONSOR_CATEGORIES.includes(p.category as SponsorCategory)) {
          setCategory(p.category as SponsorCategory);
        }
        if (p.offerHeadline) setOfferHeadline(String(p.offerHeadline));
        if (p.offerTerms) setOfferTerms(String(p.offerTerms));
        if (p.discountBadge) setDiscountBadge(String(p.discountBadge));
        if (p.logoUrl) setLogoUrl(String(p.logoUrl));
        if (p.imageUrl) setBannerUrl(String(p.imageUrl));
        if (p.targetUrl) setTargetUrl(String(p.targetUrl));
        if (p.packageId && SPONSOR_PACKAGE_ORDER.includes(p.packageId as SponsorPackageId)) {
          setSelectedPackage(p.packageId as SponsorPackageId);
        }
      })
      .catch(() => {
        // Non-blocking: user can still apply manually
      });
    return () => {
      mounted = false;
    };
  }, []);

  const effectiveSelected = useMemo(
    () => resolveEffectivePackagePrice(selectedPackage, config),
    [selectedPackage, config]
  );

  const remainingFounding = Math.max(0, config.foundingLimit - config.foundingUsedCount);
  const receivingNumber = paymentMethod === 'bKash' ? config.bkashNumber : config.nagadNumber;
  const whatsappHref = config.whatsappNumber
    ? `https://wa.me/${normalizeBangladeshWhatsapp(config.whatsappNumber)}?text=${encodeURIComponent(
        `আসসালামু আলাইকুম, আমি T.U.T. স্পনসরশিপ (${config.packages[selectedPackage].nameEn} - ৳${effectiveSelected.activePrice}) সম্পর্কে জানতে চাই।`
      )}`
    : '';

  const copyNumber = (num: string, key: string) => {
    try {
      navigator.clipboard?.writeText(num);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(''), 1800);
    } catch {
      // ignore
    }
  };

  const handleLogoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrorMsg('');
    try {
      const dataUrl = await compressLogoToDataUrl(file, 260);
      setLogoUrl(dataUrl);
    } catch (err: any) {
      setErrorMsg(err?.message || 'লোগো আপলোড করা যায়নি।');
    }
  };

  const handleBannerUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrorMsg('');
    try {
      const dataUrl = await compressLogoToDataUrl(file, 960);
      setBannerUrl(dataUrl);
    } catch (err: any) {
      setErrorMsg(err?.message || 'ব্যানার ছবি আপলোড করা যায়নি।');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setSubmitting(true);
    try {
      const res = await submitSponsorApplication(db, {
        businessName,
        category,
        ownerName,
        whatsappNumber,
        offerHeadline,
        offerTerms,
        discountBadge,
        logoUrl,
        imageUrl: bannerUrl,
        targetUrl,
        packageId: selectedPackage,
        paymentMethod,
        senderNumber,
        trxId,
        ...(renewFromCampaignId ? { renewFromCampaignId } : {})
      });
      setSubmittedResult(res);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (err: any) {
      setErrorMsg(err?.message || 'আবেদন জমা দেওয়া যায়নি। অনুগ্রহ করে আবার চেষ্টা করুন।');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#060C1D] text-slate-100 font-sans">
      {/* Top bar */}
      <header className="sticky top-0 z-30 bg-[#070E24]/95 backdrop-blur-md border-b border-amber-500/20">
        <div className="max-w-5xl mx-auto px-4 py-3.5 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <a
              href="/"
              className="p-2 rounded-xl bg-slate-900/80 border border-white/10 text-slate-300 hover:text-white transition-colors"
              title="Back to App"
            >
              <ArrowLeft className="w-4 h-4" />
            </a>
            <div className="min-w-0">
              <div className="text-sm font-black tracking-wide text-amber-400">
                T.U.T. স্পনসরশিপ
              </div>
              <div className="text-[11px] text-slate-400 truncate">
                Trust · Unity · Technology
              </div>
            </div>
          </div>

          <a
            href="/verify-coupon"
            className="shrink-0 px-3 py-1.5 rounded-xl bg-amber-500/15 border border-amber-500/35 text-amber-300 text-xs font-bold hover:bg-amber-500/25 transition-colors"
          >
            কুপন যাচাই করুন
          </a>
        </div>
      </header>

      <main className="max-w-5xl mx-auto px-4 py-8 space-y-8">
        {submittedResult ? (
          <section className="max-w-xl mx-auto rounded-3xl bg-[#0B1430] border border-emerald-500/35 p-8 text-center space-y-5 shadow-2xl">
            <div className="w-16 h-16 mx-auto rounded-full bg-emerald-500/15 border border-emerald-500/40 flex items-center justify-center text-emerald-400">
              <CheckCircle2 className="w-8 h-8" />
            </div>
            <div className="space-y-2">
              <h1 className="text-xl sm:text-2xl font-black text-white">
                আবেদন পেয়েছি, যাচাই করে WhatsApp-এ জানানো হবে।
              </h1>
              <p className="text-sm text-slate-300">
                অনুমোদনের পর আপনার ক্যাম্পেইন Deals পেজে লাইভ হবে এবং কুপন যাচাইয়ের জন্য একটি ৪-ডিজিট PIN WhatsApp-এ পাঠানো হবে।
              </p>
            </div>
            <div className="rounded-2xl bg-slate-950/70 border border-white/10 p-4 text-xs space-y-1.5 text-left">
              <div className="flex justify-between">
                <span className="text-slate-400">আবেদন আইডি</span>
                <span className="font-mono font-bold text-amber-300">{submittedResult.applicationId}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400">প্যাকেজ মূল্য</span>
                <span className="font-mono font-bold text-white">
                  ৳{submittedResult.expectedAmount}
                  {submittedResult.isFoundingPrice ? ' (Founding Offer)' : ''}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400">অবস্থা</span>
                <span className="font-bold text-amber-400">যাচাইয়ের অপেক্ষায়</span>
              </div>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
              <button
                type="button"
                onClick={() => {
                  setSubmittedResult(null);
                  setBusinessName('');
                  setOfferHeadline('');
                  setOfferTerms('');
                  setDiscountBadge('');
                  setTrxId('');
                  setSenderNumber('');
                  setLogoUrl('');
                  setBannerUrl('');
                }}
                className="px-5 py-2.5 rounded-xl bg-amber-500 text-slate-950 font-black text-xs hover:bg-amber-400 cursor-pointer"
              >
                আরেকটি আবেদন করুন
              </button>
              <a
                href="/"
                className="px-5 py-2.5 rounded-xl bg-slate-800 text-white font-bold text-xs hover:bg-slate-700"
              >
                অ্যাপে ফিরে যান
              </a>
            </div>
          </section>
        ) : (
          <>
            {/* Hero Intro */}
            <section className="rounded-3xl bg-gradient-to-br from-[#0F1E46] via-[#0A132D] to-[#081026] border border-amber-500/25 p-6 sm:p-8 shadow-2xl space-y-4">
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-amber-500/15 border border-amber-500/35 text-amber-300 text-xs font-bold">
                <Megaphone className="w-3.5 h-3.5" />
                {remainingFounding > 0
                  ? `Founding Sponsor Offer — বাকি মাত্র ${remainingFounding}টি স্লট`
                  : 'অফিশিয়াল স্পনসরশিপ প্যাকেজ'}
              </div>
              <h1 className="text-2xl sm:text-3xl font-black text-white leading-tight">
                T.U.T. শিক্ষার্থী সদস্যদের কাছে আপনার ব্যবসার বিজ্ঞাপন দিন
              </h1>
              <p className="text-sm sm:text-base text-slate-300 max-w-2xl leading-relaxed">
                {config.studentReachLabel}। কোচিং, বই, খাবার, মোবাইল বা অনলাইন শপ — আপনার হালাল ও বৈধ অফার সরাসরি সদস্যদের Deals পেজে প্রকাশ করুন এবং কুপন যাচাইয়ের মাধ্যমে আসল কাস্টমার ট্র্যাক করুন।
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2">
                <div className="rounded-2xl bg-slate-950/60 border border-white/10 p-3.5 flex items-center gap-3">
                  <Users className="w-5 h-5 text-amber-400 shrink-0" />
                  <div className="text-xs">
                    <div className="font-bold text-white">যাচাইকৃত শিক্ষার্থী</div>
                    <div className="text-slate-400">সক্রিয় T.U.T. সদস্যবৃন্দ</div>
                  </div>
                </div>
                <div className="rounded-2xl bg-slate-950/60 border border-white/10 p-3.5 flex items-center gap-3">
                  <ShieldCheck className="w-5 h-5 text-emerald-400 shrink-0" />
                  <div className="text-xs">
                    <div className="font-bold text-white">১০০% হালাল নীতি</div>
                    <div className="text-slate-400">অ্যাডমিন যাচাই করে প্রকাশ</div>
                  </div>
                </div>
                <div className="rounded-2xl bg-slate-950/60 border border-white/10 p-3.5 flex items-center gap-3">
                  <Sparkles className="w-5 h-5 text-amber-400 shrink-0" />
                  <div className="text-xs">
                    <div className="font-bold text-white">সত্য হিসাব</div>
                    <div className="text-slate-400">ভিউ, ক্লেইম ও PIN রিডিম</div>
                  </div>
                </div>
              </div>
              <div className="pt-2 border-t border-white/10 flex flex-wrap items-center justify-between gap-3">
                <span className="text-xs text-slate-300 font-semibold">
                  এই বিজ্ঞাপন পেজটি পরিচিত ব্যবসায়ীদের সাথে শেয়ার করুন:
                </span>
                <ShareActionsBar
                  title="T.U.T. স্পনসরশিপ ও বিজ্ঞাপন"
                  url={buildAdvertiseUrl()}
                  message={buildAdvertiseShareMessage(buildAdvertiseUrl())}
                  compact
                  nativeLabel="শেয়ার করুন"
                />
              </div>
            </section>

            {/* 3 Package Cards */}
            <section className="space-y-4">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-lg font-black text-white">প্যাকেজ নির্বাচন করুন</h2>
                {loadingConfig && (
                  <span className="text-xs text-slate-400 inline-flex items-center gap-1.5">
                    <Loader2 className="w-3.5 h-3.5 animate-spin" /> লোড হচ্ছে...
                  </span>
                )}
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                {SPONSOR_PACKAGE_ORDER.map((pkgId) => {
                  const pkg = config.packages[pkgId];
                  const eff = resolveEffectivePackagePrice(pkgId, config);
                  const active = selectedPackage === pkgId;
                  return (
                    <button
                      key={pkgId}
                      type="button"
                      onClick={() => setSelectedPackage(pkgId)}
                      className={`text-left rounded-2xl p-5 border transition-all cursor-pointer flex flex-col justify-between gap-4 ${
                        active
                          ? 'bg-[#12204B] border-amber-400 shadow-lg shadow-amber-500/15'
                          : 'bg-[#0B1430] border-white/10 hover:border-amber-500/40'
                      }`}
                    >
                      <div className="space-y-3">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-black uppercase tracking-wider text-amber-400">
                            {pkg.nameEn}
                          </span>
                          <span className="text-[11px] font-mono px-2 py-0.5 rounded-lg bg-slate-950/70 text-slate-300 border border-white/10">
                            {pkg.durationDays} দিন
                          </span>
                        </div>
                        <div>
                          <div className="text-base font-black text-white">{pkg.nameBn}</div>
                          <p className="text-xs text-slate-400 mt-0.5">{pkg.subtitleBn}</p>
                        </div>

                        <div className="flex items-baseline gap-2 pt-1">
                          <span className="text-3xl font-black font-mono text-white">
                            ৳{eff.activePrice}
                          </span>
                          {eff.isFoundingActive && (
                            <span className="text-sm font-mono line-through text-slate-500">
                              ৳{eff.regularPrice}
                            </span>
                          )}
                        </div>
                        {eff.isFoundingActive && (
                          <div className="text-[11px] font-bold text-emerald-400">
                            Founding Sponsor Offer (প্রথম {config.foundingLimit} জন)
                          </div>
                        )}

                        <ul className="space-y-1.5 pt-2 border-t border-white/10">
                          {pkg.featuresBn.map((feat, idx) => (
                            <li key={idx} className="text-xs text-slate-300 flex items-start gap-2">
                              <Check className="w-3.5 h-3.5 text-amber-400 shrink-0 mt-0.5" />
                              <span>{feat}</span>
                            </li>
                          ))}
                        </ul>
                      </div>

                      <div
                        className={`w-full py-2 rounded-xl text-center text-xs font-black ${
                          active
                            ? 'bg-amber-400 text-slate-950'
                            : 'bg-slate-800/80 text-slate-200 border border-white/10'
                        }`}
                      >
                        {active ? 'নির্বাচিত প্যাকেজ' : 'এই প্যাকেজ নিন'}
                      </div>
                    </button>
                  );
                })}
              </div>
            </section>

            {/* Application Form */}
            <form
              onSubmit={handleSubmit}
              className="rounded-3xl bg-[#0B1430] border border-white/10 p-6 sm:p-8 space-y-6 shadow-2xl"
            >
              <h2 className="text-lg font-black text-white">বিজ্ঞাপনের তথ্য দিন</h2>

              {renewFromCampaignId && (
                <div className="rounded-2xl bg-amber-500/12 border border-amber-400/40 p-3.5 text-xs text-amber-200 flex items-start gap-2.5">
                  <Sparkles className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                  <div className="space-y-0.5">
                    <div className="font-black text-amber-300">
                      নবায়ন মোড চালু {renewBannerName ? `— ${renewBannerName}` : ''}
                    </div>
                    <p className="text-[11px] text-amber-100/90">
                      আগের ক্যাম্পেইনের তথ্য স্বয়ংক্রিয়ভাবে বসানো হয়েছে। মালিকের নাম, WhatsApp নম্বর ও নতুন পেমেন্ট TrxID দিয়ে জমা দিন।
                    </p>
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <label className="block space-y-1.5">
                  <span className="text-xs font-bold text-slate-300">ব্যবসার নাম *</span>
                  <input
                    required
                    value={businessName}
                    onChange={(e) => setBusinessName(e.target.value)}
                    placeholder="যেমন: Campus Book House"
                    className="w-full rounded-xl bg-slate-950/70 border border-white/15 px-3.5 py-2.5 text-sm text-white focus:outline-none focus:border-amber-400"
                  />
                </label>

                <label className="block space-y-1.5">
                  <span className="text-xs font-bold text-slate-300">ক্যাটাগরি *</span>
                  <select
                    value={category}
                    onChange={(e) => setCategory(e.target.value as SponsorCategory)}
                    className="w-full rounded-xl bg-slate-950/70 border border-white/15 px-3.5 py-2.5 text-sm text-white focus:outline-none focus:border-amber-400"
                  >
                    {SPONSOR_CATEGORIES.map((cat) => (
                      <option key={cat} value={cat}>
                        {SPONSOR_CATEGORY_LABELS_BN[cat]} ({cat})
                      </option>
                    ))}
                  </select>
                </label>

                <label className="block space-y-1.5">
                  <span className="text-xs font-bold text-slate-300">মালিক/দায়িত্বপ্রাপ্ত ব্যক্তির নাম *</span>
                  <input
                    required
                    value={ownerName}
                    onChange={(e) => setOwnerName(e.target.value)}
                    placeholder="আপনার পুরো নাম"
                    className="w-full rounded-xl bg-slate-950/70 border border-white/15 px-3.5 py-2.5 text-sm text-white focus:outline-none focus:border-amber-400"
                  />
                </label>

                <label className="block space-y-1.5">
                  <span className="text-xs font-bold text-slate-300">WhatsApp নম্বর *</span>
                  <input
                    required
                    value={whatsappNumber}
                    onChange={(e) => setWhatsappNumber(e.target.value)}
                    placeholder="01XXXXXXXXX"
                    className="w-full rounded-xl bg-slate-950/70 border border-white/15 px-3.5 py-2.5 text-sm font-mono text-white focus:outline-none focus:border-amber-400"
                  />
                </label>

                <label className="block space-y-1.5 sm:col-span-2">
                  <span className="text-xs font-bold text-slate-300">অফারের শিরোনাম *</span>
                  <input
                    required
                    value={offerHeadline}
                    onChange={(e) => setOfferHeadline(e.target.value)}
                    placeholder="যেমন: সকল একাডেমিক বইয়ে ১৫% ছাড়"
                    className="w-full rounded-xl bg-slate-950/70 border border-white/15 px-3.5 py-2.5 text-sm text-white focus:outline-none focus:border-amber-400"
                  />
                </label>

                <label className="block space-y-1.5">
                  <span className="text-xs font-bold text-slate-300">ডিসকাউন্ট ব্যাজ *</span>
                  <input
                    required
                    value={discountBadge}
                    onChange={(e) => setDiscountBadge(e.target.value)}
                    placeholder="যেমন: 15% OFF বা ৳50 ছাড়"
                    className="w-full rounded-xl bg-slate-950/70 border border-white/15 px-3.5 py-2.5 text-sm text-white focus:outline-none focus:border-amber-400"
                  />
                </label>

                <label className="block space-y-1.5">
                  <span className="text-xs font-bold text-slate-300">পেজ/ওয়েবসাইট লিংক (ঐচ্ছিক)</span>
                  <input
                    value={targetUrl}
                    onChange={(e) => setTargetUrl(e.target.value)}
                    placeholder="https://..."
                    className="w-full rounded-xl bg-slate-950/70 border border-white/15 px-3.5 py-2.5 text-sm text-white focus:outline-none focus:border-amber-400"
                  />
                </label>

                <label className="block space-y-1.5 sm:col-span-2">
                  <span className="text-xs font-bold text-slate-300">অফারের শর্তাবলী (এক লাইনে সংক্ষিপ্ত) *</span>
                  <textarea
                    required
                    rows={2}
                    value={offerTerms}
                    onChange={(e) => setOfferTerms(e.target.value)}
                    placeholder="যেমন: ন্যূনতম ৩০০ টাকার অর্ডারে প্রযোজ্য, শুধু T.U.T. সদস্যদের জন্য"
                    className="w-full rounded-xl bg-slate-950/70 border border-white/15 px-3.5 py-2.5 text-sm text-white focus:outline-none focus:border-amber-400"
                  />
                </label>
              </div>

              {/* Logo & optional Banner Upload */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="rounded-2xl bg-slate-950/60 border border-white/10 p-4 flex items-center gap-4">
                  <div className="w-14 h-14 rounded-xl bg-slate-900 border border-white/10 flex items-center justify-center overflow-hidden shrink-0">
                    {logoUrl ? (
                      <img src={logoUrl} alt="Logo" className="w-full h-full object-cover" />
                    ) : (
                      <Upload className="w-5 h-5 text-slate-500" />
                    )}
                  </div>
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="text-xs font-bold text-white">লোগো ছবি (ঐচ্ছিক)</div>
                    <input
                      ref={logoInputRef}
                      type="file"
                      accept="image/*"
                      onChange={handleLogoUpload}
                      className="hidden"
                    />
                    <button
                      type="button"
                      onClick={() => logoInputRef.current?.click()}
                      className="px-3 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-bold text-amber-300 cursor-pointer"
                    >
                      {logoUrl ? 'লোগো পরিবর্তন করুন' : 'লোগো আপলোড'}
                    </button>
                  </div>
                </div>

                <div className="rounded-2xl bg-slate-950/60 border border-white/10 p-4 flex items-center gap-4">
                  <div className="w-20 h-14 rounded-xl bg-slate-900 border border-white/10 flex items-center justify-center overflow-hidden shrink-0">
                    {bannerUrl ? (
                      <img src={bannerUrl} alt="Banner" className="w-full h-full object-cover" />
                    ) : (
                      <Upload className="w-5 h-5 text-slate-500" />
                    )}
                  </div>
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="text-xs font-bold text-white">ব্যানার/পোস্টার ছবি (ঐচ্ছিক)</div>
                    <input
                      ref={bannerInputRef}
                      type="file"
                      accept="image/*"
                      onChange={handleBannerUpload}
                      className="hidden"
                    />
                    <button
                      type="button"
                      onClick={() => bannerInputRef.current?.click()}
                      className="px-3 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-bold text-amber-300 cursor-pointer"
                    >
                      {bannerUrl ? 'ব্যানার পরিবর্তন করুন' : 'ব্যানার আপলোড'}
                    </button>
                  </div>
                </div>
              </div>

              {/* Payment Step */}
              <div className="rounded-2xl bg-[#071029] border border-amber-500/25 p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-black text-amber-300">পেমেন্ট ধাপ</h3>
                    <p className="text-xs text-slate-400">
                      নির্বাচিত প্যাকেজ: {config.packages[selectedPackage].nameBn} ({effectiveSelected.durationDays} দিন)
                    </p>
                  </div>
                  <div className="text-right">
                    <div className="text-[11px] text-slate-400">প্রদেয় পরিমাণ</div>
                    <div className="text-2xl font-black font-mono text-white">
                      ৳{effectiveSelected.activePrice}
                    </div>
                  </div>
                </div>

                <div className="flex gap-2">
                  {(['bKash', 'Nagad'] as SponsorPaymentMethod[]).map((method) => (
                    <button
                      key={method}
                      type="button"
                      onClick={() => setPaymentMethod(method)}
                      className={`flex-1 py-2.5 rounded-xl text-xs font-black border cursor-pointer transition-colors ${
                        paymentMethod === method
                          ? 'bg-amber-400 text-slate-950 border-amber-400'
                          : 'bg-slate-950/60 text-slate-300 border-white/10 hover:border-amber-500/40'
                      }`}
                    >
                      {method}
                    </button>
                  ))}
                </div>

                {receivingNumber ? (
                  <div className="rounded-xl bg-slate-950/80 border border-white/10 p-3.5 flex items-center justify-between gap-3">
                    <div>
                      <div className="text-[11px] text-slate-400">
                        {paymentMethod} সেন্ড মানি নম্বর (৳{effectiveSelected.activePrice} পাঠান)
                      </div>
                      <div className="text-base font-mono font-black text-amber-300">
                        {receivingNumber}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => copyNumber(receivingNumber, paymentMethod)}
                      className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-bold text-white inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      {copiedKey === paymentMethod ? (
                        <>
                          <Check className="w-3.5 h-3.5 text-emerald-400" /> কপি হয়েছে
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5" /> কপি
                        </>
                      )}
                    </button>
                  </div>
                ) : (
                  <div className="rounded-xl bg-amber-500/10 border border-amber-500/30 p-3.5 flex flex-wrap items-center justify-between gap-3">
                    <div className="text-xs text-amber-200">
                      {paymentMethod} নম্বর এখনো এখানে যুক্ত হয়নি। পেমেন্ট নম্বরের জন্য WhatsApp-এ যোগাযোগ করুন।
                    </div>
                    {whatsappHref && (
                      <a
                        href={whatsappHref}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="px-3.5 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-black inline-flex items-center gap-1.5"
                      >
                        <MessageCircle className="w-3.5 h-3.5" /> যোগাযোগ করুন
                      </a>
                    )}
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <label className="block space-y-1.5">
                    <span className="text-xs font-bold text-slate-300">
                      যে নম্বর থেকে টাকা পাঠিয়েছেন *
                    </span>
                    <input
                      required
                      value={senderNumber}
                      onChange={(e) => setSenderNumber(e.target.value)}
                      placeholder="01XXXXXXXXX"
                      className="w-full rounded-xl bg-slate-950/70 border border-white/15 px-3.5 py-2.5 text-sm font-mono text-white focus:outline-none focus:border-amber-400"
                    />
                  </label>

                  <label className="block space-y-1.5">
                    <span className="text-xs font-bold text-slate-300">আপনার TrxID *</span>
                    <input
                      required
                      value={trxId}
                      onChange={(e) => setTrxId(e.target.value)}
                      placeholder="আপনার TrxID লিখুন"
                      className="w-full rounded-xl bg-slate-950/70 border border-white/15 px-3.5 py-2.5 text-sm font-mono uppercase text-white focus:outline-none focus:border-amber-400"
                    />
                  </label>
                </div>
              </div>

              {errorMsg && (
                <div className="rounded-xl bg-rose-500/15 border border-rose-500/40 p-3.5 text-xs font-semibold text-rose-200 flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{errorMsg}</span>
                </div>
              )}

              <button
                type="submit"
                disabled={submitting}
                className="w-full py-3.5 rounded-2xl bg-gradient-to-r from-amber-400 to-amber-500 hover:from-amber-300 hover:to-amber-400 text-slate-950 font-black text-sm shadow-lg shadow-amber-500/20 disabled:opacity-60 cursor-pointer flex items-center justify-center gap-2"
              >
                {submitting ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" /> জমা হচ্ছে...
                  </>
                ) : (
                  `আবেদন জমা দিন (৳${effectiveSelected.activePrice})`
                )}
              </button>

              <p className="text-[11px] text-center text-slate-400">
                আবেদন অনুমোদনের আগে কোনো বিজ্ঞাপন প্রকাশিত হবে না। সুদ, জুয়া, অ্যালকোহল বা হারাম পণ্যের বিজ্ঞাপন গ্রহণ করা হয় না।
              </p>
            </form>
          </>
        )}
      </main>
    </div>
  );
};
