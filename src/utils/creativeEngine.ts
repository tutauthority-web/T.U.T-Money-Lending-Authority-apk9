import type {
  CampaignCreativesBundle,
  CreativeFocalPoint,
  CreativeFocalPoints,
  LiveSponsoredCampaign,
  PopupSeenStateDoc
} from '../types/sponsorship';
import { getDhakaDateKey } from './sponsorshipEngine';

export type CreativeSlot = 'banner' | 'popup' | 'logo' | 'gallery';

export interface CreativeSlotSpec {
  slot: CreativeSlot;
  titleBn: string;
  ratioLabel: string;
  aspectClass: string;
  recommendedPx: string;
  maxSizeMB: number;
  maxSizeBytes: number;
  compressMaxDim: number;
  compressQuality: number;
  placementHintBn: string;
}

export const CREATIVE_SLOT_SPECS: Record<CreativeSlot, CreativeSlotSpec> = {
  banner: {
    slot: 'banner',
    titleBn: 'ব্যানার ছবি (Banner)',
    ratioLabel: '16:9',
    aspectClass: 'aspect-[16/9]',
    recommendedPx: '1280 × 720 px',
    maxSizeMB: 5,
    maxSizeBytes: 5 * 1024 * 1024,
    compressMaxDim: 960,
    compressQuality: 0.76,
    placementHintBn: 'Deals কার্ড ও হিরো ব্যানারে দেখানো হবে'
  },
  popup: {
    slot: 'popup',
    titleBn: 'পপআপ ছবি (Entrance Popup)',
    ratioLabel: '4:5',
    aspectClass: 'aspect-[4/5]',
    recommendedPx: '1080 × 1350 px',
    maxSizeMB: 5,
    maxSizeBytes: 5 * 1024 * 1024,
    compressMaxDim: 760,
    compressQuality: 0.76,
    placementHintBn: 'অ্যাপে প্রবেশের পপআপে দেখানো হবে (না দিলে ব্যানার ব্যবহার হবে)'
  },
  logo: {
    slot: 'logo',
    titleBn: 'ব্যবসার লোগো (Logo)',
    ratioLabel: '1:1',
    aspectClass: 'aspect-square',
    recommendedPx: '512 × 512 px',
    maxSizeMB: 2,
    maxSizeBytes: 2 * 1024 * 1024,
    compressMaxDim: 240,
    compressQuality: 0.82,
    placementHintBn: 'ব্যবসার নাম ও নোটিফিকেশন থাম্বনেইলে দেখানো হবে'
  },
  gallery: {
    slot: 'gallery',
    titleBn: 'গ্যালারি ছবি (ঐচ্ছিক, সর্বোচ্চ ৩টি)',
    ratioLabel: '16:9',
    aspectClass: 'aspect-[16/9]',
    recommendedPx: '1280 × 720 px',
    maxSizeMB: 5,
    maxSizeBytes: 5 * 1024 * 1024,
    compressMaxDim: 780,
    compressQuality: 0.7,
    placementHintBn: 'Deals কার্ডে সোয়াইপ ডটসহ অতিরিক্ত ছবি'
  }
};

export const ALLOWED_CREATIVE_MIME_TYPES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp'
]);

export const MAX_GALLERY_IMAGES = 3;

export function validateCreativeFile(
  file: Pick<File, 'type' | 'size' | 'name'>,
  slot: CreativeSlot
): { ok: true } | { ok: false; messageBn: string } {
  const mime = String(file.type || '').toLowerCase();
  const ext = String(file.name || '').toLowerCase().split('.').pop() || '';
  const validExt = ['jpg', 'jpeg', 'png', 'webp'].includes(ext);

  if (!ALLOWED_CREATIVE_MIME_TYPES.has(mime) && !validExt) {
    return {
      ok: false,
      messageBn: 'শুধু JPG, PNG অথবা WebP ছবি আপলোড করা যাবে।'
    };
  }

  const spec = CREATIVE_SLOT_SPECS[slot];
  if (file.size > spec.maxSizeBytes) {
    return {
      ok: false,
      messageBn: `ছবির সাইজ খুব বড়। ${spec.titleBn} সর্বোচ্চ ${spec.maxSizeMB}MB হতে পারবে।`
    };
  }

  return { ok: true };
}

export async function compressCreativeImage(
  file: File,
  slot: CreativeSlot
): Promise<string> {
  const check = validateCreativeFile(file, slot);
  if (check.ok === false) {
    throw new Error(check.messageBn);
  }
  const spec = CREATIVE_SLOT_SPECS[slot];
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (ev) => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        let w = img.width;
        let h = img.height;
        const maxDim = spec.compressMaxDim;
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
          reject(new Error('ছবি প্রসেস করা যায়নি।'));
          return;
        }
        ctx.drawImage(img, 0, 0, w, h);
        // Prefer WebP if supported and smaller, otherwise JPEG
        try {
          const jpegUrl = canvas.toDataURL('image/jpeg', spec.compressQuality);
          resolve(jpegUrl);
        } catch {
          reject(new Error('ছবি সংরক্ষণ করা যায়নি।'));
        }
      };
      img.onerror = () => reject(new Error('ছবিটি পড়া যায়নি। অনুগ্রহ করে অন্য JPG/PNG/WebP ছবি দিন।'));
      img.src = String(ev.target?.result || '');
    };
    reader.onerror = () => reject(new Error('ফাইলটি পড়া যায়নি।'));
    reader.readAsDataURL(file);
  });
}

export function sanitizeFocalPoint(raw?: CreativeFocalPoint | null): CreativeFocalPoint {
  const x = typeof raw?.x === 'number' && Number.isFinite(raw.x) ? Math.min(100, Math.max(0, raw.x)) : 50;
  const y = typeof raw?.y === 'number' && Number.isFinite(raw.y) ? Math.min(100, Math.max(0, raw.y)) : 50;
  return { x: Math.round(x), y: Math.round(y) };
}

export function focalPointToObjectPosition(raw?: CreativeFocalPoint | null): string {
  const pt = sanitizeFocalPoint(raw);
  return `${pt.x}% ${pt.y}%`;
}

/**
 * Single source of truth for resolving campaign creatives with full backward compatibility:
 * - Old single `imageUrl` migrates seamlessly to `bannerImage`.
 * - `popupImage` falls back to `bannerImage` / `imageUrl` (smart center crop, never stretched).
 * - `logoImage` falls back to `logoUrl` (or empty -> UI renders initial letter).
 */
export function resolveCampaignCreatives(
  camp?: Partial<
    Pick<
      LiveSponsoredCampaign,
      'bannerImage' | 'popupImage' | 'logoImage' | 'galleryImages' | 'videoUrl' | 'imageFocalPoints' | 'imageUrl' | 'logoUrl'
    >
  > | null
): CampaignCreativesBundle & {
  effectivePopupImage: string;
  popupUsesFallback: boolean;
  notificationThumbnail: string;
} {
  const bannerImage = String(camp?.bannerImage || camp?.imageUrl || '').trim();
  const rawPopup = String(camp?.popupImage || '').trim();
  const logoImage = String(camp?.logoImage || camp?.logoUrl || '').trim();
  const galleryImages = Array.isArray(camp?.galleryImages)
    ? camp!.galleryImages.filter((u): u is string => typeof u === 'string' && u.trim().length > 0).slice(0, MAX_GALLERY_IMAGES)
    : [];
  const videoUrl = String(camp?.videoUrl || '').trim();
  const imageFocalPoints: CreativeFocalPoints = {
    banner: sanitizeFocalPoint(camp?.imageFocalPoints?.banner),
    popup: sanitizeFocalPoint(camp?.imageFocalPoints?.popup),
    logo: sanitizeFocalPoint(camp?.imageFocalPoints?.logo)
  };
  const effectivePopupImage = rawPopup || bannerImage;
  const popupUsesFallback = !rawPopup && Boolean(bannerImage);
  const notificationThumbnail = logoImage || bannerImage;

  return {
    bannerImage,
    popupImage: rawPopup,
    logoImage,
    galleryImages,
    videoUrl,
    imageFocalPoints,
    effectivePopupImage,
    popupUsesFallback,
    notificationThumbnail
  };
}

export function extractCreativesPayloadForSave(bundle: CampaignCreativesBundle): Record<string, any> {
  return {
    bannerImage: bundle.bannerImage || '',
    popupImage: bundle.popupImage || '',
    logoImage: bundle.logoImage || '',
    galleryImages: (bundle.galleryImages || []).filter(Boolean).slice(0, MAX_GALLERY_IMAGES),
    videoUrl: bundle.videoUrl || '',
    imageFocalPoints: {
      banner: sanitizeFocalPoint(bundle.imageFocalPoints?.banner),
      popup: sanitizeFocalPoint(bundle.imageFocalPoints?.popup),
      logo: sanitizeFocalPoint(bundle.imageFocalPoints?.logo)
    },
    // Keep legacy fields synchronized so older cached clients still render identically
    imageUrl: bundle.bannerImage || '',
    logoUrl: bundle.logoImage || ''
  };
}

export function buildPopupSeenDocId(userId: string, campaignId: string): string {
  const safeUid = String(userId || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
  const safeCamp = String(campaignId || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
  return `${safeUid}__${safeCamp}`;
}

/**
 * Per-user, per-campaign popup frequency rule:
 * - Claiming from popup hides permanently for that campaign.
 * - Dismissing or showing hides it for the rest of that Dhaka calendar day.
 */
export function shouldShowPopupForCampaignState(params: {
  enabled: boolean;
  isCheckoutOpen: boolean;
  alreadyClaimed: boolean;
  state?: Partial<PopupSeenStateDoc> | null;
  todayDateKey?: string;
}): boolean {
  if (!params.enabled) return false;
  if (params.isCheckoutOpen) return false;
  if (params.alreadyClaimed) return false;
  if (params.state?.permanentlyHidden) return false;
  const today = params.todayDateKey || getDhakaDateKey();
  if (params.state?.dismissedDateKey === today) return false;
  if (params.state?.lastShownDateKey === today) return false;
  return true;
}

export function isValidSafeImageUrl(url?: string | null): boolean {
  const v = String(url || '').trim();
  if (!v) return false;
  if (v.startsWith('/') && !v.startsWith('//')) return true;
  if (/^https?:\/\//i.test(v)) return true;
  if (/^data:image\/(jpeg|jpg|png|webp);base64,/i.test(v)) return true;
  return false;
}
