import type express from "express";
import crypto from "crypto";
import { FieldValue, type Firestore as AdminFirestore } from "firebase-admin/firestore";
import { sendNotification as sendWebPushNotification, type PushSubscription as WebPushSubscription } from "web-push";
import { getPromoAdminFirestore, isFirebaseServiceAccountConfigured } from "./firebaseAdmin";
import {
  DEFAULT_PROMO_SETTINGS,
  PROMO_BADGE,
  PROMO_BANNERS,
  PROMO_ICON,
  checkPromoAntiSpam,
  daysBetweenDhaka,
  evaluateMemberPromos,
  getDhakaDateKey,
  getDhakaHour,
  isDhakaQuietHours,
  sanitizePromoUrl,
  type MemberPromoContext,
  type MemberTierKey,
  type PromoOffer,
  type PromoSentLogEntry,
  type PromoSettings
} from "../src/utils/promoNotificationEngine";

export interface PromoRoutesDeps {
  app: express.Express;
  safeAsync: (fn: express.RequestHandler) => express.RequestHandler;
  verifyFirebaseIdToken: (
    idToken: string
  ) => Promise<{ localId: string; email?: string; displayName?: string; emailVerified?: boolean } | null>;
  verifyCallerIsAdmin: (
    tokenUser: { localId: string; email?: string; emailVerified?: boolean },
    idToken: string
  ) => Promise<boolean>;
  firebaseConfig: {
    projectId?: string;
    firestoreDatabaseId?: string;
    apiKey?: string;
  };
  getWebPushConfig: () => {
    configured: boolean;
    publicKey: string;
    privateKey: string;
    subject: string;
  };
  decryptPushRelay: <T = any>(token: string, privateKey: string) => T | null;
  normalizePushSub: (raw: any) => WebPushSubscription | null;
  extractPushSubscriptions: (docData: Record<string, any> | null) => WebPushSubscription[];
  readFirestoreDocWithUserToken: (
    collection: string,
    docId: string,
    idToken: string
  ) => Promise<Record<string, any> | null>;
  checkRateLimit: (key: string, maxPerMin: number) => boolean;
  /** Optional injection hooks for isolated server tests */
  adminDbProvider?: () => AdminFirestore | null;
  isServiceAccountConfiguredProvider?: () => boolean;
}

const CRON_SCHEDULE = "0 3 * * *";
let lastEmptyCronStatusDateKey = "";

function detectCronSource(req: express.Request, isAdminManual: boolean): string {
  if (isAdminManual) return "admin_manual";
  const customSource = String(req.headers["x-cron-source"] || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._-]/g, "")
    .slice(0, 40);
  if (customSource) return customSource;
  const ua = String(req.headers["user-agent"] || "").toLowerCase();
  if (ua.includes("vercel-cron")) return "vercel_cron";
  if (ua.includes("cron-job.org")) return "cron_job_org";
  return "external_cron";
}

const ADMIN_UID_SET = new Set(["qLF3AOrlPaX4Jv43zy2uOOKeq952"]);
const ADMIN_EMAIL_SET = new Set([
  "tahsinullahtusher999@gmail.com",
  "tahsinullahtusher@gmail.com",
  "admin@tut.org"
]);
const ADMIN_NAME_SET = new Set([
  "Tusnut Jahan",
  "Adnan Chowdhury",
  "Sajib Rahman",
  "Farhana Yasmin",
  "Tahsin Ullah Tusher"
]);

function stripUndefined(obj: Record<string, any>): Record<string, any> {
  const out: Record<string, any> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined) out[k] = v;
  }
  return out;
}

function encodeRestValue(val: any): any {
  if (val === null) return { nullValue: null };
  if (typeof val === "boolean") return { booleanValue: val };
  if (typeof val === "number") {
    if (!Number.isFinite(val)) return { integerValue: "0" };
    if (Number.isInteger(val)) return { integerValue: String(val) };
    return { doubleValue: val };
  }
  if (typeof val === "string") return { stringValue: val };
  if (Array.isArray(val)) return { arrayValue: { values: val.map(encodeRestValue) } };
  if (typeof val === "object") {
    const fields: Record<string, any> = {};
    for (const [k, v] of Object.entries(val)) {
      if (v !== undefined) fields[k] = encodeRestValue(v);
    }
    return { mapValue: { fields } };
  }
  return { stringValue: String(val) };
}

function safeTimingEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function isAdminUserRecord(user: Record<string, any>): boolean {
  if (ADMIN_UID_SET.has(String(user.id || user.uid || ""))) return true;
  const email = String(user.email || "").toLowerCase().trim();
  if (email && ADMIN_EMAIL_SET.has(email)) return true;
  const role = String(user.role || "").toLowerCase().trim();
  if (role === "admin" || role === "superadmin" || role === "authority") return true;
  const name = String(user.name || "").trim();
  if (name && ADMIN_NAME_SET.has(name)) return true;
  return false;
}

function resolveMemberTier(user: Record<string, any>): MemberTierKey {
  const raw = String(
    user.subscriptionTier || user.tier || user.membershipTier || user.activePlan || "bronze"
  )
    .toLowerCase()
    .trim();
  if (raw.includes("gold")) return "gold";
  if (raw.includes("silver")) return "silver";
  return "bronze";
}

function sanitizeImagePath(raw?: string | null): string | undefined {
  if (!raw || typeof raw !== "string") return undefined;
  const trimmed = raw.trim();
  if (!trimmed.startsWith("/") || trimmed.startsWith("//") || trimmed.includes("\\")) {
    return undefined;
  }
  return trimmed.slice(0, 200);
}

function sanitizeActions(raw: unknown): Array<{ action: string; title: string }> {
  if (!Array.isArray(raw)) return [];
  const out: Array<{ action: string; title: string }> = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const action = typeof (item as any).action === "string" ? (item as any).action.trim().slice(0, 40) : "";
    const title = typeof (item as any).title === "string" ? (item as any).title.trim().slice(0, 40) : "";
    if (action && title) out.push({ action, title });
    if (out.length >= 2) break;
  }
  return out;
}

export function mountPromoRoutes(deps: PromoRoutesDeps): void {
  const {
    app,
    safeAsync,
    verifyFirebaseIdToken,
    verifyCallerIsAdmin,
    firebaseConfig,
    getWebPushConfig,
    decryptPushRelay,
    normalizePushSub,
    extractPushSubscriptions,
    readFirestoreDocWithUserToken,
    checkRateLimit,
    adminDbProvider,
    isServiceAccountConfiguredProvider
  } = deps;

  const projectId = firebaseConfig.projectId || "";
  const databaseId = firebaseConfig.firestoreDatabaseId || "(default)";
  const firestoreBase = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/databases/${encodeURIComponent(databaseId)}/documents`;

  const getAdminDb = (): AdminFirestore | null => {
    if (adminDbProvider) return adminDbProvider();
    return getPromoAdminFirestore(projectId, databaseId);
  };

  const checkServiceAccountConfigured = (): boolean => {
    if (isServiceAccountConfiguredProvider) return isServiceAccountConfiguredProvider();
    return isFirebaseServiceAccountConfigured();
  };

  const readAdminDoc = async (
    adminDb: AdminFirestore,
    collectionName: string,
    docId: string
  ): Promise<(Record<string, any> & { id: string }) | null> => {
    try {
      const snap = await adminDb.collection(collectionName).doc(docId).get();
      if (!snap.exists) return null;
      return { id: snap.id, ...(snap.data() || {}) };
    } catch {
      return null;
    }
  };

  const listAdminCollection = async (
    adminDb: AdminFirestore,
    collectionName: string,
    maxDocs = 500
  ): Promise<Array<Record<string, any> & { id: string }>> => {
    try {
      const snap = await adminDb.collection(collectionName).limit(maxDocs).get();
      return snap.docs.map((d) => ({ id: d.id, ...(d.data() || {}) }));
    } catch {
      return [];
    }
  };

  const writeAdminDoc = async (
    adminDb: AdminFirestore,
    collectionName: string,
    docId: string,
    data: Record<string, any>
  ): Promise<boolean> => {
    try {
      await adminDb.collection(collectionName).doc(docId).set(stripUndefined(data), { merge: true });
      return true;
    } catch {
      return false;
    }
  };

  const claimPromoLog = async (
    adminDb: AdminFirestore,
    docId: string,
    data: Record<string, any>
  ): Promise<"claimed" | "already_exists" | "error"> => {
    try {
      const ref = adminDb.collection("promo_sent_log").doc(docId);
      if (typeof (ref as any).create === "function") {
        await (ref as any).create(stripUndefined(data));
        return "claimed";
      }
      const snap = await ref.get();
      if (snap.exists) return "already_exists";
      await ref.set(stripUndefined(data), { merge: false });
      return "claimed";
    } catch (err: any) {
      const code = err?.code;
      const msg = String(err?.message || "");
      if (code === 6 || code === "already-exists" || /ALREADY_EXISTS|already exists/i.test(msg)) {
        return "already_exists";
      }
      return "error";
    }
  };

  const patchInboxWithUserToken = async (
    docId: string,
    data: Record<string, any>,
    idToken: string
  ): Promise<boolean> => {
    try {
      const clean = stripUndefined(data);
      const fields: Record<string, any> = {};
      for (const [k, v] of Object.entries(clean)) {
        fields[k] = encodeRestValue(v);
      }
      const url = `${firestoreBase}/promo_inbox/${encodeURIComponent(docId)}`;
      const resp = await fetch(url, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${idToken}`
        },
        body: JSON.stringify({ fields })
      });
      return resp.ok;
    } catch {
      return false;
    }
  };

  const incrementStatsBucket = async (
    adminDb: AdminFirestore,
    type: "campaign" | "segment",
    id: string,
    field: "sent" | "clicked" | "purchased" | "renewed"
  ): Promise<void> => {
    const key = `${type}__${id}`;
    const nowIso = new Date().toISOString();
    try {
      await adminDb.collection("promo_stats").doc(key).set(
        {
          key,
          type,
          id,
          [field]: FieldValue.increment(1),
          updatedAt: nowIso
        },
        { merge: true }
      );
    } catch {
      // Fallback for in-memory mock adapters that don't support FieldValue.increment
      const existing = await readAdminDoc(adminDb, "promo_stats", key);
      await writeAdminDoc(adminDb, "promo_stats", key, {
        key,
        type,
        id,
        sent: Number(existing?.sent || 0) + (field === "sent" ? 1 : 0),
        clicked: Number(existing?.clicked || 0) + (field === "clicked" ? 1 : 0),
        purchased: Number(existing?.purchased || 0) + (field === "purchased" ? 1 : 0),
        renewed: Number(existing?.renewed || 0) + (field === "renewed" ? 1 : 0),
        updatedAt: nowIso
      });
    }
  };

  const sendRichWebPush = async (
    subscriptions: WebPushSubscription[],
    payloadObj: {
      title: string;
      body: string;
      url: string;
      tag: string;
      image?: string;
      actions?: Array<{ action: string; title: string }>;
      eventId?: string;
      requireInteraction?: boolean;
      promoCampaignId?: string;
      promoSegmentId?: string;
    }
  ): Promise<number> => {
    const cfg = getWebPushConfig();
    if (!cfg.configured || subscriptions.length === 0) return 0;
    const payload = JSON.stringify({
      title: payloadObj.title,
      body: payloadObj.body,
      url: sanitizePromoUrl(payloadObj.url),
      tag: payloadObj.tag,
      icon: PROMO_ICON,
      badge: PROMO_BADGE,
      image: sanitizeImagePath(payloadObj.image),
      actions: sanitizeActions(payloadObj.actions),
      requireInteraction: Boolean(payloadObj.requireInteraction),
      ...(payloadObj.eventId ? { eventId: payloadObj.eventId } : {}),
      ...(payloadObj.promoCampaignId ? { promoCampaignId: payloadObj.promoCampaignId } : {}),
      ...(payloadObj.promoSegmentId ? { promoSegmentId: payloadObj.promoSegmentId } : {})
    });

    const unique = new Map<string, WebPushSubscription>();
    for (const s of subscriptions) {
      const n = normalizePushSub(s);
      if (n && !unique.has(n.endpoint)) unique.set(n.endpoint, n);
    }

    const results = await Promise.allSettled(
      Array.from(unique.values()).map((sub) =>
        sendWebPushNotification(sub, payload, {
          TTL: 86400,
          urgency: "normal",
          vapidDetails: {
            subject: cfg.subject,
            publicKey: cfg.publicKey,
            privateKey: cfg.privateKey
          }
        })
      )
    );
    return results.filter((r) => r.status === "fulfilled").length;
  };

  const mergeSettings = (raw: Record<string, any> | null): PromoSettings => {
    if (!raw) return { ...DEFAULT_PROMO_SETTINGS };
    const campaignsRaw = raw.campaigns && typeof raw.campaigns === "object" ? raw.campaigns : {};
    const templatesRaw = raw.templates && typeof raw.templates === "object" ? raw.templates : {};
    return {
      enabled: raw.enabled !== false,
      campaigns: {
        subscription_purchase: campaignsRaw.subscription_purchase !== false,
        expiry_renewal: campaignsRaw.expiry_renewal !== false,
        admin_offer: campaignsRaw.admin_offer !== false,
        deposit_reminder: campaignsRaw.deposit_reminder !== false,
        savings_installment: campaignsRaw.savings_installment !== false
      },
      welcomeDiscountPercent: Math.max(0, Math.min(90, Number(raw.welcomeDiscountPercent || 0))),
      lowBalanceThreshold: Math.max(10, Number(raw.lowBalanceThreshold ?? DEFAULT_PROMO_SETTINGS.lowBalanceThreshold)),
      maxPerDay: Math.max(1, Math.min(5, Number(raw.maxPerDay || DEFAULT_PROMO_SETTINGS.maxPerDay))),
      maxPerWeek: Math.max(1, Math.min(14, Number(raw.maxPerWeek || DEFAULT_PROMO_SETTINGS.maxPerWeek))),
      quietStartHour: Number.isFinite(Number(raw.quietStartHour)) ? Number(raw.quietStartHour) : 22,
      quietEndHour: Number.isFinite(Number(raw.quietEndHour)) ? Number(raw.quietEndHour) : 8,
      staggerEnabled: raw.staggerEnabled !== false,
      templates: {
        ...DEFAULT_PROMO_SETTINGS.templates,
        ...templatesRaw
      },
      updatedAt: typeof raw.updatedAt === "string" ? raw.updatedAt : undefined,
      updatedBy: typeof raw.updatedBy === "string" ? raw.updatedBy : undefined
    };
  };

  // --------------------------------------------------------------------------
  // GET /api/promotions/status (Admin-only setup status without exposing secrets)
  // --------------------------------------------------------------------------
  app.get(
    "/api/promotions/status",
    safeAsync(async (req, res) => {
      const authHeader = String(req.headers.authorization || "");
      const idToken = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
      if (!idToken) return res.status(401).json({ error: "Missing Bearer authorization token." });
      const tokenUser = await verifyFirebaseIdToken(idToken);
      if (!tokenUser?.localId) return res.status(401).json({ error: "Invalid authentication token." });
      const isAdmin = await verifyCallerIsAdmin(tokenUser, idToken);
      if (!isAdmin) return res.status(403).json({ error: "Admin access required." });

      const pushCfg = getWebPushConfig();
      const cronSecretConfigured = Boolean((process.env.CRON_SECRET || "").trim());
      const serviceAccountConfigured = checkServiceAccountConfigured();
      let lastCronRun: Record<string, any> | null = null;
      const adminDb = getAdminDb();
      if (adminDb) {
        const statusDoc = await readAdminDoc(adminDb, "promo_settings", "cron_status");
        if (statusDoc) {
          lastCronRun = {
            lastRunAt: typeof statusDoc.lastRunAt === "string" ? statusDoc.lastRunAt : null,
            lastRunSource: typeof statusDoc.lastRunSource === "string" ? statusDoc.lastRunSource : "external_cron",
            lastRunMethod: typeof statusDoc.lastRunMethod === "string" ? statusDoc.lastRunMethod : null,
            lastRunDhakaDate: typeof statusDoc.lastRunDhakaDate === "string" ? statusDoc.lastRunDhakaDate : null,
            lastRunDhakaHour: Number.isFinite(Number(statusDoc.lastRunDhakaHour))
              ? Number(statusDoc.lastRunDhakaHour)
              : null,
            lastRunEvaluated: Number(statusDoc.lastRunEvaluated || 0),
            lastRunSent: Number(statusDoc.lastRunSent || 0),
            lastRunInAppCreated: Number(statusDoc.lastRunInAppCreated || 0),
            lastRunSkippedCapOrDedupe: Number(statusDoc.lastRunSkippedCapOrDedupe || 0),
            lastRunQuietDeferred: Number(statusDoc.lastRunQuietDeferred || 0),
            lastRunSkipped: typeof statusDoc.lastRunSkipped === "string" ? statusDoc.lastRunSkipped : null
          };
        }
      }
      res.json({
        cronSchedule: CRON_SCHEDULE,
        cronEndpoint: "/api/promotions/cron",
        timezone: "Asia/Dhaka",
        cronSecretConfigured,
        serviceAccountConfigured,
        runnerConfigured: Boolean(serviceAccountConfigured && cronSecretConfigured),
        webPushConfigured: pushCfg.configured,
        lastCronRun
      });
    })
  );

  // --------------------------------------------------------------------------
  // GET / POST /api/promotions/cron
  // Triggered daily by Vercel Hobby Cron ("0 3 * * *" = 09:00 AM Asia/Dhaka),
  // hourly by an external scheduler (e.g., cron-job.org) with Authorization: Bearer $CRON_SECRET,
  // or manually by an authenticated admin from the Admin Promotions console.
  // --------------------------------------------------------------------------
  const handlePromoCron: express.RequestHandler = safeAsync(async (req, res) => {
    const authHeader = String(req.headers.authorization || "");
    const bearerToken = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
    const cronSecret = (process.env.CRON_SECRET || "").trim();

    let isAuthorizedCron = false;
    let adminIdToken: string | null = null;

    if (cronSecret && bearerToken && safeTimingEqual(bearerToken, cronSecret)) {
      isAuthorizedCron = true;
    } else if (bearerToken) {
      const tokenUser = await verifyFirebaseIdToken(bearerToken);
      if (tokenUser?.localId) {
        const isAdmin = await verifyCallerIsAdmin(tokenUser, bearerToken);
        if (isAdmin) {
          adminIdToken = bearerToken;
        }
      }
    }

    if (!isAuthorizedCron && !adminIdToken) {
      return res.status(401).json({ error: "Unauthorized promotional cron invocation." });
    }

    const dryRun = Boolean(req.body?.dryRun || req.query?.dryRun === "1");
    const forceNow = Boolean(req.body?.forceNow && adminIdToken);

    const adminDb = getAdminDb();
    if (!adminDb) {
      return res.json({
        success: false,
        configured: false,
        schedule: CRON_SCHEDULE,
        reason: "missing_service_account",
        message: "FIREBASE_SERVICE_ACCOUNT_JSON is required for server-side promotional cron execution."
      });
    }

    const now = new Date();
    const nowIso = now.toISOString();
    const currentDhakaHour = getDhakaHour(now);
    const todayKey = getDhakaDateKey(now);
    const runSource = detectCronSource(req, Boolean(adminIdToken));

    const recordCronRun = async (opts: {
      evaluated: number;
      sent: number;
      inAppCreated: number;
      skippedCapOrDedupe: number;
      deferredQuietHours: number;
      skipped?: string | null;
    }) => {
      if (dryRun) return;
      // Avoid writing cron_status on every empty/disabled cron tick; only write when something
      // was actually sent or at most once per Dhaka day for an idle non-disabled run.
      const didSend = opts.sent > 0 || opts.inAppCreated > 0;
      if (!didSend) {
        if (opts.skipped === "global_disabled") return;
        const idleKey = `${todayKey}:${opts.skipped || "ok"}`;
        if (lastEmptyCronStatusDateKey === idleKey) return;
        lastEmptyCronStatusDateKey = idleKey;
      }
      await writeAdminDoc(adminDb, "promo_settings", "cron_status", {
        lastRunAt: nowIso,
        lastRunSource: runSource,
        lastRunMethod: req.method,
        lastRunDhakaDate: todayKey,
        lastRunDhakaHour: currentDhakaHour,
        lastRunEvaluated: opts.evaluated,
        lastRunSent: opts.sent,
        lastRunInAppCreated: opts.inAppCreated,
        lastRunSkippedCapOrDedupe: opts.skippedCapOrDedupe,
        lastRunQuietDeferred: opts.deferredQuietHours,
        lastRunSkipped: opts.skipped ?? null
      });
    };

    const [settingsDoc, offersRaw, usersRaw, plansRaw, txRaw, logsRaw, pushSubsRaw] = await Promise.all([
      readAdminDoc(adminDb, "promo_settings", "default"),
      listAdminCollection(adminDb, "promo_offers", 100),
      listAdminCollection(adminDb, "users", 500),
      listAdminCollection(adminDb, "savings_plans", 500),
      listAdminCollection(adminDb, "transactions", 1000),
      listAdminCollection(adminDb, "promo_sent_log", 1000),
      listAdminCollection(adminDb, "pushSubscriptions", 500)
    ]);

    const settings = mergeSettings(settingsDoc);
    if (!settings.enabled) {
      await recordCronRun({
        evaluated: 0,
        sent: 0,
        inAppCreated: 0,
        skippedCapOrDedupe: 0,
        deferredQuietHours: 0,
        skipped: "global_disabled"
      });
      return res.json({
        success: true,
        configured: true,
        schedule: CRON_SCHEDULE,
        source: runSource,
        lastRunAt: nowIso,
        skipped: "global_disabled",
        evaluated: 0,
        sent: 0
      });
    }

    const offers: PromoOffer[] = offersRaw.map((o) => ({
      id: o.id,
      title: String(o.title || ""),
      titleBn: typeof o.titleBn === "string" ? o.titleBn : undefined,
      descriptionBn: typeof o.descriptionBn === "string" ? o.descriptionBn : undefined,
      discountPercent: Number(o.discountPercent || 0),
      eligibleTiers: Array.isArray(o.eligibleTiers) ? o.eligibleTiers : ["bronze"],
      targetTier: o.targetTier === "gold" ? "gold" : "silver",
      startAt: String(o.startAt || ""),
      endAt: String(o.endAt || ""),
      active: Boolean(o.active),
      bannerUrl: typeof o.bannerUrl === "string" ? o.bannerUrl : undefined
    }));

    const sentLogs: PromoSentLogEntry[] = logsRaw.map((l) => ({
      id: l.id,
      dedupeKey: String(l.dedupeKey || l.id),
      campaignId: l.campaignId,
      segmentId: l.segmentId,
      userId: String(l.userId || ""),
      userName: typeof l.userName === "string" ? l.userName : undefined,
      dateKey: String(l.dateKey || ""),
      variantIndex: Number(l.variantIndex || 0),
      title: String(l.title || ""),
      body: String(l.body || ""),
      targetUrl: String(l.targetUrl || "/?tab=subscription"),
      tierPromoted: l.tierPromoted,
      offerId: l.offerId,
      originalPrice: typeof l.originalPrice === "number" ? l.originalPrice : undefined,
      discountedPrice: typeof l.discountedPrice === "number" ? l.discountedPrice : undefined,
      discountPercent: typeof l.discountPercent === "number" ? l.discountPercent : undefined,
      sentAt: String(l.sentAt || ""),
      status: l.status || "sent",
      clickedAt: typeof l.clickedAt === "string" ? l.clickedAt : undefined,
      convertedAt: typeof l.convertedAt === "string" ? l.convertedAt : undefined,
      conversionType: l.conversionType
    }));

    const pushSubsByUid = new Map<string, WebPushSubscription[]>();
    for (const subDoc of pushSubsRaw) {
      pushSubsByUid.set(subDoc.id, extractPushSubscriptions(subDoc));
    }

    // Aggregate savings plan context per user
    const plansByUid = new Map<string, Array<Record<string, any>>>();
    for (const plan of plansRaw) {
      const uid = String(plan.userId || plan.uid || "");
      if (!uid) continue;
      const status = String(plan.status || "").toLowerCase();
      if (status !== "active") continue;
      const arr = plansByUid.get(uid) || [];
      arr.push(plan);
      plansByUid.set(uid, arr);
    }

    // Aggregate transaction context per user (last deposit, overdue loans, active loan sum)
    const lastDepositByUid = new Map<string, string>();
    const activeLoanByUid = new Map<string, number>();
    const overdueByUid = new Map<string, boolean>();
    const repaidCountByUid = new Map<string, number>();
    for (const tx of txRaw) {
      const uid = String(tx.userId || tx.uid || "");
      if (!uid) continue;
      const type = String(tx.type || "").toLowerCase();
      const status = String(tx.status || "").toLowerCase();
      const amount = Math.max(0, Number(tx.amount || 0));
      const ts = String(tx.approvedAt || tx.createdAt || tx.date || "");

      if (type.includes("deposit") && (status === "approved" || status === "completed" || status === "verified")) {
        const prev = lastDepositByUid.get(uid);
        if (ts && (!prev || new Date(ts).getTime() > new Date(prev).getTime())) {
          lastDepositByUid.set(uid, ts);
        }
      }
      if (type.includes("loan") && !type.includes("repay")) {
        if (status === "active" || status === "approved" || status === "disbursed" || status === "overdue") {
          activeLoanByUid.set(uid, (activeLoanByUid.get(uid) || 0) + amount);
        }
        if (status === "overdue" || Boolean(tx.isOverdue)) {
          overdueByUid.set(uid, true);
        }
        if (status === "repaid" || status === "paid" || status === "completed" || status === "settled") {
          repaidCountByUid.set(uid, (repaidCountByUid.get(uid) || 0) + 1);
        }
      }
    }

    const summary = {
      evaluated: 0,
      sent: 0,
      deferredQuietHours: 0,
      skippedCapOrDedupe: 0,
      skippedOptOut: 0,
      skippedStagger: 0,
      conversionsRecorded: 0,
      inAppCreated: 0
    };

    const quietNow = isDhakaQuietHours(now, settings.quietStartHour, settings.quietEndHour);

    for (const user of usersRaw) {
      if (isAdminUserRecord(user)) continue;
      summary.evaluated += 1;

      const uid = String(user.id || user.uid || "");
      if (!uid) continue;
      const tier = resolveMemberTier(user);
      const userPlans = plansByUid.get(uid) || [];
      const firstPlan = userPlans[0];

      // Automatic conversion attribution for recent purchase / renewal promos
      if (!dryRun && (tier === "silver" || tier === "gold")) {
        const unconverted = sentLogs.filter(
          (l) =>
            l.userId === uid &&
            l.status === "sent" &&
            !l.convertedAt &&
            (l.campaignId === "subscription_purchase" || l.campaignId === "expiry_renewal" || l.campaignId === "admin_offer") &&
            daysBetweenDhaka(l.sentAt, now) <= 7
        );
        for (const l of unconverted) {
          const isRenewal = l.campaignId === "expiry_renewal";
          if (isRenewal && user.subscriptionExpiresAt && daysBetweenDhaka(now, user.subscriptionExpiresAt) <= 3) {
            continue;
          }
          const convType = isRenewal ? "renewal" : "purchase";
          await writeAdminDoc(
            adminDb,
            "promo_sent_log",
            l.id,
            { ...l, convertedAt: nowIso, conversionType: convType }
          );
          await incrementStatsBucket(adminDb, "campaign", l.campaignId, isRenewal ? "renewed" : "purchased");
          await incrementStatsBucket(adminDb, "segment", l.segmentId, isRenewal ? "renewed" : "purchased");
          summary.conversionsRecorded += 1;
        }
      }

      const rawScore = Number(user.creditScore ?? user.creditScorePercent ?? 0);
      const creditScorePercent = rawScore > 100 ? Math.round((rawScore / 850) * 100) : rawScore;

      const ctx: MemberPromoContext = {
        uid,
        name: typeof user.name === "string" ? user.name : "সদস্য",
        role: typeof user.role === "string" ? user.role : "member",
        email: typeof user.email === "string" ? user.email : undefined,
        tier,
        subscriptionExpiresAt:
          typeof user.subscriptionExpiresAt === "string" ? user.subscriptionExpiresAt : null,
        activeLoanAmount: activeLoanByUid.get(uid) || Number(user.activeLoanAmount || 0),
        creditScorePercent,
        repaidLoansCount: repaidCountByUid.get(uid) || Number(user.repaidLoansCount || 0),
        hasOverdueLoan: Boolean(overdueByUid.get(uid) || user.hasOverdueLoan),
        flexibleBalance: Number(user.flexibleSavingsBalance ?? user.depositBalance ?? user.savingsBalance ?? 0),
        hasActiveSavingsPlan: userPlans.length > 0,
        nextSavingsDueDate:
          typeof firstPlan?.nextDueDate === "string" ? firstPlan.nextDueDate : null,
        nextSavingsPlanId: firstPlan?.id || null,
        nextSavingsPlanName:
          typeof firstPlan?.goalName === "string"
            ? firstPlan.goalName
            : typeof firstPlan?.name === "string"
            ? firstPlan.name
            : "Amanah Goal",
        nextSavingsAmount: Number(firstPlan?.weeklyAmount || 0),
        lastMissedSavingsDueDate:
          typeof firstPlan?.lastMissedDueDate === "string" ? firstPlan.lastMissedDueDate : null,
        lastDepositAt: lastDepositByUid.get(uid) || (typeof user.lastDepositAt === "string" ? user.lastDepositAt : null),
        createdAt: typeof user.createdAt === "string" ? user.createdAt : null,
        lastActiveAt:
          typeof user.lastActiveAt === "string"
            ? user.lastActiveAt
            : typeof user.lastLoginAt === "string"
            ? user.lastLoginAt
            : null,
        promoNotificationsEnabled: user.promoNotificationsEnabled !== false,
        hasNotificationPermission: (pushSubsByUid.get(uid)?.length || 0) > 0
      };

      const candidates = evaluateMemberPromos({
        member: ctx,
        offers,
        settings,
        sentLogs,
        now
      });
      if (candidates.length === 0) continue;

      const top = candidates[0];

      // Stagger batching across the Dhaka day (near_limit gets morning slots)
      if (
        !forceNow &&
        !quietNow &&
        settings.staggerEnabled &&
        currentDhakaHour < top.preferredSlotHour
      ) {
        summary.skippedStagger += 1;
        continue;
      }

      const antiSpam = checkPromoAntiSpam({
        member: ctx,
        campaignId: top.campaignId,
        segmentId: top.segmentId,
        dedupeKey: top.dedupeKey,
        sentLogs,
        settings,
        now,
        offerEndAt: top.offerEndAt
      });

      if (!antiSpam.allowed) {
        if (antiSpam.reason === "quiet_hours") summary.deferredQuietHours += 1;
        else if (antiSpam.reason === "opt_out") summary.skippedOptOut += 1;
        else summary.skippedCapOrDedupe += 1;
        continue;
      }

      if (dryRun) {
        summary.sent += 1;
        continue;
      }

      // Atomic claim on promo_sent_log/{dedupeKey} before sending push prevents duplicates
      // if Vercel daily cron and an external hourly cron overlap simultaneously.
      const pendingEntry: PromoSentLogEntry = {
        id: top.dedupeKey,
        dedupeKey: top.dedupeKey,
        campaignId: top.campaignId,
        segmentId: top.segmentId,
        userId: uid,
        userName: ctx.name,
        dateKey: top.dateKey,
        variantIndex: top.variantIndex,
        title: top.title,
        body: top.body,
        targetUrl: top.targetUrl,
        tierPromoted: top.tierPromoted,
        offerId: top.offerId,
        originalPrice: top.originalPrice,
        discountedPrice: top.discountedPrice,
        discountPercent: top.discountPercent,
        sentAt: nowIso,
        status: "pending" as PromoSentLogEntry["status"]
      };

      const claimResult = await claimPromoLog(adminDb, top.dedupeKey, pendingEntry);
      if (claimResult === "already_exists") {
        summary.skippedCapOrDedupe += 1;
        continue;
      }
      if (claimResult === "error") {
        continue;
      }

      const subs = pushSubsByUid.get(uid) || [];
      const pushedCount = await sendRichWebPush(subs, {
        title: top.title,
        body: top.body,
        url: top.targetUrl,
        tag: `promo-${top.campaignId}-${todayKey}`,
        image: top.bannerUrl,
        actions: top.actions,
        eventId: top.dedupeKey,
        promoCampaignId: top.campaignId,
        promoSegmentId: top.segmentId
      });

      const logEntry: PromoSentLogEntry = {
        ...pendingEntry,
        status: pushedCount > 0 ? "sent" : "failed"
      };

      await writeAdminDoc(adminDb, "promo_sent_log", top.dedupeKey, logEntry);
      sentLogs.push(logEntry);

      await writeAdminDoc(
        adminDb,
        "promo_inbox",
        top.dedupeKey,
        {
          id: top.dedupeKey,
          userId: uid,
          campaignId: top.campaignId,
          segmentId: top.segmentId,
          title: top.title,
          body: top.body,
          ctaLabel: top.ctaLabel,
          bannerUrl: top.bannerUrl,
          targetUrl: top.targetUrl,
          tierAccent: top.tierAccent,
          ...(typeof top.originalPrice === "number" ? { originalPrice: top.originalPrice } : {}),
          ...(typeof top.discountedPrice === "number" ? { discountedPrice: top.discountedPrice } : {}),
          ...(typeof top.discountPercent === "number" ? { discountPercent: top.discountPercent } : {}),
          ...(top.offerId ? { offerId: top.offerId } : {}),
          ...(top.offerEndAt ? { offerEndAt: top.offerEndAt } : {}),
          createdAt: nowIso,
          dismissed: false,
          clicked: false,
          converted: false,
          read: false
        }
      );
      summary.inAppCreated += 1;

      if (pushedCount > 0) {
        summary.sent += 1;
        await incrementStatsBucket(adminDb, "campaign", top.campaignId, "sent");
        await incrementStatsBucket(adminDb, "segment", top.segmentId, "sent");
      }
    }

    await recordCronRun({
      evaluated: summary.evaluated,
      sent: summary.sent,
      inAppCreated: summary.inAppCreated,
      skippedCapOrDedupe: summary.skippedCapOrDedupe,
      deferredQuietHours: summary.deferredQuietHours,
      skipped: null
    });

    res.json({
      success: true,
      configured: true,
      schedule: CRON_SCHEDULE,
      source: runSource,
      lastRunAt: dryRun ? undefined : nowIso,
      dhakaDate: todayKey,
      dhakaHour: currentDhakaHour,
      quietHoursActive: quietNow,
      dryRun,
      ...summary
    });
  });

  app.get("/api/promotions/cron", handlePromoCron);
  app.post("/api/promotions/cron", handlePromoCron);

  // --------------------------------------------------------------------------
  // POST /api/promotions/send-test (Admin-only live rich push preview)
  // --------------------------------------------------------------------------
  app.post(
    "/api/promotions/send-test",
    safeAsync(async (req, res) => {
      if (!checkRateLimit(`promo-test:${req.ip || "unknown"}`, 15)) {
        return res.status(429).json({ error: "Too many test notifications. Please wait a minute." });
      }
      const authHeader = String(req.headers.authorization || "");
      const idToken = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
      if (!idToken) return res.status(401).json({ error: "Missing Bearer authorization token." });
      const tokenUser = await verifyFirebaseIdToken(idToken);
      if (!tokenUser?.localId) return res.status(401).json({ error: "Invalid authentication token." });
      const isAdmin = await verifyCallerIsAdmin(tokenUser, idToken);
      if (!isAdmin) return res.status(403).json({ error: "Admin access required." });

      const cfg = getWebPushConfig();
      if (!cfg.configured) {
        return res.status(503).json({ error: "Web Push keys are not configured on the server." });
      }

      const title = String(req.body?.title || "").trim().slice(0, 160);
      const body = String(req.body?.body || "").trim().slice(0, 600);
      const url = sanitizePromoUrl(typeof req.body?.url === "string" ? req.body.url : "/?tab=subscription&tier=silver");
      const image = sanitizeImagePath(typeof req.body?.image === "string" ? req.body.image : PROMO_BANNERS.subscription_purchase);
      const actions = sanitizeActions(req.body?.actions);
      if (!title || !body) {
        return res.status(400).json({ error: "title and body are required." });
      }

      let targetSubs: WebPushSubscription[] = [];
      const selfSubDoc = await readFirestoreDocWithUserToken("pushSubscriptions", tokenUser.localId, idToken).catch(() => null);
      targetSubs = extractPushSubscriptions(selfSubDoc);
      if (targetSubs.length === 0) {
        const relayDoc = await readFirestoreDocWithUserToken("pushRelays", "admin", idToken).catch(() => null);
        if (typeof relayDoc?.encryptedSubscription === "string") {
          const decrypted = decryptPushRelay<{ subscriptions?: WebPushSubscription[] }>(
            relayDoc.encryptedSubscription,
            cfg.privateKey
          );
          if (Array.isArray(decrypted?.subscriptions)) {
            targetSubs = decrypted.subscriptions
              .map(normalizePushSub)
              .filter((s): s is WebPushSubscription => Boolean(s));
          }
        }
      }

      if (targetSubs.length === 0) {
        return res.json({ success: false, sentCount: 0, message: "No active push device registered for this admin." });
      }

      const sentCount = await sendRichWebPush(targetSubs, {
        title,
        body,
        url,
        tag: `promo-test-${Date.now()}`,
        image,
        actions: actions.length > 0 ? actions : [{ action: "open_promo", title: "দেখুন" }, { action: "dismiss_later", title: "পরে দেখব" }],
        eventId: `promo-test-${Date.now()}`
      });

      res.json({ success: sentCount > 0, sentCount });
    })
  );

  // --------------------------------------------------------------------------
  // POST /api/promotions/admin-reward-alert
  // Member-authenticated alert notifying admins when a new Amanah Goal reward
  // verification claim is pending — ZERO member writes to admin collections.
  // --------------------------------------------------------------------------
  app.post(
    "/api/promotions/admin-reward-alert",
    safeAsync(async (req, res) => {
      if (!checkRateLimit(`reward-alert:${req.ip || "unknown"}`, 15)) {
        return res.status(429).json({ error: "Too many alert requests." });
      }
      const authHeader = String(req.headers.authorization || "");
      const idToken = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
      if (!idToken) return res.status(401).json({ error: "Missing Bearer authorization token." });
      const tokenUser = await verifyFirebaseIdToken(idToken);
      if (!tokenUser?.localId) return res.status(401).json({ error: "Invalid authentication token." });

      const cfg = getWebPushConfig();
      if (!cfg.configured) {
        return res.json({ success: false, configured: false, sentCount: 0 });
      }

      const planId = String(req.body?.planId || "").trim().slice(0, 80);
      const rewardLabel = String(req.body?.rewardLabel || "Reward").trim().slice(0, 60);
      const memberName = String(req.body?.memberName || tokenUser.displayName || "Member").trim().slice(0, 60);
      const amount = Math.max(0, Number(req.body?.weeklyAmount || 0));

      const relayDoc = await readFirestoreDocWithUserToken("pushRelays", "admin", idToken).catch(() => null);
      if (typeof relayDoc?.encryptedSubscription !== "string") {
        return res.json({ success: true, sentCount: 0, message: "No admin push relay registered." });
      }
      const decrypted = decryptPushRelay<{ subscriptions?: WebPushSubscription[] }>(
        relayDoc.encryptedSubscription,
        cfg.privateKey
      );
      const adminSubs = Array.isArray(decrypted?.subscriptions)
        ? decrypted.subscriptions.map(normalizePushSub).filter((s): s is WebPushSubscription => Boolean(s))
        : [];
      if (adminSubs.length === 0) {
        return res.json({ success: true, sentCount: 0 });
      }

      const sentCount = await sendRichWebPush(adminSubs, {
        title: `পুরস্কার যাচাই বাকি — ${memberName}`,
        body: `নতুন Amanah Goal (৳${amount}/সপ্তাহ) এর জন্য ${rewardLabel} পুরস্কার যাচাইয়ের অপেক্ষায় আছে।`,
        url: "/?admin_section=savings",
        tag: `reward-claim-${planId || tokenUser.localId}`,
        image: PROMO_BANNERS.savings_installment,
        actions: [{ action: "open_promo", title: "যাচাই করুন" }],
        eventId: `reward-claim-${planId || Date.now()}`,
        requireInteraction: true
      });

      res.json({ success: true, sentCount });
    })
  );

  // --------------------------------------------------------------------------
  // POST /api/promotions/track-event
  // Tracks click/dismiss on owner's promo_inbox item and increments stats.
  // --------------------------------------------------------------------------
  app.post(
    "/api/promotions/track-event",
    safeAsync(async (req, res) => {
      const authHeader = String(req.headers.authorization || "");
      const idToken = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
      if (!idToken) return res.status(401).json({ error: "Missing Bearer authorization token." });
      const tokenUser = await verifyFirebaseIdToken(idToken);
      if (!tokenUser?.localId) return res.status(401).json({ error: "Invalid authentication token." });

      const inboxId = String(req.body?.inboxId || "").trim().slice(0, 180);
      const eventType = req.body?.eventType === "dismiss" ? "dismiss" : "click";
      if (!inboxId) return res.status(400).json({ error: "inboxId is required." });

      const inboxDoc = await readFirestoreDocWithUserToken("promo_inbox", inboxId, idToken).catch(() => null);
      if (!inboxDoc) return res.status(404).json({ error: "Promo item not found." });
      if (String(inboxDoc.userId || "") !== tokenUser.localId) {
        return res.status(403).json({ error: "Not authorized for this promotion." });
      }

      const nowIso = new Date().toISOString();
      const updated = {
        ...inboxDoc,
        read: true,
        ...(eventType === "click" ? { clicked: true } : { dismissed: true })
      };
      delete (updated as any).id;
      const adminDb = getAdminDb();
      if (adminDb) {
        await writeAdminDoc(adminDb, "promo_inbox", inboxId, updated);
      } else {
        await patchInboxWithUserToken(inboxId, updated, idToken);
      }

      if (eventType === "click" && !inboxDoc.clicked && adminDb) {
        await incrementStatsBucket(adminDb, "campaign", String(inboxDoc.campaignId || ""), "clicked");
        await incrementStatsBucket(adminDb, "segment", String(inboxDoc.segmentId || ""), "clicked");
        const logDoc = await readAdminDoc(adminDb, "promo_sent_log", inboxId);
        if (logDoc) {
          const nextLog = { ...logDoc, clickedAt: nowIso };
          delete (nextLog as any).id;
          await writeAdminDoc(adminDb, "promo_sent_log", inboxId, nextLog);
        }
      }

      res.json({ success: true });
    })
  );
}
