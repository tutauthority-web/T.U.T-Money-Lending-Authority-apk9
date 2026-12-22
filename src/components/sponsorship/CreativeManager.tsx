import React, { useRef, useState } from 'react';
import {
  Bell,
  Calendar,
  Eye,
  Image as ImageIcon,
  Layers,
  Move,
  Plus,
  Smartphone,
  Trash2,
  Upload,
  Video,
  X
} from 'lucide-react';
import type {
  CampaignCreativesBundle,
  CreativeFocalPoint
} from '../../types/sponsorship';
import {
  CREATIVE_SLOT_SPECS,
  MAX_GALLERY_IMAGES,
  compressCreativeImage,
  focalPointToObjectPosition,
  resolveCampaignCreatives,
  sanitizeFocalPoint,
  type CreativeSlot
} from '../../utils/creativeEngine';

export interface CreativeManagerProps {
  value: CampaignCreativesBundle;
  onChange: (next: CampaignCreativesBundle) => void;
  previewMeta: {
    businessName: string;
    category?: string;
    offerHeadline: string;
    offerTerms?: string;
    discountBadge?: string;
    endDate?: string;
    ctaLabel?: string;
  };
  showUrlInputs?: boolean;
  compact?: boolean;
  disabled?: boolean;
}

export const CreativeManager: React.FC<CreativeManagerProps> = ({
  value,
  onChange,
  previewMeta,
  showUrlInputs = false,
  compact = false,
  disabled = false
}) => {
  const [errorBn, setErrorBn] = useState('');
  const [uploadingSlot, setUploadingSlot] = useState<string | null>(null);
  const [previewTab, setPreviewTab] = useState<'card' | 'popup' | 'notification'>('card');
  const [galleryIdx, setGalleryIdx] = useState(0);

  // Crop / focal-point preview modal state
  const [cropModal, setCropModal] = useState<{
    slot: 'banner' | 'popup' | 'logo';
    imageUrl: string;
    focal: CreativeFocalPoint;
    galleryIndex?: number;
  } | null>(null);

  const bannerRef = useRef<HTMLInputElement | null>(null);
  const popupRef = useRef<HTMLInputElement | null>(null);
  const logoRef = useRef<HTMLInputElement | null>(null);
  const galleryRef = useRef<HTMLInputElement | null>(null);

  const resolved = resolveCampaignCreatives(value);

  const handleSelectFile = async (
    file: File | undefined,
    slot: CreativeSlot
  ) => {
    if (!file || disabled) return;
    setErrorBn('');
    setUploadingSlot(slot);
    try {
      const dataUrl = await compressCreativeImage(file, slot);
      if (slot === 'gallery') {
        const nextGallery = [...(value.galleryImages || []), dataUrl].slice(0, MAX_GALLERY_IMAGES);
        onChange({ ...value, galleryImages: nextGallery });
        setUploadingSlot(null);
        return;
      }
      const existingFocal = sanitizeFocalPoint(value.imageFocalPoints?.[slot]);
      // Open crop/position preview in exact aspect ratio before committing!
      setCropModal({ slot, imageUrl: dataUrl, focal: existingFocal });
    } catch (err: any) {
      setErrorBn(err?.message || 'ছবি আপলোড করা যায়নি।');
    } finally {
      setUploadingSlot(null);
    }
  };

  const commitCropModal = () => {
    if (!cropModal) return;
    const { slot, imageUrl, focal } = cropModal;
    const nextFocal = {
      ...(value.imageFocalPoints || {}),
      [slot]: sanitizeFocalPoint(focal)
    };
    if (slot === 'banner') {
      onChange({ ...value, bannerImage: imageUrl, imageFocalPoints: nextFocal });
    } else if (slot === 'popup') {
      onChange({ ...value, popupImage: imageUrl, imageFocalPoints: nextFocal });
    } else {
      onChange({ ...value, logoImage: imageUrl, imageFocalPoints: nextFocal });
    }
    setCropModal(null);
  };

  const handleRemoveSlot = (slot: 'banner' | 'popup' | 'logo') => {
    if (disabled) return;
    if (slot === 'banner') onChange({ ...value, bannerImage: '' });
    if (slot === 'popup') onChange({ ...value, popupImage: '' });
    if (slot === 'logo') onChange({ ...value, logoImage: '' });
  };

  const handleRemoveGallery = (idx: number) => {
    if (disabled) return;
    const next = (value.galleryImages || []).filter((_, i) => i !== idx);
    onChange({ ...value, galleryImages: next });
    setGalleryIdx(0);
  };

  const renderSlotCard = (
    slot: 'banner' | 'popup' | 'logo',
    inputRef: React.RefObject<HTMLInputElement | null>,
    currentUrl: string
  ) => {
    const spec = CREATIVE_SLOT_SPECS[slot];
    const focal = value.imageFocalPoints?.[slot];
    const isUploading = uploadingSlot === slot;

    return (
      <div
        key={slot}
        className="rounded-2xl bg-[#071029] border border-white/10 p-3.5 space-y-3"
      >
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="text-xs font-black text-white flex items-center gap-1.5 flex-wrap">
              <span>{spec.titleBn}</span>
              <span className="px-1.5 py-0.5 rounded bg-amber-400/15 border border-amber-400/35 text-[10px] font-mono text-amber-300">
                {spec.ratioLabel}
              </span>
            </div>
            <div className="text-[11px] text-slate-400 mt-0.5">
              {spec.recommendedPx} · সর্বোচ্চ {spec.maxSizeMB}MB (JPG/PNG/WebP)
            </div>
          </div>
        </div>

        {/* Aspect-accurate thumbnail */}
        <div className="flex items-center gap-3">
          <div
            className={`relative overflow-hidden rounded-xl bg-slate-950 border border-white/10 shrink-0 ${
              slot === 'logo'
                ? 'w-16 h-16'
                : slot === 'popup'
                ? 'w-16 aspect-[4/5]'
                : 'w-28 aspect-[16/9]'
            } flex items-center justify-center`}
          >
            {currentUrl ? (
              <img
                src={currentUrl}
                alt={spec.titleBn}
                className="w-full h-full object-cover"
                style={{ objectPosition: focalPointToObjectPosition(focal) }}
              />
            ) : (
              <ImageIcon className="w-5 h-5 text-slate-600" />
            )}
          </div>

          <div className="flex-1 min-w-0 space-y-2">
            <p className="text-[10.5px] text-slate-400 leading-snug">
              {spec.placementHintBn}
            </p>
            <input
              ref={inputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              className="hidden"
              disabled={disabled || isUploading}
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = '';
                void handleSelectFile(file, slot);
              }}
            />
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                disabled={disabled || isUploading}
                onClick={() => inputRef.current?.click()}
                className="px-2.5 py-1.5 rounded-lg bg-amber-400 hover:bg-amber-300 text-slate-950 text-[11px] font-black inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
              >
                <Upload className="w-3 h-3" />
                <span>{currentUrl ? 'পরিবর্তন' : 'আপলোড'}</span>
              </button>

              {currentUrl && (
                <>
                  <button
                    type="button"
                    disabled={disabled}
                    onClick={() =>
                      setCropModal({
                        slot,
                        imageUrl: currentUrl,
                        focal: sanitizeFocalPoint(focal)
                      })
                    }
                    className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-amber-300 text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Eye className="w-3 h-3" />
                    <span>প্রিভিউ</span>
                  </button>
                  <button
                    type="button"
                    disabled={disabled}
                    onClick={() => handleRemoveSlot(slot)}
                    className="px-2.5 py-1.5 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/30 text-rose-300 text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Trash2 className="w-3 h-3" />
                    <span>মুছুন</span>
                  </button>
                </>
              )}
            </div>
          </div>
        </div>

        {showUrlInputs && (
          <input
            type="text"
            value={currentUrl.startsWith('data:') ? '' : currentUrl}
            disabled={disabled}
            onChange={(e) => {
              const url = e.target.value;
              if (slot === 'banner') onChange({ ...value, bannerImage: url });
              else if (slot === 'popup') onChange({ ...value, popupImage: url });
              else onChange({ ...value, logoImage: url });
            }}
            placeholder={
              currentUrl.startsWith('data:')
                ? 'আপলোড করা ছবি সংযুক্ত আছে (URL দিয়ে বদলাতে এখানে লিখুন)'
                : 'অথবা সরাসরি ছবির https:// লিংক দিন'
            }
            className="w-full rounded-lg bg-slate-950 border border-white/10 px-2.5 py-1.5 text-[11px] text-slate-200 placeholder:text-slate-500 focus:outline-none focus:border-amber-400"
          />
        )}
      </div>
    );
  };

  const cardSlides = [
    ...(resolved.bannerImage ? [resolved.bannerImage] : []),
    ...resolved.galleryImages
  ];
  const activeSlideUrl =
    cardSlides.length > 0 ? cardSlides[galleryIdx % cardSlides.length] : '';
  const initialChar = (previewMeta.businessName || 'B').trim().charAt(0).toUpperCase();

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-sm font-black text-amber-300">
          <Layers className="w-4 h-4" />
          <span>ক্রিয়েটিভ ম্যানেজার (Creative Manager)</span>
        </div>
        <span className="text-[10px] font-mono text-slate-400">JPG / PNG / WebP</span>
      </div>

      {errorBn && (
        <div className="rounded-xl bg-rose-500/15 border border-rose-500/40 px-3 py-2 text-xs text-rose-200 font-semibold">
          {errorBn}
        </div>
      )}

      {/* Main 3 Placement Slots */}
      <div className={`grid gap-3 ${compact ? 'grid-cols-1' : 'grid-cols-1 md:grid-cols-3'}`}>
        {renderSlotCard('banner', bannerRef, resolved.bannerImage)}
        {renderSlotCard('popup', popupRef, resolved.popupImage)}
        {renderSlotCard('logo', logoRef, resolved.logoImage)}
      </div>

      {/* Optional Gallery (up to 3) + Video URL (future-ready field only) */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        <div className="rounded-2xl bg-[#071029] border border-white/10 p-3.5 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <div>
              <div className="text-xs font-black text-white">
                {CREATIVE_SLOT_SPECS.gallery.titleBn}
              </div>
              <div className="text-[10.5px] text-slate-400">
                16:9 · সর্বোচ্চ 5MB প্রতিটি · Deals কার্ডে সোয়াইপ ডট দেখাবে
              </div>
            </div>
            {(value.galleryImages?.length || 0) < MAX_GALLERY_IMAGES && (
              <>
                <input
                  ref={galleryRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  className="hidden"
                  disabled={disabled}
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    e.target.value = '';
                    void handleSelectFile(file, 'gallery');
                  }}
                />
                <button
                  type="button"
                  disabled={disabled}
                  onClick={() => galleryRef.current?.click()}
                  className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-amber-300 text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer shrink-0"
                >
                  <Plus className="w-3 h-3" />
                  <span>যোগ করুন</span>
                </button>
              </>
            )}
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            {(value.galleryImages || []).length === 0 ? (
              <span className="text-[11px] text-slate-500">কোনো গ্যালারি ছবি যোগ করা হয়নি।</span>
            ) : (
              (value.galleryImages || []).map((imgUrl, idx) => (
                <div
                  key={`${idx}-${imgUrl.slice(0, 20)}`}
                  className="relative w-24 aspect-[16/9] rounded-lg overflow-hidden border border-white/15 bg-slate-950"
                >
                  <img src={imgUrl} alt={`Gallery ${idx + 1}`} className="w-full h-full object-cover" />
                  <button
                    type="button"
                    disabled={disabled}
                    onClick={() => handleRemoveGallery(idx)}
                    className="absolute top-1 right-1 w-5 h-5 rounded-full bg-slate-950/85 text-rose-300 flex items-center justify-center cursor-pointer"
                    title="মুছুন"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </div>
              ))
            )}
          </div>
        </div>

        <div className="rounded-2xl bg-[#071029] border border-white/10 p-3.5 space-y-2">
          <div className="text-xs font-black text-white flex items-center gap-1.5">
            <Video className="w-3.5 h-3.5 text-amber-400" />
            <span>ভিডিও লিংক (ঐচ্ছিক, পরবর্তী আপডেটের জন্য)</span>
          </div>
          <input
            type="url"
            value={value.videoUrl || ''}
            disabled={disabled}
            onChange={(e) => onChange({ ...value, videoUrl: e.target.value })}
            placeholder="https://youtube.com/... (শুধু লিংক)"
            className="w-full rounded-xl bg-slate-950 border border-white/10 px-3 py-2 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-amber-400"
          />
        </div>
      </div>

      {/* Live Preview Tabs (Unsaved selections rendered exactly as members see them) */}
      <div className="rounded-2xl bg-[#050A18] border border-amber-500/25 p-4 space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="text-xs font-black text-white flex items-center gap-1.5">
            <Smartphone className="w-4 h-4 text-amber-400" />
            <span>লাইভ প্রিভিউ (সদস্যরা যেমন দেখবেন)</span>
          </div>
          <div className="inline-flex rounded-xl bg-slate-950 border border-white/10 p-1 gap-0.5">
            {(
              [
                { id: 'card', label: 'Deals Card' },
                { id: 'popup', label: 'Entrance Popup' },
                { id: 'notification', label: 'Notification' }
              ] as const
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setPreviewTab(t.id)}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer transition-colors ${
                  previewTab === t.id
                    ? 'bg-amber-400 text-slate-950'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
        </div>

        {/* Deals Card Live Preview */}
        {previewTab === 'card' && (
          <div className="max-w-sm mx-auto rounded-2xl bg-[#0B1430] border border-amber-500/30 overflow-hidden shadow-xl">
            {activeSlideUrl ? (
              <div className="relative aspect-[16/9] w-full bg-slate-950 overflow-hidden">
                <img
                  src={activeSlideUrl}
                  alt="Deals Card Preview"
                  className="w-full h-full object-cover"
                  style={{ objectPosition: focalPointToObjectPosition(resolved.imageFocalPoints.banner) }}
                />
                {cardSlides.length > 1 && (
                  <div className="absolute bottom-2 inset-x-0 flex justify-center gap-1.5">
                    {cardSlides.map((_, idx) => (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => setGalleryIdx(idx)}
                        className={`h-1.5 rounded-full cursor-pointer transition-all ${
                          idx === galleryIdx % cardSlides.length
                            ? 'w-5 bg-amber-400'
                            : 'w-1.5 bg-white/50'
                        }`}
                      />
                    ))}
                  </div>
                )}
              </div>
            ) : (
              <div className="aspect-[16/9] w-full bg-slate-950/70 flex items-center justify-center text-xs text-slate-500 border-b border-white/10">
                ব্যানার ছবি আপলোড করলে এখানে দেখাবে (16:9)
              </div>
            )}
            <div className="p-3.5 space-y-2.5">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  {resolved.logoImage ? (
                    <img
                      src={resolved.logoImage}
                      alt="Logo"
                      className="w-10 h-10 rounded-xl object-cover aspect-square bg-slate-950 border border-white/10 shrink-0"
                      style={{ objectPosition: focalPointToObjectPosition(resolved.imageFocalPoints.logo) }}
                    />
                  ) : (
                    <div className="w-10 h-10 rounded-xl bg-amber-500/20 border border-amber-500/35 flex items-center justify-center font-black text-amber-300 shrink-0">
                      {initialChar}
                    </div>
                  )}
                  <div className="min-w-0">
                    <div className="text-xs font-black text-white truncate">
                      {previewMeta.businessName || 'আপনার ব্যবসার নাম'}
                    </div>
                    <div className="text-[10px] text-amber-300">
                      Sponsored · {previewMeta.category || 'Offer'}
                    </div>
                  </div>
                </div>
                <span className="shrink-0 px-2 py-0.5 rounded-lg bg-amber-400 text-slate-950 text-[10px] font-black">
                  {previewMeta.discountBadge || 'OFFER'}
                </span>
              </div>
              <div className="text-xs font-bold text-slate-100 line-clamp-2">
                {previewMeta.offerHeadline || 'আপনার অফারের শিরোনাম এখানে দেখাবে'}
              </div>
              <div className="flex items-center justify-between pt-1.5 border-t border-white/10 text-[10px] text-slate-400">
                <span className="inline-flex items-center gap-1 font-mono">
                  <Calendar className="w-3 h-3 text-amber-400" />
                  {previewMeta.endDate || 'YYYY-MM-DD'}
                </span>
                <span className="px-2.5 py-1 rounded-lg bg-amber-400 text-slate-950 font-black">
                  {previewMeta.ctaLabel || 'কুপন ক্লেইম'}
                </span>
              </div>
            </div>
          </div>
        )}

        {/* Entrance Popup Live Preview (strictly 4:5 aspect-cover, banner fallback) */}
        {previewTab === 'popup' && (
          <div className="max-w-[260px] mx-auto rounded-3xl bg-[#0B1430] border border-amber-500/35 overflow-hidden shadow-2xl relative">
            <span className="absolute top-2.5 right-2.5 z-10 w-7 h-7 rounded-full bg-slate-950/80 border border-white/15 flex items-center justify-center text-white">
              <X className="w-3.5 h-3.5" />
            </span>
            {resolved.effectivePopupImage ? (
              <div className="relative aspect-[4/5] w-full bg-slate-950 overflow-hidden">
                <img
                  src={resolved.effectivePopupImage}
                  alt="Popup Preview"
                  className="w-full h-full object-cover"
                  style={{
                    objectPosition: focalPointToObjectPosition(
                      resolved.popupImage
                        ? resolved.imageFocalPoints.popup
                        : resolved.imageFocalPoints.banner
                    )
                  }}
                />
                {resolved.popupUsesFallback && (
                  <span className="absolute top-2.5 left-2.5 px-2 py-0.5 rounded bg-slate-950/80 border border-amber-400/40 text-[9px] font-bold text-amber-300">
                    ব্যানার ফলোব্যাক (ক্রপড)
                  </span>
                )}
              </div>
            ) : (
              <div className="aspect-[4/5] w-full bg-slate-950/80 flex flex-col items-center justify-center p-4 text-center space-y-2">
                {resolved.logoImage && (
                  <img
                    src={resolved.logoImage}
                    alt=""
                    className="w-12 h-12 rounded-xl object-cover border border-white/15"
                  />
                )}
                <div className="text-xs font-black text-white">
                  {previewMeta.businessName || 'আপনার ব্যবসার নাম'}
                </div>
                <div className="text-[11px] text-slate-400">
                  4:5 পপআপ ছবি বা ব্যানার দিলে এখানে দেখাবে
                </div>
              </div>
            )}
            <div className="p-3 bg-[#09122A] border-t border-white/10 space-y-2">
              <div className="text-xs font-black text-white truncate">
                {previewMeta.offerHeadline || 'আপনার বিশেষ অফার'}
              </div>
              <div className="w-full py-2 rounded-xl bg-amber-400 text-slate-950 text-center text-[11px] font-black">
                কুপন ক্লেইম করুন
              </div>
            </div>
          </div>
        )}

        {/* Notification Live Preview */}
        {previewTab === 'notification' && (
          <div className="max-w-sm mx-auto rounded-2xl bg-[#0B1430] border border-white/15 p-3.5 flex items-start gap-3 shadow-xl">
            {resolved.notificationThumbnail ? (
              <img
                src={resolved.notificationThumbnail}
                alt="Notification thumbnail"
                className="w-12 h-12 rounded-xl object-cover aspect-square bg-slate-950 border border-white/10 shrink-0"
                style={{
                  objectPosition: focalPointToObjectPosition(
                    resolved.logoImage
                      ? resolved.imageFocalPoints.logo
                      : resolved.imageFocalPoints.banner
                  )
                }}
              />
            ) : (
              <div className="w-12 h-12 rounded-xl bg-amber-500/20 border border-amber-500/35 flex items-center justify-center text-amber-300 shrink-0">
                <Bell className="w-5 h-5" />
              </div>
            )}
            <div className="min-w-0 flex-1 space-y-0.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-black text-white truncate">
                  {previewMeta.businessName || 'T.U.T. স্পনসর অফার'}
                </span>
                <span className="text-[10px] text-slate-500 shrink-0">এখনই</span>
              </div>
              <p className="text-[11px] text-slate-300 line-clamp-2">
                {previewMeta.offerHeadline || 'নতুন ডিসকাউন্ট অফার চালু হয়েছে — এখনই কুপন সংগ্রহ করুন!'}
              </p>
            </div>
          </div>
        )}
      </div>

      {/* Crop / Focal Point Modal in exact placement aspect ratio */}
      {cropModal && (
        <div
          className="fixed inset-0 z-[70] bg-black/85 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setCropModal(null)}
        >
          <div
            className="bg-[#0B1430] border border-amber-500/40 rounded-3xl max-w-md w-full p-5 space-y-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Move className="w-4 h-4 text-amber-400" />
                <div>
                  <div className="text-sm font-black text-white">
                    {CREATIVE_SLOT_SPECS[cropModal.slot].titleBn}
                  </div>
                  <div className="text-[11px] text-slate-400">
                    অনুপাত {CREATIVE_SLOT_SPECS[cropModal.slot].ratioLabel} — ফোকাস পজিশন ঠিক করুন
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setCropModal(null)}
                className="text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div
              className={`mx-auto overflow-hidden rounded-2xl bg-slate-950 border border-amber-400/35 ${
                cropModal.slot === 'logo'
                  ? 'w-44 aspect-square'
                  : cropModal.slot === 'popup'
                  ? 'w-56 aspect-[4/5]'
                  : 'w-full aspect-[16/9]'
              }`}
            >
              <img
                src={cropModal.imageUrl}
                alt="Crop preview"
                className="w-full h-full object-cover"
                style={{ objectPosition: focalPointToObjectPosition(cropModal.focal) }}
              />
            </div>

            <div className="grid grid-cols-2 gap-3 text-[11px]">
              <label className="space-y-1">
                <span className="text-slate-300 font-bold">
                  বাম-ডান ({cropModal.focal.x}%)
                </span>
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={cropModal.focal.x}
                  onChange={(e) =>
                    setCropModal((prev) =>
                      prev
                        ? { ...prev, focal: { ...prev.focal, x: Number(e.target.value) } }
                        : null
                    )
                  }
                  className="w-full accent-amber-400"
                />
              </label>
              <label className="space-y-1">
                <span className="text-slate-300 font-bold">
                  উপর-নিচ ({cropModal.focal.y}%)
                </span>
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={cropModal.focal.y}
                  onChange={(e) =>
                    setCropModal((prev) =>
                      prev
                        ? { ...prev, focal: { ...prev.focal, y: Number(e.target.value) } }
                        : null
                    )
                  }
                  className="w-full accent-amber-400"
                />
              </label>
            </div>

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setCropModal(null)}
                className="px-4 py-2 rounded-xl bg-slate-800 text-slate-200 text-xs font-bold cursor-pointer"
              >
                বাতিল
              </button>
              <button
                type="button"
                onClick={commitCropModal}
                className="px-4 py-2 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs font-black cursor-pointer"
              >
                পজিশন নিশ্চিত করুন
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
