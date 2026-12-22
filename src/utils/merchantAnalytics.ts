import { getDhakaDateKey } from './sponsorshipEngine';

export function extractManualFallbackCode(couponCode: string): string {
  const cleaned = String(couponCode || '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');
  if (cleaned.length <= 6) return cleaned;
  return cleaned.slice(-6);
}

export function extractMemberFirstName(rawName?: string | null): string {
  const clean = String(rawName || '')
    .trim()
    .replace(/\s+/g, ' ');
  if (!clean) return 'সদস্য';
  const first = clean.split(' ')[0];
  return first.slice(0, 28) || 'সদস্য';
}

export function computePercentDelta(current: number, previous: number): number | null {
  const cur = Math.max(0, Number(current) || 0);
  const prev = Math.max(0, Number(previous) || 0);
  if (prev === 0) {
    return cur > 0 ? 100 : null;
  }
  return Math.round(((cur - prev) / prev) * 100);
}

export function computeConversionFunnel(
  viewsRaw: number,
  claimsRaw: number,
  redeemedRaw: number
): {
  views: number;
  claims: number;
  redeemed: number;
  claimRate: number;
  visitRate: number;
  overallRate: number;
  claimsExceedViews: boolean;
} {
  const views = Math.max(0, Math.round(Number(viewsRaw) || 0));
  const claims = Math.max(0, Math.round(Number(claimsRaw) || 0));
  const redeemed = Math.max(0, Math.round(Number(redeemedRaw) || 0));

  const claimRateRaw = views > 0 ? (claims / views) * 100 : 0;
  const visitRateRaw = claims > 0 ? (redeemed / claims) * 100 : 0;
  const overallRateRaw = views > 0 ? (redeemed / views) * 100 : 0;

  // Never display impossible (>100% or NaN/negative) conversion numbers
  const round1 = (n: number) => Math.min(100, Math.max(0, Math.round(n * 10) / 10));

  return {
    views,
    claims,
    redeemed,
    claimRate: round1(claimRateRaw),
    visitRate: round1(visitRateRaw),
    overallRate: round1(overallRateRaw),
    claimsExceedViews: views > 0 && claims > views
  };
}

export function addDaysOffset(dateKey: string, deltaDays: number): string {
  const [y, m, d] = String(dateKey || getDhakaDateKey())
    .split('-')
    .map((n) => parseInt(n, 10));
  const dt = new Date(Date.UTC(y || 2026, (m || 1) - 1, d || 1));
  dt.setUTCDate(dt.getUTCDate() + deltaDays);
  return dt.toISOString().slice(0, 10);
}

const BN_WEEKDAYS = ['রবি', 'সোম', 'মঙ্গল', 'বুধ', 'বৃহঃ', 'শুক্র', 'শনি'];

export function buildLast7DaysKeys(todayDateKey: string = getDhakaDateKey()): Array<{
  dateKey: string;
  labelBn: string;
}> {
  const out: Array<{ dateKey: string; labelBn: string }> = [];
  for (let i = 6; i >= 0; i--) {
    const dk = addDaysOffset(todayDateKey, -i);
    const [y, m, d] = dk.split('-').map((n) => parseInt(n, 10));
    const dt = new Date(Date.UTC(y, m - 1, d));
    out.push({
      dateKey: dk,
      labelBn: `${BN_WEEKDAYS[dt.getUTCDay()]} ${d}`
    });
  }
  return out;
}

export function computeCampaignDaysProgress(
  startDate: string,
  endDate: string,
  todayDateKey: string = getDhakaDateKey()
): {
  totalDays: number;
  elapsedDays: number;
  remainingDays: number;
  progressPercent: number;
  isExpired: boolean;
} {
  const parse = (dk: string) => {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dk || '').slice(0, 10));
    if (!m) return null;
    return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  };
  const s = parse(startDate);
  const e = parse(endDate);
  const t = parse(todayDateKey);
  if (s === null || e === null || t === null || e < s) {
    return {
      totalDays: 0,
      elapsedDays: 0,
      remainingDays: 0,
      progressPercent: 0,
      isExpired: Boolean(endDate && todayDateKey > String(endDate).slice(0, 10))
    };
  }
  const dayMs = 86400000;
  const totalDays = Math.max(1, Math.round((e - s) / dayMs) + 1);
  const elapsedRaw = Math.floor((t - s) / dayMs) + 1;
  const elapsedDays = Math.min(totalDays, Math.max(0, elapsedRaw));
  const remainingDays = Math.max(0, Math.round((e - t) / dayMs));
  const isExpired = t > e;
  const progressPercent = isExpired ? 100 : Math.min(100, Math.max(0, Math.round((elapsedDays / totalDays) * 100)));

  return {
    totalDays,
    elapsedDays,
    remainingDays,
    progressPercent,
    isExpired
  };
}

export function formatBanglaTimeAgo(iso?: string | null, nowMs: number = Date.now()): string {
  if (!iso) return '—';
  const t = new Date(iso).getTime();
  if (Number.isNaN(t)) return '—';
  const diffSec = Math.max(0, Math.floor((nowMs - t) / 1000));
  if (diffSec < 60) return 'এইমাত্র';
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return `${mins} মি. আগে`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs} ঘ. আগে`;
  const days = Math.floor(hrs / 24);
  return `${days} দিন আগে`;
}

export function summarizeDeviceUserAgent(ua?: string | null): string {
  const s = String(ua || '').trim();
  if (!s) return 'অজানা ডিভাইস';
  const os = /Android/i.test(s)
    ? 'Android'
    : /iPhone/i.test(s)
    ? 'iPhone'
    : /iPad/i.test(s)
    ? 'iPad'
    : /Windows/i.test(s)
    ? 'Windows'
    : /Mac OS/i.test(s)
    ? 'Mac'
    : /Linux/i.test(s)
    ? 'Linux'
    : 'Device';
  const browser = /Edg\//i.test(s)
    ? 'Edge'
    : /Chrome\//i.test(s)
    ? 'Chrome'
    : /Firefox\//i.test(s)
    ? 'Firefox'
    : /Safari\//i.test(s)
    ? 'Safari'
    : 'Browser';
  return `${os} · ${browser}`;
}

export function formatCountdownMMSS(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const mm = String(Math.floor(s / 60)).padStart(2, '0');
  const ss = String(s % 60).padStart(2, '0');
  return `${mm}:${ss}`;
}

export function isoToDhakaDateKey(iso?: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso).slice(0, 10);
  return getDhakaDateKey(d);
}
