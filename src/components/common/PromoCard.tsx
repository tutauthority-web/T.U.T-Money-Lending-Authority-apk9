import React, { useState } from "react";
import { ArrowRight, Clock, Crown, ShieldCheck, X } from "lucide-react";
import {
  PROMO_BANNERS,
  TIER_PRICING,
  formatDhakaDeadlineBn,
  sanitizePromoUrl,
  type MemberTierKey,
  type PromoCampaignId
} from "../../utils/promoNotificationEngine";

export interface PromoCardProps {
  id?: string;
  campaignId: PromoCampaignId;
  title: string;
  body: string;
  ctaLabel: string;
  bannerUrl?: string;
  targetUrl: string;
  tierAccent?: MemberTierKey;
  originalPrice?: number;
  discountedPrice?: number;
  discountPercent?: number;
  offerEndAt?: string | null;
  compact?: boolean;
  previewMode?: boolean;
  onAction?: (targetUrl: string, id?: string) => void;
  onDismiss?: (id?: string) => void;
}

const TIER_STYLES: Record<
  MemberTierKey,
  { border: string; accentText: string; ctaBg: string; ctaText: string; glow: string }
> = {
  bronze: {
    border: "border-amber-600/35",
    accentText: "text-amber-300",
    ctaBg: "bg-gradient-to-r from-amber-600 to-amber-500 hover:from-amber-500 hover:to-amber-400",
    ctaText: "text-slate-950",
    glow: "from-[#2b1e10] via-[#0c162b] to-[#080f1f]"
  },
  silver: {
    border: "border-slate-300/35",
    accentText: "text-slate-200",
    ctaBg: "bg-gradient-to-r from-slate-200 to-slate-100 hover:from-white hover:to-slate-200",
    ctaText: "text-slate-950",
    glow: "from-[#172236] via-[#0c162b] to-[#080f1f]"
  },
  gold: {
    border: "border-[#D4AF37]/45",
    accentText: "text-[#F0D27A]",
    ctaBg: "bg-gradient-to-r from-[#D4AF37] to-[#E5C158] hover:from-[#E5C158] hover:to-[#F0D27A]",
    ctaText: "text-[#080f1f]",
    glow: "from-[#231d0b] via-[#0c162b] to-[#080f1f]"
  }
};

export const PromoCard: React.FC<PromoCardProps> = ({
  id,
  campaignId,
  title,
  body,
  ctaLabel,
  bannerUrl,
  targetUrl,
  tierAccent = "silver",
  originalPrice,
  discountedPrice,
  discountPercent,
  offerEndAt,
  compact = false,
  previewMode = false,
  onAction,
  onDismiss
}) => {
  const [imgFailed, setImgFailed] = useState(false);
  const style = TIER_STYLES[tierAccent] || TIER_STYLES.silver;
  const tierLabel = TIER_PRICING[tierAccent]?.label || "Silver";
  const resolvedBanner =
    bannerUrl && bannerUrl.startsWith("/") ? bannerUrl : PROMO_BANNERS[campaignId];
  const safeUrl = sanitizePromoUrl(targetUrl);

  const hasValidDiscount =
    typeof discountPercent === "number" &&
    discountPercent > 0 &&
    typeof originalPrice === "number" &&
    originalPrice > 0 &&
    typeof discountedPrice === "number" &&
    discountedPrice < originalPrice;

  const hasRealDeadline =
    Boolean(offerEndAt) &&
    Number.isFinite(new Date(offerEndAt!).getTime()) &&
    new Date(offerEndAt!).getTime() > Date.now();

  const deadlineText = hasRealDeadline ? formatDhakaDeadlineBn(offerEndAt) : "";

  const handleCtaClick = () => {
    if (previewMode) return;
    if (onAction) {
      onAction(safeUrl, id);
    } else {
      window.dispatchEvent(
        new CustomEvent("tut-navigate-notification", {
          detail: { url: safeUrl }
        })
      );
    }
  };

  return (
    <div
      className={`relative overflow-hidden rounded-2xl border ${style.border} bg-[#0b1426] shadow-xl`}
    >
      {/* Top Banner Artwork */}
      <div className={`relative w-full ${compact ? "h-28" : "h-36 sm:h-40"} overflow-hidden bg-gradient-to-br ${style.glow}`}>
        {!imgFailed && resolvedBanner ? (
          <img
            src={resolvedBanner}
            alt={title}
            referrerPolicy="no-referrer"
            onError={() => setImgFailed(true)}
            className="h-full w-full object-cover object-right opacity-90"
          />
        ) : (
          <div className="flex h-full w-full items-center justify-end pr-6 opacity-25">
            <Crown className={`h-20 w-20 ${style.accentText}`} />
          </div>
        )}
        {/* Dark navy left scrim so Bengali text always stays crisp */}
        <div className="absolute inset-0 bg-gradient-to-r from-[#070f20] via-[#070f20]/85 to-transparent" />
        <div className="absolute inset-0 bg-gradient-to-t from-[#0b1426] via-transparent to-transparent" />

        {/* Dismiss Button */}
        {!previewMode && onDismiss && (
          <button
            type="button"
            onClick={() => onDismiss(id)}
            aria-label="বন্ধ করুন"
            className="absolute right-2.5 top-2.5 flex h-8 w-8 items-center justify-center rounded-full bg-slate-950/70 text-slate-300 backdrop-blur-sm transition hover:bg-slate-900 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        )}

        {/* Top Left Branding + Tier Label */}
        <div className="absolute left-4 top-3 flex items-center gap-2">
          <img
            src="/icon-192.png"
            alt="T.U.T."
            className="h-6 w-6 rounded-md border border-[#D4AF37]/40 bg-slate-950 object-cover"
          />
          <span className={`text-xs font-semibold tracking-wide ${style.accentText}`}>
            {tierLabel}
          </span>
          {hasValidDiscount && (
            <span className="rounded bg-[#D4AF37]/20 px-1.5 py-0.5 text-[11px] font-bold tabular-nums text-[#F0D27A]">
              -{discountPercent}%
            </span>
          )}
        </div>

        {/* Title Positioned Over Left Scrim */}
        <div className="absolute bottom-3 left-4 right-12">
          <h3 className={`${compact ? "text-[15px]" : "text-base sm:text-lg"} font-bold leading-snug text-white`}>
            {title}
          </h3>
        </div>
      </div>

      {/* Card Content */}
      <div className="space-y-3.5 px-4 pb-4 pt-2.5">
        <p className="text-[13px] leading-relaxed text-slate-300">{body}</p>

        {/* Honest Price Comparison Row */}
        {(hasValidDiscount || (typeof originalPrice === "number" && originalPrice > 0)) && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-800/90 bg-slate-950/60 px-3 py-2">
            <div className="flex items-baseline gap-2 tabular-nums">
              {hasValidDiscount ? (
                <>
                  <span className="text-sm text-slate-500 line-through">৳{originalPrice}</span>
                  <span className={`text-xl font-bold ${style.accentText}`}>৳{discountedPrice}</span>
                  <span className="text-[11px] text-slate-400">/মাস</span>
                </>
              ) : (
                <>
                  <span className={`text-lg font-bold ${style.accentText}`}>৳{originalPrice}</span>
                  <span className="text-[11px] text-slate-400">/মাস</span>
                </>
              )}
            </div>
            <div className="flex items-center gap-1 text-[11px] text-emerald-400/90">
              <ShieldCheck className="h-3.5 w-3.5" />
              <span>০% সুদ</span>
            </div>
          </div>
        )}

        {/* Real Admin Offer Deadline Only */}
        {deadlineText && (
          <div className="flex items-center gap-1.5 text-[11px] font-medium text-[#F0D27A]/90">
            <Clock className="h-3.5 w-3.5 shrink-0" />
            <span>{deadlineText.trim()}</span>
          </div>
        )}

        {/* Single Clear Primary CTA */}
        <button
          type="button"
          onClick={handleCtaClick}
          className={`flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-bold shadow-lg transition active:scale-[0.99] ${style.ctaBg} ${style.ctaText}`}
        >
          <span>{ctaLabel}</span>
          <ArrowRight className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
};
