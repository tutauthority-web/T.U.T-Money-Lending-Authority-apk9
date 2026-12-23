import React, { useEffect, useMemo, useState } from "react";
import {
  BellRing,
  CheckCircle2,
  Clock,
  Edit3,
  Eye,
  Play,
  Plus,
  RefreshCw,
  Save,
  Send,
  ShieldCheck,
  Sparkles,
  Tag,
  Trash2,
  TrendingUp
} from "lucide-react";
import {
  Firestore,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  setDoc
} from "firebase/firestore";
import {
  DEFAULT_PROMO_SETTINGS,
  DEFAULT_PROMO_TEMPLATES,
  PROMO_BANNERS,
  PROMO_PLACEHOLDERS,
  TIER_PRICING,
  computeDiscountedPrice,
  formatDhakaDeadlineBn,
  renderPromoTemplate,
  type MemberTierKey,
  type PromoCampaignId,
  type PromoOffer,
  type PromoSegmentId,
  type PromoSentLogEntry,
  type PromoSettings,
  type PromoStatsBucket,
  type PromoTemplateVariant
} from "../../utils/promoNotificationEngine";
import { PromoCard } from "../common/PromoCard";

interface AdminPromotionsViewProps {
  db: Firestore;
  currentUser: any;
  adminName?: string;
  addToast: (title: string, body: string, type?: "info" | "success" | "warning") => void;
  logAuditEvent?: (action: string, details: string, severity?: "info" | "warning" | "critical") => Promise<void>;
}

const CAMPAIGN_META: Array<{ id: PromoCampaignId; title: string; subtitle: string }> = [
  {
    id: "subscription_purchase",
    title: "Subscription Purchase (All Non-Subscribers)",
    subtitle: "Reaches every Bronze/free member with segment-tailored Bangla copy & mandatory fallback"
  },
  {
    id: "expiry_renewal",
    title: "Expiry & Renewal Reminders",
    subtitle: "Reminds Silver/Gold members at 3 days, 1 day, and day 0 before expiry"
  },
  {
    id: "admin_offer",
    title: "Admin Time-Bound Offers",
    subtitle: "Sends real discounts only while an admin offer window is active (auto-stops on expiry)"
  },
  {
    id: "deposit_reminder",
    title: "Flexible Deposit Reminders",
    subtitle: "Low balance or 14+ days idle (max 1/week, never if deposited today)"
  },
  {
    id: "savings_installment",
    title: "Amanah Savings Installment Alerts",
    subtitle: "Day before due date & once day after missed (never pitches starting savings to active savers)"
  }
];

const SEGMENT_LABELS: Record<PromoSegmentId, { label: string; campaignId: PromoCampaignId; tier: MemberTierKey }> = {
  near_limit: { label: "Near Loan Limit", campaignId: "subscription_purchase", tier: "silver" },
  good_repayment: { label: "Good Repayment History", campaignId: "subscription_purchase", tier: "silver" },
  depositor_saver: { label: "Depositor / Active Saver", campaignId: "subscription_purchase", tier: "silver" },
  new_member: { label: "New Member (Day 2 & 7)", campaignId: "subscription_purchase", tier: "silver" },
  dormant: { label: "Dormant (21+ Days)", campaignId: "subscription_purchase", tier: "silver" },
  general: { label: "General Fallback (All Bronze)", campaignId: "subscription_purchase", tier: "silver" },
  expiry_3d: { label: "Expiry — 3 Days Left", campaignId: "expiry_renewal", tier: "silver" },
  expiry_1d: { label: "Expiry — 1 Day Left", campaignId: "expiry_renewal", tier: "silver" },
  expiry_0d: { label: "Expiry — Today (Day 0)", campaignId: "expiry_renewal", tier: "gold" },
  offer_active: { label: "Active Admin Offer", campaignId: "admin_offer", tier: "silver" },
  deposit_low: { label: "Deposit — Low Balance", campaignId: "deposit_reminder", tier: "silver" },
  deposit_idle: { label: "Deposit — Idle 14+ Days", campaignId: "deposit_reminder", tier: "silver" },
  savings_due_tomorrow: { label: "Savings — Due Tomorrow", campaignId: "savings_installment", tier: "gold" },
  savings_missed_yesterday: { label: "Savings — Missed Yesterday", campaignId: "savings_installment", tier: "gold" }
};

type SubTab = "campaigns" | "offers" | "templates" | "stats";

interface LastCronRunInfo {
  lastRunAt: string | null;
  lastRunSource: string;
  lastRunMethod?: string | null;
  lastRunDhakaDate?: string | null;
  lastRunDhakaHour?: number | null;
  lastRunEvaluated?: number;
  lastRunSent?: number;
  lastRunInAppCreated?: number;
  lastRunSkippedCapOrDedupe?: number;
  lastRunQuietDeferred?: number;
  lastRunSkipped?: string | null;
}

interface SchedulerStatus {
  cronSchedule: string;
  cronEndpoint: string;
  timezone: string;
  cronSecretConfigured: boolean;
  serviceAccountConfigured?: boolean;
  runnerConfigured: boolean;
  webPushConfigured: boolean;
  lastCronRun?: LastCronRunInfo | null;
}

function formatCronSourceLabel(source?: string | null): string {
  switch ((source || "").toLowerCase()) {
    case "vercel_cron":
      return "Vercel Daily Cron";
    case "cron_job_org":
      return "cron-job.org (External)";
    case "admin_manual":
      return "Manual Admin Run";
    case "external_cron":
      return "External Cron (Bearer)";
    default:
      return source || "Unknown";
  }
}

function formatDhakaTimestamp(iso?: string | null): string {
  if (!iso) return "Never";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  try {
    return new Intl.DateTimeFormat("en-GB", {
      timeZone: "Asia/Dhaka",
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      hour12: true
    }).format(d) + " (Dhaka)";
  } catch {
    return d.toLocaleString();
  }
}

export const AdminPromotionsView: React.FC<AdminPromotionsViewProps> = ({
  db,
  currentUser,
  adminName = "Admin",
  addToast,
  logAuditEvent
}) => {
  const [activeTab, setActiveTab] = useState<SubTab>("campaigns");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [runningCron, setRunningCron] = useState(false);
  const [sendingTest, setSendingTest] = useState(false);

  const [settings, setSettings] = useState<PromoSettings>(DEFAULT_PROMO_SETTINGS);
  const [offers, setOffers] = useState<PromoOffer[]>([]);
  const [stats, setStats] = useState<PromoStatsBucket[]>([]);
  const [logs, setLogs] = useState<PromoSentLogEntry[]>([]);
  const [statusInfo, setStatusInfo] = useState<SchedulerStatus | null>(null);
  const [fallbackCronRun, setFallbackCronRun] = useState<LastCronRunInfo | null>(null);
  const [lastRunResult, setLastRunResult] = useState<Record<string, any> | null>(null);

  // Offer Form State
  const [editingOfferId, setEditingOfferId] = useState<string | null>(null);
  const [offerTitle, setOfferTitle] = useState("");
  const [offerTitleBn, setOfferTitleBn] = useState("");
  const [offerDescBn, setOfferDescBn] = useState("");
  const [offerDiscount, setOfferDiscount] = useState<number>(20);
  const [offerEligibleTiers, setOfferEligibleTiers] = useState<MemberTierKey[]>(["bronze", "silver"]);
  const [offerAppliesTo, setOfferAppliesTo] = useState<"silver" | "gold" | "all">("all");
  const [offerTargetTier, setOfferTargetTier] = useState<"silver" | "gold">("silver");
  const [offerStartAt, setOfferStartAt] = useState(() => new Date().toISOString().slice(0, 16));
  const [offerEndAt, setOfferEndAt] = useState(() => new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 16));
  const [offerActive, setOfferActive] = useState(true);

  // Templates & Preview State
  const [selectedSegment, setSelectedSegment] = useState<PromoSegmentId>("near_limit");
  const [selectedVariantIdx, setSelectedVariantIdx] = useState<number>(0);

  const getToken = async (): Promise<string | null> => {
    try {
      return currentUser?.getIdToken ? await currentUser.getIdToken() : null;
    } catch {
      return null;
    }
  };

  const loadAll = async () => {
    setLoading(true);
    try {
      const [settingsSnap, cronStatusSnap, offersSnap, statsSnap, logsSnap] = await Promise.all([
        getDoc(doc(db, "promo_settings", "default")).catch(() => null),
        getDoc(doc(db, "promo_settings", "cron_status")).catch(() => null),
        getDocs(query(collection(db, "promo_offers"), limit(25))).catch(() => null),
        getDocs(query(collection(db, "promo_stats"), limit(50))).catch(() => null),
        getDocs(query(collection(db, "promo_sent_log"), orderBy("sentAt", "desc"), limit(25))).catch(() => null)
      ]);

      if (cronStatusSnap && cronStatusSnap.exists()) {
        const rawCron = cronStatusSnap.data() as LastCronRunInfo;
        setFallbackCronRun({
          lastRunAt: typeof rawCron.lastRunAt === "string" ? rawCron.lastRunAt : null,
          lastRunSource: typeof rawCron.lastRunSource === "string" ? rawCron.lastRunSource : "external_cron",
          lastRunMethod: typeof rawCron.lastRunMethod === "string" ? rawCron.lastRunMethod : null,
          lastRunDhakaDate: typeof rawCron.lastRunDhakaDate === "string" ? rawCron.lastRunDhakaDate : null,
          lastRunDhakaHour: Number.isFinite(Number(rawCron.lastRunDhakaHour)) ? Number(rawCron.lastRunDhakaHour) : null,
          lastRunEvaluated: Number(rawCron.lastRunEvaluated || 0),
          lastRunSent: Number(rawCron.lastRunSent || 0),
          lastRunInAppCreated: Number(rawCron.lastRunInAppCreated || 0),
          lastRunSkippedCapOrDedupe: Number(rawCron.lastRunSkippedCapOrDedupe || 0),
          lastRunQuietDeferred: Number(rawCron.lastRunQuietDeferred || 0),
          lastRunSkipped: typeof rawCron.lastRunSkipped === "string" ? rawCron.lastRunSkipped : null
        });
      }

      if (settingsSnap && settingsSnap.exists()) {
        const raw = settingsSnap.data() as Partial<PromoSettings>;
        setSettings({
          ...DEFAULT_PROMO_SETTINGS,
          ...raw,
          campaigns: {
            ...DEFAULT_PROMO_SETTINGS.campaigns,
            ...(raw.campaigns || {})
          },
          templates: {
            ...DEFAULT_PROMO_TEMPLATES,
            ...(raw.templates || {})
          }
        });
      }

      if (offersSnap) {
        const loadedOffers = offersSnap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<PromoOffer, "id">)
        }));
        loadedOffers.sort((a, b) => new Date(b.startAt || 0).getTime() - new Date(a.startAt || 0).getTime());
        setOffers(loadedOffers);
      }

      if (statsSnap) {
        setStats(statsSnap.docs.map((d) => d.data() as PromoStatsBucket));
      }

      if (logsSnap) {
        setLogs(logsSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<PromoSentLogEntry, "id">) })));
      }

      const token = await getToken();
      if (token) {
        const resp = await fetch("/api/promotions/status", {
          headers: { Authorization: `Bearer ${token}` }
        }).catch(() => null);
        if (resp?.ok) {
          setStatusInfo((await resp.json()) as SchedulerStatus);
        }
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAll();
  }, [db]);

  const handleSaveSettings = async () => {
    setSaving(true);
    try {
      const payload: PromoSettings = {
        ...settings,
        updatedAt: new Date().toISOString(),
        updatedBy: adminName
      };
      await setDoc(doc(db, "promo_settings", "default"), payload);
      await logAuditEvent?.("promo_settings_updated", `Updated promotional notification settings by ${adminName}`, "info");
      addToast("Saved", "Promotional settings saved successfully.", "success");
    } catch (err: any) {
      addToast("Save Failed", err?.message || "Could not save settings.", "warning");
    } finally {
      setSaving(false);
    }
  };

  const handleRunCronNow = async (dryRun: boolean) => {
    setRunningCron(true);
    setLastRunResult(null);
    try {
      const token = await getToken();
      if (!token) {
        addToast("Auth Required", "Please sign in as admin to run promotional checks.", "warning");
        return;
      }
      const resp = await fetch("/api/promotions/cron", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({ dryRun, forceNow: !dryRun })
      });
      const json = await resp.json().catch(() => ({}));
      setLastRunResult(json);
      if (!resp.ok || json.success === false) {
        addToast("Run Notice", json.message || json.error || "Check completed with notices.", "warning");
      } else {
        addToast(
          dryRun ? "Dry Run Complete" : "Promotions Dispatched",
          `Evaluated ${json.evaluated ?? 0}, Sent ${json.sent ?? 0}, Quiet deferred ${json.deferredQuietHours ?? 0}.`,
          "success"
        );
        if (!dryRun) await loadAll();
      }
    } catch (err: any) {
      addToast("Error", err?.message || "Failed to execute promotional run.", "warning");
    } finally {
      setRunningCron(false);
    }
  };

  const resetOfferForm = () => {
    setEditingOfferId(null);
    setOfferTitle("");
    setOfferTitleBn("");
    setOfferDescBn("");
    setOfferDiscount(20);
    setOfferEligibleTiers(["bronze", "silver"]);
    setOfferAppliesTo("all");
    setOfferTargetTier("silver");
    setOfferStartAt(new Date().toISOString().slice(0, 16));
    setOfferEndAt(new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 16));
    setOfferActive(true);
  };

  const handleSaveOffer = async () => {
    if (!offerTitle.trim()) {
      addToast("Title Required", "Enter an offer title.", "warning");
      return;
    }
    if (offerEligibleTiers.length === 0) {
      addToast("Select Tiers", "Choose at least one eligible tier (e.g., Bronze).", "warning");
      return;
    }
    const startIso = new Date(offerStartAt).toISOString();
    const endIso = new Date(offerEndAt).toISOString();
    if (new Date(endIso).getTime() <= new Date(startIso).getTime()) {
      addToast("Invalid Dates", "End date must be after start date.", "warning");
      return;
    }

    const id = editingOfferId || `offer_${Date.now()}`;
    const payload: PromoOffer = {
      id,
      title: offerTitle.trim(),
      titleBn: offerTitleBn.trim() || undefined,
      descriptionBn: offerDescBn.trim() || undefined,
      discountPercent: Math.max(1, Math.min(90, Number(offerDiscount || 0))),
      eligibleTiers: offerEligibleTiers,
      appliesTo: offerAppliesTo,
      targetTier: offerAppliesTo === "gold" ? "gold" : offerAppliesTo === "silver" ? "silver" : offerTargetTier,
      startAt: startIso,
      endAt: endIso,
      active: offerActive,
      bannerUrl: PROMO_BANNERS.admin_offer,
      createdAt: editingOfferId ? offers.find((o) => o.id === editingOfferId)?.createdAt || new Date().toISOString() : new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      updatedBy: adminName
    };
    const cleaned = Object.fromEntries(Object.entries(payload).filter(([, v]) => v !== undefined));

    setSaving(true);
    try {
      await setDoc(doc(db, "promo_offers", id), cleaned);
      await logAuditEvent?.("promo_offer_saved", `Saved offer "${payload.title}" (${payload.discountPercent}%)`, "info");
      addToast("Offer Saved", `"${payload.title}" is ready.`, "success");
      resetOfferForm();
      await loadAll();
    } catch (err: any) {
      addToast("Error", err?.message || "Failed to save offer.", "warning");
    } finally {
      setSaving(false);
    }
  };

  const handleToggleOffer = async (offer: PromoOffer) => {
    try {
      await setDoc(
        doc(db, "promo_offers", offer.id),
        { ...offer, active: !offer.active, updatedAt: new Date().toISOString(), updatedBy: adminName }
      );
      await loadAll();
    } catch (err: any) {
      addToast("Error", err?.message || "Could not update offer.", "warning");
    }
  };

  const handleDeleteOffer = async (offerId: string) => {
    try {
      await deleteDoc(doc(db, "promo_offers", offerId));
      addToast("Deleted", "Offer removed.", "info");
      await loadAll();
    } catch (err: any) {
      addToast("Error", err?.message || "Could not delete offer.", "warning");
    }
  };

  const currentVariants: PromoTemplateVariant[] = useMemo(() => {
    const existing = settings.templates?.[selectedSegment];
    if (Array.isArray(existing) && existing.length > 0) return existing;
    return DEFAULT_PROMO_TEMPLATES[selectedSegment] || DEFAULT_PROMO_TEMPLATES.general;
  }, [settings.templates, selectedSegment]);

  const activeVariant: PromoTemplateVariant =
    currentVariants[selectedVariantIdx] || currentVariants[0] || { title: "", body: "", ctaLabel: "দেখুন" };

  const updateVariantField = (field: keyof PromoTemplateVariant, value: string) => {
    const nextList = [...currentVariants];
    nextList[selectedVariantIdx] = {
      ...nextList[selectedVariantIdx],
      [field]: value
    };
    setSettings((prev) => ({
      ...prev,
      templates: {
        ...prev.templates,
        [selectedSegment]: nextList
      }
    }));
  };

  // Sample realistic preview data using REAL tier pricing
  const previewModel = useMemo(() => {
    const segMeta = SEGMENT_LABELS[selectedSegment];
    const activeSampleOffer = offers.find((o) => o.active && new Date(o.endAt).getTime() > Date.now());
    const targetTier: MemberTierKey = segMeta.tier;
    const orig = TIER_PRICING[targetTier].monthly;
    const pct =
      selectedSegment === "offer_active"
        ? activeSampleOffer?.discountPercent || 20
        : selectedSegment === "new_member"
        ? settings.welcomeDiscountPercent || 0
        : 0;
    const finalPrice = computeDiscountedPrice(orig, pct);
    const deadlineText =
      selectedSegment === "offer_active" && activeSampleOffer
        ? formatDhakaDeadlineBn(activeSampleOffer.endAt)
        : "";
    const vars = {
      name: "তাহসিন",
      tier: "Bronze",
      limit: TIER_PRICING.bronze.limit,
      nextTier: TIER_PRICING[targetTier].label,
      nextLimit: TIER_PRICING[targetTier].limit,
      price: finalPrice,
      originalPrice: orig,
      discount: pct > 0 ? ` এখন ${pct}% ছাড়ে!` : "",
      deadline: deadlineText,
      planName: "Eid Gift",
      amount: 50,
      balance: 40
    };
    return {
      campaignId: segMeta.campaignId,
      bannerUrl: PROMO_BANNERS[segMeta.campaignId],
      title: renderPromoTemplate(activeVariant.title, vars),
      body: renderPromoTemplate(activeVariant.body, vars),
      ctaLabel: renderPromoTemplate(activeVariant.ctaLabel, vars) || "দেখুন",
      tierAccent: targetTier,
      originalPrice: segMeta.campaignId === "subscription_purchase" || segMeta.campaignId === "expiry_renewal" || segMeta.campaignId === "admin_offer" ? orig : undefined,
      discountedPrice: finalPrice,
      discountPercent: pct,
      offerEndAt: selectedSegment === "offer_active" && activeSampleOffer ? activeSampleOffer.endAt : null,
      targetUrl:
        segMeta.campaignId === "deposit_reminder"
          ? "/?action=deposit"
          : segMeta.campaignId === "savings_installment"
          ? "/?action=view_savings"
          : `/?tab=subscription&tier=${targetTier}`
    };
  }, [selectedSegment, activeVariant, offers, settings.welcomeDiscountPercent]);

  const handleSendTestPush = async () => {
    setSendingTest(true);
    try {
      const token = await getToken();
      if (!token) return;
      const resp = await fetch("/api/promotions/send-test", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({
          title: previewModel.title,
          body: previewModel.body,
          url: previewModel.targetUrl,
          image: previewModel.bannerUrl,
          actions: [
            { action: "open_promo", title: previewModel.ctaLabel },
            { action: "dismiss_later", title: "পরে দেখব" }
          ]
        })
      });
      const json = await resp.json().catch(() => ({}));
      if (resp.ok && json.success) {
        addToast("Test Push Sent", `Delivered to ${json.sentCount} admin device(s).`, "success");
      } else {
        addToast("Test Push Notice", json.message || json.error || "Could not send test push.", "warning");
      }
    } finally {
      setSendingTest(false);
    }
  };

  const campaignStats = useMemo(() => stats.filter((s) => s.type === "campaign"), [stats]);
  const segmentStats = useMemo(() => stats.filter((s) => s.type === "segment"), [stats]);

  const totals = useMemo(() => {
    return campaignStats.reduce(
      (acc, s) => ({
        sent: acc.sent + Number(s.sent || 0),
        clicked: acc.clicked + Number(s.clicked || 0),
        purchased: acc.purchased + Number(s.purchased || 0),
        renewed: acc.renewed + Number(s.renewed || 0)
      }),
      { sent: 0, clicked: 0, purchased: 0, renewed: 0 }
    );
  }, [campaignStats]);

  if (loading) {
    return (
      <div className="flex items-center justify-center py-16 text-sm text-slate-400">
        <RefreshCw className="mr-2 h-4 w-4 animate-spin text-amber-400" />
        Loading promotional console...
      </div>
    );
  }

  return (
    <div className="space-y-6 pb-24">
      {/* Header Banner */}
      <div className="flex flex-col gap-3 rounded-2xl border border-[#D4AF37]/25 bg-[#0b1426] p-5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex items-center gap-2 text-amber-300">
            <BellRing className="h-5 w-5" />
            <h2 className="text-lg font-bold text-white">Automated Promotional Notifications</h2>
          </div>
          <p className="mt-1 text-xs text-slate-400">
            Rich dark-navy &amp; gold push + in-app cards built on your existing notification engine. Transactional alerts stay exempt.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => handleRunCronNow(true)}
            disabled={runningCron}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900 px-3.5 py-2 text-xs font-semibold text-slate-200 transition hover:bg-slate-800 disabled:opacity-50"
          >
            <Eye className="h-3.5 w-3.5" />
            Dry Run
          </button>
          <button
            type="button"
            onClick={() => handleRunCronNow(false)}
            disabled={runningCron}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-amber-500 px-3.5 py-2 text-xs font-bold text-slate-950 transition hover:bg-amber-400 disabled:opacity-50"
          >
            <Play className="h-3.5 w-3.5" />
            {runningCron ? "Running..." : "Run Check Now"}
          </button>
        </div>
      </div>

      {/* Sub-navigation Tabs */}
      <div className="flex gap-2 overflow-x-auto pb-1">
        {(
          [
            { id: "campaigns", label: "Campaigns", icon: Sparkles },
            { id: "offers", label: `Offers (${offers.length})`, icon: Tag },
            { id: "templates", label: "Templates & Preview", icon: Edit3 },
            { id: "stats", label: "Stats & Log", icon: TrendingUp }
          ] as Array<{ id: SubTab; label: string; icon: React.ComponentType<any> }>
        ).map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`inline-flex min-h-[42px] shrink-0 items-center gap-2 rounded-xl border px-4 py-2 text-xs font-semibold transition ${
                active
                  ? "border-amber-400/50 bg-[#132247] text-amber-300"
                  : "border-slate-800 bg-[#0b1426] text-slate-400 hover:text-white"
              }`}
            >
              <Icon className="h-4 w-4" />
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* Last Run Summary */}
      {lastRunResult && (
        <div className="rounded-xl border border-slate-700 bg-slate-900/70 p-4 text-xs text-slate-300">
          <div className="mb-1 font-semibold text-white">Last Manual Run Summary</div>
          <div className="flex flex-wrap gap-x-5 gap-y-1 tabular-nums">
            <span>Evaluated: {lastRunResult.evaluated ?? 0}</span>
            <span className="text-emerald-400">Sent: {lastRunResult.sent ?? 0}</span>
            <span>In-App Cards: {lastRunResult.inAppCreated ?? 0}</span>
            <span>Quiet Deferred: {lastRunResult.deferredQuietHours ?? 0}</span>
            <span>Cap/Dedupe Skipped: {lastRunResult.skippedCapOrDedupe ?? 0}</span>
            <span>Opt-out Skipped: {lastRunResult.skippedOptOut ?? 0}</span>
            <span>Staggered Later: {lastRunResult.skippedStagger ?? 0}</span>
          </div>
          {lastRunResult.message && <p className="mt-1.5 text-amber-300">{lastRunResult.message}</p>}
        </div>
      )}

      {/* TAB 1: CAMPAIGNS & SCHEDULER */}
      {activeTab === "campaigns" && (
        <div className="grid gap-5 lg:grid-cols-3">
          <div className="space-y-4 lg:col-span-2">
            <div className="rounded-2xl border border-slate-800 bg-[#0b1426] p-5">
              <div className="mb-4 flex items-center justify-between border-b border-slate-800 pb-3">
                <div>
                  <h3 className="text-sm font-bold text-white">Master Switch &amp; Campaigns</h3>
                  <p className="text-xs text-slate-400">Shared anti-spam caps apply across all promo types combined.</p>
                </div>
                <label className="flex cursor-pointer items-center gap-2 text-xs font-semibold text-slate-200">
                  <input
                    type="checkbox"
                    checked={settings.enabled}
                    onChange={(e) => setSettings((p) => ({ ...p, enabled: e.target.checked }))}
                    className="h-4 w-4 accent-amber-500"
                  />
                  System Active
                </label>
              </div>

              <div className="divide-y divide-slate-800/80">
                {CAMPAIGN_META.map((c) => (
                  <div key={c.id} className="flex items-start justify-between gap-4 py-3.5">
                    <div className="flex items-start gap-3">
                      <img
                        src={PROMO_BANNERS[c.id]}
                        alt={c.title}
                        className="hidden h-11 w-20 shrink-0 rounded-lg border border-slate-700 object-cover sm:block"
                      />
                      <div>
                        <div className="text-sm font-semibold text-white">{c.title}</div>
                        <div className="text-xs text-slate-400">{c.subtitle}</div>
                      </div>
                    </div>
                    <input
                      type="checkbox"
                      checked={settings.campaigns[c.id]}
                      onChange={(e) =>
                        setSettings((p) => ({
                          ...p,
                          campaigns: { ...p.campaigns, [c.id]: e.target.checked }
                        }))
                      }
                      className="mt-1 h-5 w-5 shrink-0 cursor-pointer accent-amber-500"
                    />
                  </div>
                ))}
              </div>
            </div>

            <div className="rounded-2xl border border-slate-800 bg-[#0b1426] p-5">
              <h3 className="mb-4 text-sm font-bold text-white">Caps, Quiet Hours &amp; Defaults</h3>
              <div className="grid gap-4 sm:grid-cols-2">
                <label className="block space-y-1 text-xs">
                  <span className="text-slate-400">Welcome Discount % (Day 2 &amp; Day 7)</span>
                  <input
                    type="number"
                    min={0}
                    max={90}
                    value={settings.welcomeDiscountPercent}
                    onChange={(e) =>
                      setSettings((p) => ({ ...p, welcomeDiscountPercent: Number(e.target.value || 0) }))
                    }
                    className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-sm text-white tabular-nums"
                  />
                </label>
                <label className="block space-y-1 text-xs">
                  <span className="text-slate-400">Low Flexible Balance Threshold (৳)</span>
                  <input
                    type="number"
                    min={10}
                    value={settings.lowBalanceThreshold}
                    onChange={(e) =>
                      setSettings((p) => ({ ...p, lowBalanceThreshold: Number(e.target.value || 100) }))
                    }
                    className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-sm text-white tabular-nums"
                  />
                </label>
                <label className="block space-y-1 text-xs">
                  <span className="text-slate-400">Max Promo Pushes / Day (Dhaka)</span>
                  <input
                    type="number"
                    min={1}
                    max={5}
                    value={settings.maxPerDay}
                    onChange={(e) => setSettings((p) => ({ ...p, maxPerDay: Number(e.target.value || 1) }))}
                    className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-sm text-white tabular-nums"
                  />
                </label>
                <label className="block space-y-1 text-xs">
                  <span className="text-slate-400">Max Promo Pushes / Week (Dhaka)</span>
                  <input
                    type="number"
                    min={1}
                    max={14}
                    value={settings.maxPerWeek}
                    onChange={(e) => setSettings((p) => ({ ...p, maxPerWeek: Number(e.target.value || 3) }))}
                    className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-sm text-white tabular-nums"
                  />
                </label>
              </div>
              <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-800 bg-slate-950/70 px-3.5 py-2.5 text-xs text-slate-300">
                <div className="flex items-center gap-2">
                  <Clock className="h-4 w-4 text-amber-400" />
                  <span>Quiet hours: 10:00 PM – 8:00 AM (Asia/Dhaka). Deferred automatically to morning.</span>
                </div>
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={settings.staggerEnabled}
                    onChange={(e) => setSettings((p) => ({ ...p, staggerEnabled: e.target.checked }))}
                    className="accent-amber-500"
                  />
                  Stagger batches
                </label>
              </div>
              <button
                type="button"
                onClick={handleSaveSettings}
                disabled={saving}
                className="mt-5 inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-amber-500 px-5 py-2.5 text-sm font-bold text-slate-950 transition hover:bg-amber-400 disabled:opacity-50"
              >
                <Save className="h-4 w-4" />
                {saving ? "Saving..." : "Save Campaign Settings"}
              </button>
            </div>
          </div>

          {/* Right Column: Scheduler Readiness & Pricing Truth */}
          <div className="space-y-4">
            <div className="rounded-2xl border border-slate-800 bg-[#0b1426] p-5">
              <div className="mb-3 flex items-center gap-2 text-sm font-bold text-white">
                <Clock className="h-4 w-4 text-amber-400" />
                Automated Scheduler
              </div>
              <p className="text-xs leading-relaxed text-slate-400">
                Daily backup on <span className="font-mono text-slate-200">Vercel Cron</span> (<span className="font-mono text-amber-300">{statusInfo?.cronSchedule || "0 3 * * *"}</span> = 09:00 AM Dhaka) and supports hourly external calls (e.g. <span className="font-mono text-slate-200">cron-job.org</span>) to <span className="font-mono text-slate-200">/api/promotions/cron</span> with <span className="font-mono text-slate-200">Bearer CRON_SECRET</span>.
              </p>
              {(() => {
                const lastRun = statusInfo?.lastCronRun || fallbackCronRun;
                return (
                  <div className="mt-3 rounded-xl border border-slate-800 bg-slate-950/90 px-3 py-2.5 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-slate-300">Last Cron Run</span>
                      <span className={lastRun?.lastRunAt ? "text-emerald-400 font-semibold" : "text-slate-500"}>
                        {lastRun?.lastRunAt ? formatCronSourceLabel(lastRun.lastRunSource) : "No runs logged yet"}
                      </span>
                    </div>
                    {lastRun?.lastRunAt && (
                      <>
                        <div className="mt-1 text-[11px] text-slate-200 tabular-nums">
                          {formatDhakaTimestamp(lastRun.lastRunAt)}
                        </div>
                        <div className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-[11px] text-slate-400 tabular-nums">
                          <span>Eval: {lastRun.lastRunEvaluated ?? 0}</span>
                          <span>Sent: {lastRun.lastRunSent ?? 0}</span>
                          <span>Deduped: {lastRun.lastRunSkippedCapOrDedupe ?? 0}</span>
                          {lastRun.lastRunSkipped && (
                            <span className="text-amber-300">({lastRun.lastRunSkipped})</span>
                          )}
                        </div>
                      </>
                    )}
                  </div>
                );
              })()}
              <div className="mt-4 space-y-2 text-xs">
                <div className="flex items-center justify-between rounded-lg bg-slate-950 px-3 py-2">
                  <span className="text-slate-400">CRON_SECRET</span>
                  <span className={statusInfo?.cronSecretConfigured ? "font-semibold text-emerald-400" : "text-amber-300"}>
                    {statusInfo?.cronSecretConfigured ? "Ready" : "Missing env"}
                  </span>
                </div>
                <div className="flex items-center justify-between rounded-lg bg-slate-950 px-3 py-2">
                  <span className="text-slate-400">FIREBASE_SERVICE_ACCOUNT_JSON</span>
                  <span className={statusInfo?.serviceAccountConfigured ? "font-semibold text-emerald-400" : "text-amber-300"}>
                    {statusInfo?.serviceAccountConfigured ? "Ready" : "Missing env"}
                  </span>
                </div>
                <div className="flex items-center justify-between rounded-lg bg-slate-950 px-3 py-2">
                  <span className="text-slate-400">Runner Status</span>
                  <span className={statusInfo?.runnerConfigured ? "font-semibold text-emerald-400" : "text-amber-300"}>
                    {statusInfo?.runnerConfigured ? "Ready" : "Not configured"}
                  </span>
                </div>
                <div className="flex items-center justify-between rounded-lg bg-slate-950 px-3 py-2">
                  <span className="text-slate-400">Web Push Keys</span>
                  <span className={statusInfo?.webPushConfigured ? "font-semibold text-emerald-400" : "text-amber-300"}>
                    {statusInfo?.webPushConfigured ? "Ready" : "Missing env"}
                  </span>
                </div>
              </div>
            </div>

            <div className="rounded-2xl border border-slate-800 bg-[#0b1426] p-5">
              <div className="mb-3 flex items-center gap-2 text-sm font-bold text-white">
                <ShieldCheck className="h-4 w-4 text-emerald-400" />
                Verified Tier Pricing
              </div>
              <div className="space-y-2 text-xs tabular-nums">
                {(["bronze", "silver", "gold"] as MemberTierKey[]).map((tierKey) => (
                  <div key={tierKey} className="flex items-center justify-between rounded-lg bg-slate-950 px-3 py-2">
                    <span className="font-semibold text-slate-200">{TIER_PRICING[tierKey].label}</span>
                    <span className="text-slate-400">
                      ৳{TIER_PRICING[tierKey].monthly}/mo · Limit ৳{TIER_PRICING[tierKey].limit}
                    </span>
                  </div>
                ))}
              </div>
              <p className="mt-3 text-[11px] text-slate-500">
                Copy always pulls these real figures and only displays deadlines when an active admin offer end time exists.
              </p>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: OFFERS */}
      {activeTab === "offers" && (
        <div className="grid gap-5 lg:grid-cols-2">
          <div className="rounded-2xl border border-slate-800 bg-[#0b1426] p-5">
            <h3 className="mb-4 flex items-center gap-2 text-sm font-bold text-white">
              <Plus className="h-4 w-4 text-amber-400" />
              {editingOfferId ? "Edit Time-Bound Offer" : "Create Time-Bound Offer"}
            </h3>
            <div className="space-y-3 text-xs">
              <input
                type="text"
                placeholder="Offer Title (e.g., Ramadan Special 20% Off)"
                value={offerTitle}
                onChange={(e) => setOfferTitle(e.target.value)}
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-sm text-white"
              />
              <input
                type="text"
                placeholder="Bangla Notification Title (optional)"
                value={offerTitleBn}
                onChange={(e) => setOfferTitleBn(e.target.value)}
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-sm text-white"
              />
              <textarea
                placeholder="Bangla Notification Description (optional)"
                value={offerDescBn}
                onChange={(e) => setOfferDescBn(e.target.value)}
                rows={2}
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-sm text-white"
              />
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <label className="block space-y-1">
                  <span className="text-slate-400">Discount %</span>
                  <input
                    type="number"
                    min={1}
                    max={90}
                    value={offerDiscount}
                    onChange={(e) => setOfferDiscount(Number(e.target.value || 10))}
                    className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white tabular-nums"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="text-slate-400">Applies To (Pricing)</span>
                  <select
                    value={offerAppliesTo}
                    onChange={(e) => {
                      const val = e.target.value === "silver" ? "silver" : e.target.value === "gold" ? "gold" : "all";
                      setOfferAppliesTo(val);
                      if (val === "silver" || val === "gold") setOfferTargetTier(val);
                    }}
                    className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
                  >
                    <option value="all">All Subscriptions (Silver &amp; Gold)</option>
                    <option value="silver">Silver Only (৳50/mo)</option>
                    <option value="gold">Gold Only (৳100/mo)</option>
                  </select>
                </label>
                <label className="block space-y-1">
                  <span className="text-slate-400">Promoted Tier (Notification)</span>
                  <select
                    value={offerTargetTier}
                    onChange={(e) => setOfferTargetTier(e.target.value === "gold" ? "gold" : "silver")}
                    disabled={offerAppliesTo !== "all"}
                    className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white disabled:opacity-60"
                  >
                    <option value="silver">Silver (৳50/mo)</option>
                    <option value="gold">Gold (৳100/mo)</option>
                  </select>
                </label>
              </div>
              <div className="rounded-xl border border-slate-800 bg-slate-950/70 px-3 py-2 text-[11px] text-slate-300 tabular-nums">
                Price Preview:{" "}
                {(offerAppliesTo === "all" || offerAppliesTo === "silver") && (
                  <span className="mr-3">
                    Silver ৳{TIER_PRICING.silver.monthly} →{" "}
                    <strong className="text-emerald-300">
                      ৳{computeDiscountedPrice(TIER_PRICING.silver.monthly, offerDiscount)}
                    </strong>
                  </span>
                )}
                {(offerAppliesTo === "all" || offerAppliesTo === "gold") && (
                  <span>
                    Gold ৳{TIER_PRICING.gold.monthly} →{" "}
                    <strong className="text-amber-300">
                      ৳{computeDiscountedPrice(TIER_PRICING.gold.monthly, offerDiscount)}
                    </strong>
                  </span>
                )}
              </div>
              <div className="space-y-1">
                <span className="text-slate-400">Eligible Member Tiers</span>
                <div className="flex flex-wrap gap-3 pt-1">
                  {(["bronze", "silver", "gold"] as MemberTierKey[]).map((tier) => (
                    <label key={tier} className="flex cursor-pointer items-center gap-1.5 text-slate-200">
                      <input
                        type="checkbox"
                        checked={offerEligibleTiers.includes(tier)}
                        onChange={(e) => {
                          setOfferEligibleTiers((prev) =>
                            e.target.checked ? [...prev, tier] : prev.filter((t) => t !== tier)
                          );
                        }}
                        className="accent-amber-500"
                      />
                      {TIER_PRICING[tier].label}
                    </label>
                  ))}
                </div>
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className="block space-y-1">
                  <span className="text-slate-400">Start Date &amp; Time</span>
                  <input
                    type="datetime-local"
                    value={offerStartAt}
                    onChange={(e) => setOfferStartAt(e.target.value)}
                    className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="text-slate-400">Real End Date &amp; Time</span>
                  <input
                    type="datetime-local"
                    value={offerEndAt}
                    onChange={(e) => setOfferEndAt(e.target.value)}
                    className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
                  />
                </label>
              </div>
              <label className="flex cursor-pointer items-center gap-2 pt-1 text-slate-200">
                <input
                  type="checkbox"
                  checked={offerActive}
                  onChange={(e) => setOfferActive(e.target.checked)}
                  className="accent-amber-500"
                />
                Offer Active (auto-stops when End Time passes)
              </label>
              <div className="flex gap-2 pt-2">
                <button
                  type="button"
                  onClick={handleSaveOffer}
                  disabled={saving}
                  className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl bg-amber-500 px-4 py-2 text-xs font-bold text-slate-950 hover:bg-amber-400"
                >
                  <Save className="h-3.5 w-3.5" />
                  {editingOfferId ? "Update Offer" : "Save Offer"}
                </button>
                {editingOfferId && (
                  <button
                    type="button"
                    onClick={resetOfferForm}
                    className="rounded-xl border border-slate-700 px-4 py-2 text-xs text-slate-300"
                  >
                    Cancel
                  </button>
                )}
              </div>
            </div>
          </div>

          <div className="space-y-3">
            {offers.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-slate-800 bg-[#0b1426] p-8 text-center text-xs text-slate-400">
                No time-bound offers created yet. Real prices are shown with zero fake discounts.
              </div>
            ) : (
              offers.map((offer) => {
                const expired = new Date(offer.endAt).getTime() <= Date.now();
                const isLive = offer.active && !expired;
                const appliesTo = offer.appliesTo || offer.targetTier || "all";
                const silverDisc = computeDiscountedPrice(TIER_PRICING.silver.monthly, offer.discountPercent);
                const goldDisc = computeDiscountedPrice(TIER_PRICING.gold.monthly, offer.discountPercent);
                const appliesLabel =
                  appliesTo === "all"
                    ? `All Subscriptions (Silver ৳${TIER_PRICING.silver.monthly}→৳${silverDisc}, Gold ৳${TIER_PRICING.gold.monthly}→৳${goldDisc})`
                    : appliesTo === "gold"
                    ? `Gold (৳${TIER_PRICING.gold.monthly}→৳${goldDisc})`
                    : `Silver (৳${TIER_PRICING.silver.monthly}→৳${silverDisc})`;
                return (
                  <div key={offer.id} className="rounded-2xl border border-slate-800 bg-[#0b1426] p-4">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-bold text-white">{offer.title}</span>
                          <span
                            className={`rounded px-2 py-0.5 text-[10px] font-bold ${
                              isLive
                                ? "bg-emerald-500/20 text-emerald-300"
                                : expired
                                ? "bg-rose-500/20 text-rose-300"
                                : "bg-slate-800 text-slate-400"
                            }`}
                          >
                            {isLive ? "LIVE" : expired ? "EXPIRED" : "PAUSED"}
                          </span>
                        </div>
                        <div className="mt-1 text-xs text-slate-300 tabular-nums">
                          {offer.discountPercent}% off · {appliesLabel}
                        </div>
                        <div className="mt-0.5 text-[11px] text-slate-400">
                          Eligible: {(offer.eligibleTiers || []).join(", ")} · Notification Focus: {(offer.targetTier || "silver").toUpperCase()}
                        </div>
                        <div className="mt-0.5 text-[11px] text-slate-500">
                          {new Date(offer.startAt).toLocaleString()} → {new Date(offer.endAt).toLocaleString()}
                        </div>
                      </div>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => handleToggleOffer(offer)}
                          className="rounded-lg border border-slate-700 px-2.5 py-1.5 text-[11px] font-semibold text-slate-200 hover:bg-slate-800"
                        >
                          {offer.active ? "Pause" : "Enable"}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingOfferId(offer.id);
                            setOfferTitle(offer.title);
                            setOfferTitleBn(offer.titleBn || "");
                            setOfferDescBn(offer.descriptionBn || "");
                            setOfferDiscount(offer.discountPercent);
                            setOfferEligibleTiers(offer.eligibleTiers || ["bronze"]);
                            setOfferAppliesTo(offer.appliesTo || offer.targetTier || "all");
                            setOfferTargetTier(offer.targetTier || "silver");
                            setOfferStartAt(new Date(offer.startAt).toISOString().slice(0, 16));
                            setOfferEndAt(new Date(offer.endAt).toISOString().slice(0, 16));
                            setOfferActive(offer.active);
                          }}
                          className="rounded-lg border border-slate-700 p-1.5 text-slate-300 hover:bg-slate-800"
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteOffer(offer.id)}
                          className="rounded-lg border border-slate-700 p-1.5 text-rose-400 hover:bg-rose-950/40"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}

      {/* TAB 3: TEMPLATES & LIVE PREVIEW */}
      {activeTab === "templates" && (
        <div className="grid gap-5 lg:grid-cols-2">
          <div className="space-y-4 rounded-2xl border border-slate-800 bg-[#0b1426] p-5">
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block space-y-1 text-xs">
                <span className="text-slate-400">Segment</span>
                <select
                  value={selectedSegment}
                  onChange={(e) => {
                    setSelectedSegment(e.target.value as PromoSegmentId);
                    setSelectedVariantIdx(0);
                  }}
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
                >
                  {(Object.keys(SEGMENT_LABELS) as PromoSegmentId[]).map((seg) => (
                    <option key={seg} value={seg}>
                      {SEGMENT_LABELS[seg].label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block space-y-1 text-xs">
                <span className="text-slate-400">Rotation Variant</span>
                <select
                  value={selectedVariantIdx}
                  onChange={(e) => setSelectedVariantIdx(Number(e.target.value))}
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
                >
                  {currentVariants.map((_, idx) => (
                    <option key={idx} value={idx}>
                      Variant {idx + 1}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {PROMO_PLACEHOLDERS.map((ph) => (
                <button
                  key={ph}
                  type="button"
                  onClick={() => updateVariantField("body", `${activeVariant.body} ${ph}`)}
                  className="rounded border border-slate-700 bg-slate-950 px-2 py-0.5 font-mono text-[10px] text-amber-300 hover:border-amber-400/50"
                >
                  {ph}
                </button>
              ))}
            </div>

            <label className="block space-y-1 text-xs">
              <span className="text-slate-400">Bangla Title</span>
              <input
                type="text"
                value={activeVariant.title}
                onChange={(e) => updateVariantField("title", e.target.value)}
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-sm text-white"
              />
            </label>
            <label className="block space-y-1 text-xs">
              <span className="text-slate-400">Bangla Message Body</span>
              <textarea
                rows={4}
                value={activeVariant.body}
                onChange={(e) => updateVariantField("body", e.target.value)}
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-sm text-white"
              />
            </label>
            <label className="block space-y-1 text-xs">
              <span className="text-slate-400">Action Button Label</span>
              <input
                type="text"
                value={activeVariant.ctaLabel}
                onChange={(e) => updateVariantField("ctaLabel", e.target.value)}
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-sm text-white"
              />
            </label>

            <div className="flex flex-wrap gap-2 pt-2">
              <button
                type="button"
                onClick={handleSaveSettings}
                disabled={saving}
                className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl bg-amber-500 px-4 py-2 text-xs font-bold text-slate-950 hover:bg-amber-400"
              >
                <Save className="h-3.5 w-3.5" />
                Save Templates
              </button>
              <button
                type="button"
                onClick={handleSendTestPush}
                disabled={sendingTest}
                className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-amber-500/40 bg-[#132247] px-4 py-2 text-xs font-semibold text-amber-300 hover:bg-[#1a2f5e]"
              >
                <Send className="h-3.5 w-3.5" />
                {sendingTest ? "Sending..." : "Send Test Push to My Device"}
              </button>
            </div>
          </div>

          {/* Live Previews: Both Rich Push & In-App PromoCard */}
          <div className="space-y-5">
            <div className="rounded-2xl border border-slate-800 bg-[#070d1b] p-4">
              <div className="mb-2.5 text-xs font-semibold text-slate-400">Rich Push Notification Preview</div>
              <div className="overflow-hidden rounded-2xl border border-slate-700 bg-[#121929] shadow-2xl">
                <div className="flex items-center gap-2 px-3.5 pt-3 text-[11px] text-slate-400">
                  <img src="/tut-notification-badge-v2.png" alt="badge" className="h-3.5 w-3.5 opacity-80" />
                  <span className="font-semibold text-slate-200">T.U.T. PLA</span>
                  <span>· now</span>
                </div>
                <div className="flex items-start gap-3 px-3.5 py-2.5">
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-bold text-white">{previewModel.title}</div>
                    <div className="mt-0.5 text-xs leading-relaxed text-slate-300">{previewModel.body}</div>
                  </div>
                  <img src="/icon-192.png" alt="T.U.T." className="h-10 w-10 shrink-0 rounded-lg border border-amber-500/30 object-cover" />
                </div>
                <img
                  src={previewModel.bannerUrl}
                  alt="banner"
                  className="h-36 w-full object-cover"
                />
                <div className="grid grid-cols-2 divide-x divide-slate-700 border-t border-slate-700 text-center text-xs font-semibold">
                  <div className="py-2.5 text-amber-300">{previewModel.ctaLabel}</div>
                  <div className="py-2.5 text-slate-400">পরে দেখব</div>
                </div>
              </div>
            </div>

            <div>
              <div className="mb-2 text-xs font-semibold text-slate-400">Matching In-App Promo Card Preview</div>
              <PromoCard
                campaignId={previewModel.campaignId}
                title={previewModel.title}
                body={previewModel.body}
                ctaLabel={previewModel.ctaLabel}
                bannerUrl={previewModel.bannerUrl}
                targetUrl={previewModel.targetUrl}
                tierAccent={previewModel.tierAccent}
                originalPrice={previewModel.originalPrice}
                discountedPrice={previewModel.discountedPrice}
                discountPercent={previewModel.discountPercent}
                offerEndAt={previewModel.offerEndAt}
                previewMode
              />
            </div>
          </div>
        </div>
      )}

      {/* TAB 4: STATS & SENT LOG */}
      {activeTab === "stats" && (
        <div className="space-y-5">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {[
              { label: "Total Sent", value: totals.sent, accent: "text-white" },
              { label: "Clicked", value: totals.clicked, accent: "text-sky-300" },
              { label: "Purchased", value: totals.purchased, accent: "text-emerald-300" },
              { label: "Renewed", value: totals.renewed, accent: "text-amber-300" }
            ].map((kpi) => (
              <div key={kpi.label} className="rounded-2xl border border-slate-800 bg-[#0b1426] p-4">
                <div className="text-xs text-slate-400">{kpi.label}</div>
                <div className={`mt-1 text-2xl font-bold tabular-nums ${kpi.accent}`}>{kpi.value}</div>
              </div>
            ))}
          </div>

          <div className="grid gap-5 lg:grid-cols-2">
            <div className="overflow-x-auto rounded-2xl border border-slate-800 bg-[#0b1426] p-4">
              <h3 className="mb-3 text-sm font-bold text-white">By Campaign</h3>
              <table className="w-full text-left text-xs tabular-nums">
                <thead className="border-b border-slate-800 text-slate-400">
                  <tr>
                    <th className="pb-2">Campaign</th>
                    <th className="pb-2 text-right">Sent</th>
                    <th className="pb-2 text-right">Click</th>
                    <th className="pb-2 text-right">Conv.</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70 text-slate-200">
                  {campaignStats.length === 0 ? (
                    <tr><td colSpan={4} className="py-4 text-center text-slate-500">No data yet</td></tr>
                  ) : (
                    campaignStats.map((s) => (
                      <tr key={s.key}>
                        <td className="py-2 font-medium">{s.id}</td>
                        <td className="py-2 text-right">{s.sent || 0}</td>
                        <td className="py-2 text-right text-sky-300">{s.clicked || 0}</td>
                        <td className="py-2 text-right text-emerald-300">{(s.purchased || 0) + (s.renewed || 0)}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            <div className="overflow-x-auto rounded-2xl border border-slate-800 bg-[#0b1426] p-4">
              <h3 className="mb-3 text-sm font-bold text-white">By Segment</h3>
              <table className="w-full text-left text-xs tabular-nums">
                <thead className="border-b border-slate-800 text-slate-400">
                  <tr>
                    <th className="pb-2">Segment</th>
                    <th className="pb-2 text-right">Sent</th>
                    <th className="pb-2 text-right">Click</th>
                    <th className="pb-2 text-right">Conv.</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70 text-slate-200">
                  {segmentStats.length === 0 ? (
                    <tr><td colSpan={4} className="py-4 text-center text-slate-500">No data yet</td></tr>
                  ) : (
                    segmentStats.map((s) => (
                      <tr key={s.key}>
                        <td className="py-2 font-medium">{s.id}</td>
                        <td className="py-2 text-right">{s.sent || 0}</td>
                        <td className="py-2 text-right text-sky-300">{s.clicked || 0}</td>
                        <td className="py-2 text-right text-emerald-300">{(s.purchased || 0) + (s.renewed || 0)}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

          <div className="overflow-x-auto rounded-2xl border border-slate-800 bg-[#0b1426] p-4">
            <h3 className="mb-3 flex items-center gap-2 text-sm font-bold text-white">
              <CheckCircle2 className="h-4 w-4 text-emerald-400" />
              Recent Dispatches (Last 50)
            </h3>
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-800 text-slate-400">
                <tr>
                  <th className="pb-2">Member</th>
                  <th className="pb-2">Campaign / Segment</th>
                  <th className="pb-2">Status</th>
                  <th className="pb-2">Sent</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60 text-slate-300">
                {logs.length === 0 ? (
                  <tr><td colSpan={4} className="py-5 text-center text-slate-500">No promotional dispatches recorded yet.</td></tr>
                ) : (
                  logs.map((l) => (
                    <tr key={l.id}>
                      <td className="py-2 font-medium text-white">{l.userName || l.userId}</td>
                      <td className="py-2">
                        <div>{l.campaignId}</div>
                        <div className="text-[11px] text-slate-500">{l.segmentId}</div>
                      </td>
                      <td className="py-2">
                        <span className={l.status === "sent" ? "text-emerald-400" : "text-amber-300"}>
                          {l.convertedAt ? "converted" : l.clickedAt ? "clicked" : l.status}
                        </span>
                      </td>
                      <td className="py-2 text-slate-400 tabular-nums">
                        {l.sentAt ? new Date(l.sentAt).toLocaleString() : "-"}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
