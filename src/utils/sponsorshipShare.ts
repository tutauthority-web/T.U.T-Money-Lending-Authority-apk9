import { normalizeBangladeshWhatsapp } from './sponsorshipEngine';

export function getAppOrigin(): string {
  if (typeof window !== 'undefined' && window.location?.origin) {
    return window.location.origin;
  }
  return '';
}

export function buildSponsorRecordUrl(recordToken: string): string {
  return `${getAppOrigin()}/sponsor-record/${encodeURIComponent(recordToken)}`;
}

export function buildCampaignVerifyUrl(campaignId: string): string {
  return `${getAppOrigin()}/verify-coupon?campaign=${encodeURIComponent(campaignId)}`;
}

export function buildMerchantUrl(campaignTokenOrId: string): string {
  return `${getAppOrigin()}/merchant/${encodeURIComponent(campaignTokenOrId)}`;
}

export function buildAdvertiseUrl(): string {
  return `${getAppOrigin()}/advertise`;
}

/**
 * Full owner onboarding message in Bangla.
 * Includes PIN clearly marked as private. NEVER put this message on the public record page.
 */
export function buildSponsorOwnerShareMessage(params: {
  businessName: string;
  packageName: string;
  startDate: string;
  endDate: string;
  receiptNo?: string;
  merchantUrl?: string;
  recordUrl: string;
  verifyUrl: string;
  pin: string;
}): string {
  const lines = [
    `আসসালামু আলাইকুম!`,
    `আপনার "${params.businessName}" অফারটি T.U.T. Deals পেজে অনুমোদিত ও লাইভ হয়েছে।`,
    `প্যাকেজ: ${params.packageName}`,
    `মেয়াদ: ${params.startDate} থেকে ${params.endDate}`,
    params.receiptNo ? `রসিদ নম্বর: ${params.receiptNo}` : '',
    ``,
    params.merchantUrl ? `Merchant Mode (একবার PIN দিয়ে স্ক্যান ও ড্যাশবোর্ড):` : '',
    params.merchantUrl || '',
    params.merchantUrl ? `` : '',
    `স্থায়ী রেকর্ড ও রসিদ পেজ:`,
    params.recordUrl,
    ``,
    `কুপন যাচাই লিংক (বিকল্প):`,
    params.verifyUrl,
    ``,
    `গোপন Owner PIN: ${params.pin}`,
    `(গোপন PIN, কারো সঙ্গে শেয়ার করবেন না)`
  ].filter((line, idx, arr) => line !== '' || (idx > 0 && arr[idx - 1] !== ''));
  return lines.join('\n');
}

/**
 * Record-only message in Bangla (NO PIN included). Safe to share from record page / receipts.
 */
export function buildSponsorRecordShareMessage(params: {
  businessName: string;
  packageName: string;
  startDate: string;
  endDate: string;
  recordUrl: string;
}): string {
  return [
    `T.U.T. স্পনসরশিপ রেকর্ড — ${params.businessName}`,
    `প্যাকেজ: ${params.packageName}`,
    `মেয়াদ: ${params.startDate} থেকে ${params.endDate}`,
    `বিস্তারিত রেকর্ড ও রসিদ দেখুন:`,
    params.recordUrl
  ].join('\n');
}

export function buildAdvertiseShareMessage(advertiseUrl: string = buildAdvertiseUrl()): string {
  return [
    `T.U.T. Private Lending Authority-এর শিক্ষার্থী সদস্যদের কাছে আপনার হালাল ব্যবসার বিজ্ঞাপন দিন!`,
    `বিস্তারিত প্যাকেজ ও আবেদন ফর্ম:`,
    advertiseUrl
  ].join('\n');
}

export function buildWhatsappShareHref(message: string, rawPhone?: string): string {
  const digits = rawPhone ? normalizeBangladeshWhatsapp(rawPhone) : '';
  const encoded = encodeURIComponent(message);
  return digits ? `https://wa.me/${digits}?text=${encoded}` : `https://wa.me/?text=${encoded}`;
}

export async function copyTextSafely(text: string): Promise<boolean> {
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // fallback below
  }
  try {
    const el = document.createElement('textarea');
    el.value = text;
    el.style.position = 'fixed';
    el.style.opacity = '0';
    document.body.appendChild(el);
    el.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(el);
    return ok;
  } catch {
    return false;
  }
}

export type NativeShareResult = 'shared' | 'cancelled' | 'unsupported';

export async function triggerNativeShare(payload: {
  title: string;
  text: string;
  url?: string;
}): Promise<NativeShareResult> {
  if (typeof navigator === 'undefined' || typeof navigator.share !== 'function') {
    return 'unsupported';
  }
  try {
    await navigator.share({
      title: payload.title,
      text: payload.text,
      ...(payload.url ? { url: payload.url } : {})
    });
    return 'shared';
  } catch (err: any) {
    if (err?.name === 'AbortError') return 'cancelled';
    return 'unsupported';
  }
}
