import type express from "express";
import crypto from "crypto";
import {
  DEFAULT_ACHIEVEMENT_CATALOG,
  DEFAULT_CONTRIBUTION_POLICY,
  buildRankedAnonymousLeaderboard,
  calculateAllocationSplit,
  computeCanonicalPackagePrice,
  computeReserveBalance,
  evaluateAchievements,
  getPeriodKeys,
  normalizeContributionPolicy,
  roundMoney,
  type BronzeLedgerEntryType,
  type BronzeSupportGrant,
  type BronzeSupportLedgerEntry,
  type BronzeSupportReserveSummary,
  type ContributionMemberPrivate,
  type ContributionMigrationReport,
  type ContributionPolicyConfig,
  type ContributionPublicEntry,
  type ContributionRecord,
  type LeaderboardCategory,
  type MigrationRecordDetail
} from "../src/utils/contributionTypes";
import {
  buildPricingSnapshot,
  computeSubscriptionPricing,
  resolveExpectedPayableFromSnapshot,
  type PricingOfferLike
} from "../src/utils/subscriptionPricing";

export interface ContributionRoutesDeps {
  app: express.Express;
  safeAsync: (fn: express.RequestHandler) => express.RequestHandler;
  verifyFirebaseIdToken: (
    idToken: string
  ) => Promise<{ localId: string; email?: string; displayName?: string; emailVerified?: boolean } | null>;
  firebaseConfig: {
    projectId?: string;
    firestoreDatabaseId?: string;
  };
  signingSecret: string;
}

const ADMIN_UID_ALLOWLIST = new Set(["qLF3AOrlPaX4Jv43zy2uOOKeq952"]);
const ADMIN_EMAIL_ALLOWLIST = new Set([
  "tahsinullahtusher999@gmail.com",
  "tahsinullahtusher@gmail.com",
  "admin@tut.org"
]);
const ADMIN_NAME_ALLOWLIST = new Set([
  "Tusnut Jahan",
  "Adnan Chowdhury",
  "Sajib Rahman",
  "Farhana Yasmin",
  "Tahsin Ullah Tusher"
]);

function encodeFirestoreValue(val: any): any {
  if (val === null) return { nullValue: null };
  if (typeof val === "boolean") return { booleanValue: val };
  if (typeof val === "number") {
    if (!Number.isFinite(val)) return { integerValue: "0" };
    if (Number.isInteger(val)) return { integerValue: String(val) };
    return { doubleValue: roundMoney(val) };
  }
  if (typeof val === "string") return { stringValue: val };
  if (val instanceof Date) return { timestampValue: val.toISOString() };
  if (Array.isArray(val)) {
    return { arrayValue: { values: val.map((item) => encodeFirestoreValue(item)) } };
  }
  if (typeof val === "object") {
    const fields: Record<string, any> = {};
    for (const [k, v] of Object.entries(val)) {
      if (v !== undefined) {
        fields[k] = encodeFirestoreValue(v);
      }
    }
    return { mapValue: { fields } };
  }
  return { stringValue: String(val) };
}

function encodeFirestoreFields(obj: Record<string, any>): Record<string, any> {
  const fields: Record<string, any> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined) {
      fields[k] = encodeFirestoreValue(v);
    }
  }
  return fields;
}

function decodeFirestoreValue(val: any): any {
  if (!val || typeof val !== "object") return undefined;
  if ("stringValue" in val) return val.stringValue;
  if ("integerValue" in val) return Number(val.integerValue);
  if ("doubleValue" in val) return Number(val.doubleValue);
  if ("booleanValue" in val) return Boolean(val.booleanValue);
  if ("timestampValue" in val) return val.timestampValue;
  if ("nullValue" in val) return null;
  if ("arrayValue" in val) {
    const values = Array.isArray(val.arrayValue?.values) ? val.arrayValue.values : [];
    return values.map(decodeFirestoreValue);
  }
  if ("mapValue" in val) {
    const fields = val.mapValue?.fields || {};
    const out: Record<string, any> = {};
    for (const [k, v] of Object.entries(fields)) {
      out[k] = decodeFirestoreValue(v);
    }
    return out;
  }
  return undefined;
}

function decodeFirestoreDocument(docJson: any): Record<string, any> & { id: string } {
  const fullName: string = String(docJson?.name || "");
  const id = fullName.split("/").pop() || "";
  const fields = docJson?.fields || {};
  const result: Record<string, any> = { id };
  for (const [k, v] of Object.entries(fields)) {
    result[k] = decodeFirestoreValue(v);
  }
  return result as Record<string, any> & { id: string };
}

export function mountContributionRoutes(deps: ContributionRoutesDeps): void {
  const { app, safeAsync, verifyFirebaseIdToken, firebaseConfig, signingSecret } = deps;

  const projectId = firebaseConfig.projectId || "";
  const databaseId = firebaseConfig.firestoreDatabaseId || "(default)";
  const docsBasePath = `projects/${projectId}/databases/${databaseId}/documents`;
  const apiBaseUrl = `https://firestore.googleapis.com/v1/${docsBasePath}`;

  const docName = (col: string, id: string) => `${docsBasePath}/${col}/${id}`;

  const getDoc = async (col: string, id: string, idToken: string) => {
    const resp = await fetch(`${apiBaseUrl}/${col}/${encodeURIComponent(id)}`, {
      headers: { Authorization: `Bearer ${idToken}` }
    });
    if (resp.status === 404) return null;
    if (!resp.ok) {
      const txt = await resp.text().catch(() => "");
      throw new Error(`Firestore read ${col}/${id} failed (${resp.status}): ${txt.slice(0, 200)}`);
    }
    const json = await resp.json();
    return decodeFirestoreDocument(json);
  };

  const listCollection = async (col: string, idToken: string, maxDocs = 500) => {
    // Firestore REST documents.list GET rejects Firebase ID tokens with 403 on Enterprise databases;
    // structuredQuery via :runQuery evaluates Firestore security rules (`allow list`) properly.
    return runStructuredQuery(col, idToken, [], maxDocs);
  };

  const runStructuredQuery = async (
    col: string,
    idToken: string,
    filters: Array<{ field: string; op: "EQUAL" | "IN"; value: any }>,
    limitCount = 200
  ) => {
    const structuredQuery: any = {
      from: [{ collectionId: col }],
      limit: limitCount
    };
    if (filters.length === 1) {
      structuredQuery.where = {
        fieldFilter: {
          field: { fieldPath: filters[0].field },
          op: filters[0].op,
          value: encodeFirestoreValue(filters[0].value)
        }
      };
    } else if (filters.length > 1) {
      structuredQuery.where = {
        compositeFilter: {
          op: "AND",
          filters: filters.map((f) => ({
            fieldFilter: {
              field: { fieldPath: f.field },
              op: f.op,
              value: encodeFirestoreValue(f.value)
            }
          }))
        }
      };
    }

    const resp = await fetch(`${apiBaseUrl}:runQuery`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${idToken}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({ structuredQuery })
    });
    if (!resp.ok) {
      const txt = await resp.text().catch(() => "");
      throw new Error(`Firestore query ${col} failed (${resp.status}): ${txt.slice(0, 200)}`);
    }
    const rows = await resp.json().catch(() => []);
    if (!Array.isArray(rows)) return [];
    return rows.filter((r) => r?.document).map((r) => decodeFirestoreDocument(r.document));
  };

  const commitWrites = async (writes: any[], idToken: string) => {
    if (writes.length === 0) return;
    const chunkSize = 400;
    for (let i = 0; i < writes.length; i += chunkSize) {
      const slice = writes.slice(i, i + chunkSize);
      const resp = await fetch(`${apiBaseUrl}:commit`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${idToken}`,
          "Content-Type": "application/json"
        },
        body: JSON.stringify({ writes: slice })
      });
      if (!resp.ok) {
        const txt = await resp.text().catch(() => "");
        const err: any = new Error(`Firestore atomic commit failed (${resp.status}): ${txt.slice(0, 300)}`);
        err.statusCode = resp.status;
        throw err;
      }
    }
  };

  const makeUpdateWrite = (
    col: string,
    id: string,
    data: Record<string, any>,
    precondition?: { exists: boolean }
  ) => ({
    update: {
      name: docName(col, id),
      fields: encodeFirestoreFields(data)
    },
    ...(precondition !== undefined ? { currentDocument: precondition } : {})
  });

  const makeDeleteWrite = (col: string, id: string) => ({
    delete: docName(col, id)
  });

  const extractCallerToken = async (req: express.Request, res: express.Response) => {
    const authHeader = String(req.headers.authorization || "");
    const idToken = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
    if (!idToken) {
      res.status(401).json({ success: false, error: "Authentication token missing." });
      return null;
    }
    const tokenUser = await verifyFirebaseIdToken(idToken);
    if (!tokenUser?.localId) {
      res.status(401).json({ success: false, error: "Invalid or expired Firebase session token." });
      return null;
    }
    return { idToken, tokenUser };
  };

  const assertAdminCaller = async (req: express.Request, res: express.Response) => {
    const caller = await extractCallerToken(req, res);
    if (!caller) return null;
    const { idToken, tokenUser } = caller;

    if (ADMIN_UID_ALLOWLIST.has(tokenUser.localId)) return caller;
    const emailLower = (tokenUser.email || "").toLowerCase();
    if (tokenUser.emailVerified && ADMIN_EMAIL_ALLOWLIST.has(emailLower)) {
      return caller;
    }
    const userDoc = await getDoc("users", tokenUser.localId, idToken).catch(() => null);
    if (
      userDoc &&
      (["admin", "superadmin", "authority"].includes(String(userDoc.role || "").toLowerCase()) ||
        ADMIN_NAME_ALLOWLIST.has(String(userDoc.name || "")))
    ) {
      return caller;
    }

    res.status(403).json({ success: false, error: "Authorized administrative permission required." });
    return null;
  };

  const deriveAnonymousIdentity = (uid: string) => {
    const salt = process.env.TUT_ALIAS_SALT?.trim() || signingSecret || "tut-pla-anonymous-salt";
    const docHash = crypto.createHmac("sha256", salt).update(`alias-doc:${uid}`).digest("hex");
    const numHash = crypto.createHmac("sha256", salt).update(`alias-code:${uid}`).digest();
    const numericSuffix = String(((numHash[0] << 8) | numHash[1]) % 9000 + 1000).slice(-3);
    return {
      publicAliasDocId: `pub_${docHash.slice(0, 20)}`,
      publicAlias: `TUT-****${numericSuffix}`
    };
  };

  const getPolicy = async (idToken: string): Promise<ContributionPolicyConfig> => {
    const docData = await getDoc("contribution_settings", "policy", idToken).catch(() => null);
    return normalizeContributionPolicy(docData || DEFAULT_CONTRIBUTION_POLICY);
  };

  const getReserveSummary = async (idToken: string): Promise<BronzeSupportReserveSummary> => {
    const docData = await getDoc("bronze_support_reserve", "main", idToken).catch(() => null);
    if (!docData) {
      return {
        openingBalance: 0,
        totalAllocations: 0,
        historicalAllocations: 0,
        totalExpenditures: 0,
        totalRefundsReversed: 0,
        totalAdjustments: 0,
        availableBalance: 0,
        updatedAt: new Date().toISOString()
      };
    }
    const summary: BronzeSupportReserveSummary = {
      openingBalance: Number(docData.openingBalance) || 0,
      totalAllocations: Number(docData.totalAllocations) || 0,
      historicalAllocations: Number(docData.historicalAllocations) || 0,
      totalExpenditures: Number(docData.totalExpenditures) || 0,
      totalRefundsReversed: Number(docData.totalRefundsReversed) || 0,
      totalAdjustments: Number(docData.totalAdjustments) || 0,
      availableBalance: 0,
      updatedAt: typeof docData.updatedAt === "string" ? docData.updatedAt : new Date().toISOString(),
      updatedBy: docData.updatedBy
    };
    summary.availableBalance = computeReserveBalance(summary);
    return summary;
  };

  const ensureContributionMember = async (
    uid: string,
    idToken: string,
    existingDoc?: (Record<string, any> & { id: string }) | null
  ): Promise<ContributionMemberPrivate> => {
    const raw = existingDoc !== undefined ? existingDoc : await getDoc("contribution_members", uid, idToken);
    const period = getPeriodKeys();
    const derived = deriveAnonymousIdentity(uid);
    if (!raw) {
      return {
        uid,
        publicAlias: derived.publicAlias,
        publicAliasDocId: derived.publicAliasDocId,
        optedOut: false,
        lifetimeVerifiedAmount: 0,
        monthlyVerifiedAmount: 0,
        yearlyVerifiedAmount: 0,
        bronzeSupportAllocatedTotal: 0,
        recentGrowthAmount: 0,
        verifiedTxCount: 0,
        consecutiveMonths: 0,
        currentMonthKey: period.monthKey,
        currentYearKey: period.yearKey,
        activeSinceMonth: period.monthKey,
        unlockedAchievements: [],
        rankHistory: [],
        updatedAt: new Date().toISOString()
      };
    }
    return {
      uid,
      publicAlias: String(raw.publicAlias || derived.publicAlias),
      publicAliasDocId: String(raw.publicAliasDocId || derived.publicAliasDocId),
      optedOut: Boolean(raw.optedOut),
      lifetimeVerifiedAmount: roundMoney(Number(raw.lifetimeVerifiedAmount) || 0),
      monthlyVerifiedAmount:
        raw.currentMonthKey === period.monthKey ? roundMoney(Number(raw.monthlyVerifiedAmount) || 0) : 0,
      yearlyVerifiedAmount:
        raw.currentYearKey === period.yearKey ? roundMoney(Number(raw.yearlyVerifiedAmount) || 0) : 0,
      bronzeSupportAllocatedTotal: roundMoney(Number(raw.bronzeSupportAllocatedTotal) || 0),
      recentGrowthAmount: roundMoney(Number(raw.recentGrowthAmount) || 0),
      verifiedTxCount: Number(raw.verifiedTxCount) || 0,
      consecutiveMonths: Number(raw.consecutiveMonths) || 0,
      currentMonthKey: period.monthKey,
      currentYearKey: period.yearKey,
      activeSinceMonth: String(raw.activeSinceMonth || period.monthKey),
      unlockedAchievements: Array.isArray(raw.unlockedAchievements) ? raw.unlockedAchievements : [],
      rankHistory: Array.isArray(raw.rankHistory) ? raw.rankHistory : [],
      updatedAt: String(raw.updatedAt || new Date().toISOString())
    };
  };

  const toPublicLeaderboardDoc = (m: ContributionMemberPrivate): ContributionPublicEntry => ({
    aliasDocId: m.publicAliasDocId,
    publicAlias: m.publicAlias,
    lifetimeVerifiedAmount: roundMoney(m.lifetimeVerifiedAmount),
    monthlyVerifiedAmount: roundMoney(m.monthlyVerifiedAmount),
    yearlyVerifiedAmount: roundMoney(m.yearlyVerifiedAmount),
    bronzeSupportAllocatedTotal: roundMoney(m.bronzeSupportAllocatedTotal),
    recentGrowthAmount: roundMoney(m.recentGrowthAmount),
    verifiedTxCount: Number(m.verifiedTxCount) || 0,
    currentMonthKey: m.currentMonthKey,
    currentYearKey: m.currentYearKey,
    activeSinceMonth: m.activeSinceMonth,
    unlockedAchievements: m.unlockedAchievements,
    updatedAt: m.updatedAt
  });

  // Recomputes accurate net contributions from non-reversed contribution_records for a given user
  const recomputeMemberTotalsFromRecords = async (
    uid: string,
    idToken: string,
    policy: ContributionPolicyConfig,
    baseMember?: ContributionMemberPrivate
  ): Promise<ContributionMemberPrivate> => {
    const nowPeriod = getPeriodKeys();
    const member = baseMember || (await ensureContributionMember(uid, idToken));
    const records = await runStructuredQuery("contribution_records", idToken, [
      { field: "userId", op: "EQUAL", value: uid }
    ]);

    const thirtyDaysAgoMs = Date.now() - 30 * 24 * 60 * 60 * 1000;
    let lifetime = 0;
    let monthly = 0;
    let yearly = 0;
    let bronzeSupportTotal = 0;
    let recentGrowth = 0;
    let verifiedCount = 0;
    const distinctMonths = new Set<string>();
    let earliestMonth = nowPeriod.monthKey;

    for (const r of records) {
      const net = Math.max(0, roundMoney(Number(r.netVerifiedAmount) || 0));
      const bronzeAmt = Math.max(0, roundMoney(Number(r.bronzeSupportAmount) || 0));
      if (r.status === "refunded" || r.status === "reversed" || net <= 0) {
        continue;
      }
      verifiedCount += 1;
      lifetime = roundMoney(lifetime + net);
      bronzeSupportTotal = roundMoney(bronzeSupportTotal + bronzeAmt);

      const recMonth = String(r.monthKey || getPeriodKeys(r.verifiedAt).monthKey);
      const recYear = String(r.yearKey || getPeriodKeys(r.verifiedAt).yearKey);
      distinctMonths.add(recMonth);
      if (recMonth < earliestMonth) earliestMonth = recMonth;
      if (recYear === nowPeriod.yearKey) yearly = roundMoney(yearly + net);
      if (recMonth === nowPeriod.monthKey) monthly = roundMoney(monthly + net);

      const verTime = new Date(r.verifiedAt || "").getTime();
      if (!isNaN(verTime) && verTime >= thirtyDaysAgoMs) {
        recentGrowth = roundMoney(recentGrowth + net);
      }
    }

    const updated: ContributionMemberPrivate = {
      ...member,
      lifetimeVerifiedAmount: lifetime,
      monthlyVerifiedAmount: monthly,
      yearlyVerifiedAmount: yearly,
      bronzeSupportAllocatedTotal: bronzeSupportTotal,
      recentGrowthAmount: recentGrowth,
      verifiedTxCount: verifiedCount,
      consecutiveMonths: distinctMonths.size,
      currentMonthKey: nowPeriod.monthKey,
      currentYearKey: nowPeriod.yearKey,
      activeSinceMonth: verifiedCount > 0 ? earliestMonth : nowPeriod.monthKey,
      unlockedAchievements: [],
      updatedAt: new Date().toISOString()
    };
    updated.unlockedAchievements = evaluateAchievements(
      {
        verifiedTxCount: updated.verifiedTxCount,
        consecutiveMonths: updated.consecutiveMonths,
        lifetimeVerifiedAmount: updated.lifetimeVerifiedAmount
      },
      policy
    );
    return updated;
  };

  // =========================================================================
  // 1. PUBLIC POLICY & MEMBER CONTRIBUTION ENDPOINTS
  // =========================================================================

  app.get(
    "/api/contributions/policy",
    safeAsync(async (req, res) => {
      const caller = await extractCallerToken(req, res);
      if (!caller) return;
      const policy = await getPolicy(caller.idToken);
      res.json({
        success: true,
        policy,
        achievementCatalog: DEFAULT_ACHIEVEMENT_CATALOG.map((item) => ({
          ...item,
          threshold: policy.achievementThresholds[item.id] ?? item.threshold
        }))
      });
    })
  );

  app.get(
    "/api/contributions/overview",
    safeAsync(async (req, res) => {
      const caller = await extractCallerToken(req, res);
      if (!caller) return;
      const { idToken, tokenUser } = caller;
      const uid = tokenUser.localId;

      const [policy, reserve, existingMemberDoc, records, publicEntries] = await Promise.all([
        getPolicy(idToken),
        getReserveSummary(idToken),
        getDoc("contribution_members", uid, idToken).catch(() => null),
        runStructuredQuery("contribution_records", idToken, [{ field: "userId", op: "EQUAL", value: uid }]),
        listCollection("contribution_public_leaderboard", idToken, 500)
      ]);

      const member = await ensureContributionMember(uid, idToken, existingMemberDoc);

      // Persist member alias record cleanly on first visit if not created yet
      if (!existingMemberDoc) {
        try {
          await commitWrites(
            [makeUpdateWrite("contribution_members", uid, member, { exists: false })],
            idToken
          );
        } catch {
          // Ignore concurrent init race
        }
      }

      const publicTyped = publicEntries as unknown as ContributionPublicEntry[];
      const sinceBoard = buildRankedAnonymousLeaderboard(publicTyped, "since_joining", member.publicAliasDocId);
      const yearBoard = buildRankedAnonymousLeaderboard(publicTyped, "this_year", member.publicAliasDocId);
      const monthBoard = buildRankedAnonymousLeaderboard(publicTyped, "this_month", member.publicAliasDocId);
      const impactBoard = buildRankedAnonymousLeaderboard(publicTyped, "support_impact", member.publicAliasDocId);
      const growthBoard = buildRankedAnonymousLeaderboard(publicTyped, "recent_growth", member.publicAliasDocId);

      // Update rankHistory snapshot smoothly if opted in & non-zero
      const sortedRecords = [...records].sort((a, b) =>
        String(b.verifiedAt || "").localeCompare(String(a.verifiedAt || ""))
      );

      res.json({
        success: true,
        policy,
        achievementCatalog: DEFAULT_ACHIEVEMENT_CATALOG.map((item) => ({
          ...item,
          threshold: policy.achievementThresholds[item.id] ?? item.threshold
        })),
        bronzeSupportReserveSummary: {
          availableBalance: reserve.availableBalance,
          totalAllocations: reserve.totalAllocations,
          historicalAllocations: reserve.historicalAllocations,
          totalExpenditures: reserve.totalExpenditures,
          updatedAt: reserve.updatedAt
        },
        member: {
          ...member,
          // Never expose another user's data; member sees their own alias + real totals
          ranks: {
            since_joining: sinceBoard.callerRank,
            this_year: yearBoard.callerRank,
            this_month: monthBoard.callerRank,
            support_impact: impactBoard.callerRank,
            recent_growth: growthBoard.callerRank
          },
          totalPublicContributors: sinceBoard.totalContributors
        },
        history: sortedRecords
      });
    })
  );

  app.get(
    "/api/contributions/leaderboard",
    safeAsync(async (req, res) => {
      const caller = await extractCallerToken(req, res);
      if (!caller) return;
      const { idToken, tokenUser } = caller;

      const rawCat = String(req.query.category || "since_joining");
      const validCats: LeaderboardCategory[] = [
        "since_joining",
        "this_year",
        "this_month",
        "support_impact",
        "recent_growth"
      ];
      const category: LeaderboardCategory = validCats.includes(rawCat as LeaderboardCategory)
        ? (rawCat as LeaderboardCategory)
        : "since_joining";

      const page = Math.max(1, parseInt(String(req.query.page || "1"), 10) || 1);
      const limit = Math.min(50, Math.max(5, parseInt(String(req.query.limit || "20"), 10) || 20));
      const search = String(req.query.search || "").trim();

      const [memberDoc, publicEntries] = await Promise.all([
        getDoc("contribution_members", tokenUser.localId, idToken).catch(() => null),
        listCollection("contribution_public_leaderboard", idToken, 600)
      ]);
      const member = await ensureContributionMember(tokenUser.localId, idToken, memberDoc);

      const { rows, totalContributors, callerRank } = buildRankedAnonymousLeaderboard(
        publicEntries as unknown as ContributionPublicEntry[],
        category,
        member.optedOut ? null : member.publicAliasDocId,
        search
      );

      const start = (page - 1) * limit;
      const paginated = rows.slice(start, start + limit);

      res.json({
        success: true,
        category,
        page,
        limit,
        totalItems: rows.length,
        totalPages: Math.max(1, Math.ceil(rows.length / limit)),
        totalContributors,
        callerOptedOut: member.optedOut,
        callerPublicAlias: member.publicAlias,
        callerRank: member.optedOut ? null : callerRank,
        entries: paginated
      });
    })
  );

  app.post(
    "/api/contributions/opt-out",
    safeAsync(async (req, res) => {
      const caller = await extractCallerToken(req, res);
      if (!caller) return;
      const { idToken, tokenUser } = caller;
      const optedOut = Boolean(req.body?.optedOut);

      const [policy, existingMember] = await Promise.all([
        getPolicy(idToken),
        getDoc("contribution_members", tokenUser.localId, idToken).catch(() => null)
      ]);
      const member = await ensureContributionMember(tokenUser.localId, idToken, existingMember);
      const nowIso = new Date().toISOString();
      const updatedMember: ContributionMemberPrivate = {
        ...member,
        optedOut,
        updatedAt: nowIso
      };

      const writes: any[] = [makeUpdateWrite("contribution_members", tokenUser.localId, updatedMember)];
      if (optedOut || updatedMember.lifetimeVerifiedAmount <= 0) {
        writes.push(makeDeleteWrite("contribution_public_leaderboard", updatedMember.publicAliasDocId));
      } else {
        writes.push(
          makeUpdateWrite(
            "contribution_public_leaderboard",
            updatedMember.publicAliasDocId,
            toPublicLeaderboardDoc(updatedMember)
          )
        );
      }

      await commitWrites(writes, idToken);

      res.json({
        success: true,
        optedOut,
        publicAlias: updatedMember.publicAlias,
        achievementsCount: updatedMember.unlockedAchievements.length,
        policyPercent: policy.bronzeSupportAllocationPercent
      });
    })
  );

  // Server-Authoritative Instant Subscription Purchase with Account Balance
  app.post(
    "/api/contributions/purchase-with-balance",
    safeAsync(async (req, res) => {
      const caller = await extractCallerToken(req, res);
      if (!caller) return;
      const { idToken, tokenUser } = caller;
      const uid = tokenUser.localId;

      const rawTier = String(req.body?.tier || "bronze").toLowerCase();
      const rawMonths = Number(req.body?.durationMonths) || 1;
      const idempotencyKey = String(req.body?.idempotencyKey || "").trim();
      const hasClientExpectedAmount =
        req.body?.expectedAmount !== undefined && req.body?.expectedAmount !== null && req.body?.expectedAmount !== "";
      const clientExpectedAmount = hasClientExpectedAmount ? Math.round(Number(req.body.expectedAmount)) : null;

      if (rawTier === "bronze") {
        return res.status(400).json({
          success: false,
          error: "Bronze Basic is free and does not process monetary contributions."
        });
      }

      if (idempotencyKey) {
        const existingIdem = await getDoc("contribution_records", idempotencyKey, idToken).catch(() => null);
        if (existingIdem) {
          return res.status(200).json({
            success: true,
            idempotentReplay: true,
            record: existingIdem
          });
        }
      }

      const [userDoc, policy, reserve, memberDoc, rawOffers] = await Promise.all([
        getDoc("users", uid, idToken),
        getPolicy(idToken),
        getReserveSummary(idToken),
        getDoc("contribution_members", uid, idToken).catch(() => null),
        listCollection("promo_offers", idToken, 100).catch(() => [])
      ]);

      if (!userDoc || userDoc.status !== "approved") {
        return res.status(403).json({
          success: false,
          error: "Membership must be approved before purchasing a subscription."
        });
      }

      const now = new Date();
      const nowIso = now.toISOString();
      const computedPricing = computeSubscriptionPricing({
        targetTier: rawTier,
        memberTier: userDoc.subscriptionTier || "bronze",
        offers: rawOffers as PricingOfferLike[],
        durationMonths: rawMonths,
        includeLateBuffer: false,
        now
      });
      const pricing = {
        tier: computedPricing.tier,
        durationMonths: computedPricing.durationMonths,
        netSubscriptionFee: computedPricing.discountedPrice,
        finalPayable: computedPricing.payableAmount
      };
      if (pricing.tier === "bronze" || pricing.finalPayable <= 0) {
        return res.status(400).json({
          success: false,
          error: "Bronze Basic is free and does not process monetary contributions."
        });
      }

      // Guard against stale or tampered client price
      if (
        hasClientExpectedAmount &&
        (!Number.isFinite(clientExpectedAmount) || clientExpectedAmount !== pricing.finalPayable)
      ) {
        return res.status(409).json({
          success: false,
          error: `Subscription price updated to ৳${pricing.finalPayable.toLocaleString()}. Please review the latest price before confirming.`,
          expectedAmount: pricing.finalPayable,
          pricing: computedPricing
        });
      }

      const pricingSnapshot = buildPricingSnapshot(computedPricing, nowIso);

      const currentDeposit = Number(userDoc.totalDeposit) || 0;
      if (currentDeposit < pricing.finalPayable) {
        return res.status(400).json({
          success: false,
          error: `Insufficient Account Balance. Available: ৳${currentDeposit.toLocaleString()}, Required: ৳${pricing.finalPayable.toLocaleString()}.`
        });
      }

      const newDeposit = roundMoney(currentDeposit - pricing.finalPayable);
      const period = getPeriodKeys(now);

      let expiresAt = new Date();
      if (userDoc.subscriptionStatus === "active" && userDoc.subscriptionExpiresAt) {
        const currentExp = new Date(userDoc.subscriptionExpiresAt);
        if (currentExp > now) expiresAt = currentExp;
      }
      expiresAt.setDate(expiresAt.getDate() + pricing.durationMonths * 30);

      let baseLimit = pricing.tier === "gold" ? 2500 : 1500;
      const prevStreak = Number(userDoc.continuousSubscriptionMonths) || 0;
      const nextStreak = prevStreak + pricing.durationMonths;
      if (nextStreak >= 3) baseLimit += 500;

      const txId = idempotencyKey && /^[a-zA-Z0-9_-]{8,100}$/.test(idempotencyKey)
        ? idempotencyKey
        : `SUB_${uid.slice(0, 8)}_${Date.now()}`;
      const memoId = `TUT-${Date.now().toString().slice(-6)}`;
      const trxRef = `SUB-BAL-${Date.now().toString(36).toUpperCase()}`;

      // Calculate authoritative contribution amount (exclude late buffer unless configured)
      const contributableAmount = policy.lateBufferIncludedInContribution
        ? pricing.finalPayable
        : pricing.netSubscriptionFee;
      const split = calculateAllocationSplit(contributableAmount, policy);

      const member = await ensureContributionMember(uid, idToken, memberDoc);
      const updatedMember: ContributionMemberPrivate = {
        ...member,
        lifetimeVerifiedAmount: roundMoney(member.lifetimeVerifiedAmount + contributableAmount),
        monthlyVerifiedAmount: roundMoney(member.monthlyVerifiedAmount + contributableAmount),
        yearlyVerifiedAmount: roundMoney(member.yearlyVerifiedAmount + contributableAmount),
        bronzeSupportAllocatedTotal: roundMoney(member.bronzeSupportAllocatedTotal + split.bronzeSupportAmount),
        recentGrowthAmount: roundMoney(member.recentGrowthAmount + contributableAmount),
        verifiedTxCount: member.verifiedTxCount + 1,
        consecutiveMonths: member.consecutiveMonths + pricing.durationMonths,
        currentMonthKey: period.monthKey,
        currentYearKey: period.yearKey,
        updatedAt: nowIso
      };
      updatedMember.unlockedAchievements = evaluateAchievements(
        {
          verifiedTxCount: updatedMember.verifiedTxCount,
          consecutiveMonths: updatedMember.consecutiveMonths,
          lifetimeVerifiedAmount: updatedMember.lifetimeVerifiedAmount
        },
        policy
      );

      // Update reserve summary deterministically
      const balanceBefore = reserve.availableBalance;
      const nextReserve: BronzeSupportReserveSummary = {
        ...reserve,
        totalAllocations: roundMoney(reserve.totalAllocations + split.bronzeSupportAmount),
        availableBalance: 0,
        updatedAt: nowIso,
        updatedBy: uid
      };
      nextReserve.availableBalance = computeReserveBalance(nextReserve);

      const contribRecord: ContributionRecord = {
        recordId: txId,
        idempotencyKey: txId,
        sourceTxId: txId,
        userId: uid,
        publicAlias: updatedMember.publicAlias,
        plan: pricing.tier,
        durationMonths: pricing.durationMonths,
        grossAmount: pricing.finalPayable,
        refundedAmount: 0,
        netVerifiedAmount: contributableAmount,
        allocationPercent: split.allocationPercent,
        bronzeSupportAmount: split.bronzeSupportAmount,
        lendingReserveAmount: roundMoney(pricing.finalPayable - split.bronzeSupportAmount),
        paymentMethod: "Account Balance",
        paymentRef: trxRef,
        status: "verified",
        isHistorical: false,
        reconciledForReserve: true,
        verifiedAt: nowIso,
        monthKey: period.monthKey,
        yearKey: period.yearKey,
        updatedAt: nowIso,
        ...pricingSnapshot
      };

      const ledgerEntryId = `bsl_alloc_${txId}`;
      const ledgerEntry: BronzeSupportLedgerEntry = {
        entryId: ledgerEntryId,
        type: "allocation",
        amount: split.bronzeSupportAmount,
        signedDelta: split.bronzeSupportAmount,
        balanceBefore,
        balanceAfter: nextReserve.availableBalance,
        referenceId: txId,
        sourceTxId: txId,
        reason: `Verified ${pricing.tier.toUpperCase()} (${pricing.durationMonths}M) allocation (${split.allocationPercent}%)`,
        actorUid: uid,
        actorEmail: tokenUser.email || userDoc.email || "member@tut.org",
        timestamp: nowIso
      };

      // Update primary lending funds ONLY with primary lending share (so Bronze Support Reserve stays isolated!)
      const existingFunds = await getDoc("system_controls", "funds", idToken).catch(() => null);
      const existingReserves = await getDoc("system_controls", "reserves", idToken).catch(() => null);

      const lendingShare = roundMoney(pricing.finalPayable - split.bronzeSupportAmount);
      const nextPersonalFund = roundMoney((Number(existingFunds?.personalFund) || 0) + lendingShare);
      const nextSubFund = roundMoney((Number(existingFunds?.subscriptionFund) || 0) + lendingShare);
      const nextTotalReserve = roundMoney((Number(existingFunds?.totalReserve) || 0) + lendingShare);
      const nextPrimaryTarget = roundMoney((Number(existingReserves?.primaryTarget) || 0) + lendingShare);
      const nextSubReserveContrib = roundMoney(
        (Number(existingReserves?.subscriptionReserveContribution) || 0) + lendingShare
      );

      const auditId = `aud_sub_${txId}`;
      const writes: any[] = [
        makeUpdateWrite("users", uid, {
          ...userDoc,
          totalDeposit: newDeposit,
          subscriptionStatus: "active",
          subscriptionTier: pricing.tier,
          subscriptionExpiresAt: expiresAt.toISOString(),
          continuousSubscriptionMonths: nextStreak,
          borrowingLimit: baseLimit,
          lastSubscriptionPaidAt: nowIso,
          updatedAt: nowIso
        }),
        makeUpdateWrite(
          "transactions",
          txId,
          {
            userId: uid,
            userName: userDoc.name || "T.U.T. Member",
            type: "subscription",
            amount: pricing.finalPayable,
            method: "Account Balance",
            accountNumber: userDoc.memberId || userDoc.phone || "INTERNAL-WALLET",
            transactionId: trxRef,
            memoId,
            status: "confirmed",
            subscriptionTier: pricing.tier,
            subscriptionMonths: pricing.durationMonths,
            ...pricingSnapshot,
            approvedAt: nowIso,
            timestamp: now
          },
          { exists: false }
        ),
        makeUpdateWrite("contribution_records", txId, contribRecord, { exists: false }),
        makeUpdateWrite("contribution_members", uid, updatedMember),
        makeUpdateWrite("bronze_support_reserve", "main", nextReserve),
        makeUpdateWrite("bronze_support_ledger", ledgerEntryId, ledgerEntry, { exists: false }),
        makeUpdateWrite("system_controls", "funds", {
          ...(existingFunds || {}),
          personalFund: nextPersonalFund,
          subscriptionFund: nextSubFund,
          totalReserve: nextTotalReserve,
          updatedAt: now
        }),
        makeUpdateWrite("system_controls", "reserves", {
          ...(existingReserves || {}),
          primaryTarget: nextPrimaryTarget,
          subscriptionReserveContribution: nextSubReserveContrib,
          updatedAt: nowIso
        }),
        makeUpdateWrite("audit_logs", auditId, {
          timestamp: now,
          actorEmail: userDoc.email || tokenUser.email || "member@tut.org",
          actorName: userDoc.name || "Member",
          action: "VERIFIED_SUBSCRIPTION_CONTRIBUTION",
          details: `Verified ${pricing.tier.toUpperCase()} (${pricing.durationMonths}M) purchase ৳${pricing.finalPayable}. Contribution: ৳${contributableAmount} -> Bronze Support Reserve +৳${split.bronzeSupportAmount}, Lending Pool +৳${lendingShare}.`,
          severity: "info"
        })
      ];

      if (!updatedMember.optedOut) {
        writes.push(
          makeUpdateWrite(
            "contribution_public_leaderboard",
            updatedMember.publicAliasDocId,
            toPublicLeaderboardDoc(updatedMember)
          )
        );
      }

      try {
        await commitWrites(writes, idToken);
      } catch (err: any) {
        if (err?.statusCode === 409) {
          return res.status(409).json({
            success: false,
            error: "Duplicate payment transaction detected. Contribution has already been recorded."
          });
        }
        throw err;
      }

      res.json({
        success: true,
        txId,
        memoId,
        transactionRef: trxRef,
        newDeposit,
        newBorrowLimit: baseLimit,
        pricingSnapshot,
        record: contribRecord,
        member: updatedMember,
        bronzeReserveAvailable: nextReserve.availableBalance
      });
    })
  );

  // Submit external payment (bKash, Nagad, Cash) -> ALWAYS Pending until verified by Admin!
  app.post(
    "/api/contributions/submit-external-slip",
    safeAsync(async (req, res) => {
      const caller = await extractCallerToken(req, res);
      if (!caller) return;
      const { idToken, tokenUser } = caller;
      const uid = tokenUser.localId;

      const { tier, durationMonths, paymentMethod, accountNumber, transactionId } = req.body || {};
      const cleanTrx = String(transactionId || "").trim().toUpperCase();
      const cleanAcct = String(accountNumber || "").trim();
      const cleanMethod =
        paymentMethod === "Nagad" || paymentMethod === "nagad"
          ? "Nagad"
          : paymentMethod === "Cash" || paymentMethod === "desk"
          ? "Cash"
          : "Bkash";

      if (!cleanAcct || cleanAcct.length < 6) {
        return res.status(400).json({ success: false, error: "Valid sender phone/account number required." });
      }
      if (cleanMethod !== "Cash" && (!cleanTrx || cleanTrx.length < 4)) {
        return res.status(400).json({ success: false, error: "Valid payment TrxID required." });
      }

      const hasClientExpectedAmount =
        req.body?.expectedAmount !== undefined && req.body?.expectedAmount !== null && req.body?.expectedAmount !== "";
      const clientExpectedAmount = hasClientExpectedAmount ? Math.round(Number(req.body.expectedAmount)) : null;

      if (String(tier || "").toLowerCase() === "bronze") {
        return res.status(400).json({ success: false, error: "Free Bronze does not require external payment." });
      }

      const [userDoc, rawOffers] = await Promise.all([
        getDoc("users", uid, idToken),
        listCollection("promo_offers", idToken, 100).catch(() => [])
      ]);
      if (!userDoc || userDoc.status !== "approved") {
        return res.status(403).json({ success: false, error: "Approved membership required." });
      }

      const now = new Date();
      const nowIso = now.toISOString();
      const computedPricing = computeSubscriptionPricing({
        targetTier: String(tier || "silver"),
        memberTier: userDoc.subscriptionTier || "bronze",
        offers: rawOffers as PricingOfferLike[],
        durationMonths: Number(durationMonths) || 1,
        includeLateBuffer: false,
        now
      });
      const pricing = {
        tier: computedPricing.tier,
        durationMonths: computedPricing.durationMonths,
        finalPayable: computedPricing.payableAmount
      };
      if (pricing.tier === "bronze" || pricing.finalPayable <= 0) {
        return res.status(400).json({ success: false, error: "Free Bronze does not require external payment." });
      }

      // Guard against stale or tampered client price
      if (
        hasClientExpectedAmount &&
        (!Number.isFinite(clientExpectedAmount) || clientExpectedAmount !== pricing.finalPayable)
      ) {
        return res.status(409).json({
          success: false,
          error: `Subscription price updated to ৳${pricing.finalPayable.toLocaleString()}. Please review the latest price before submitting.`,
          expectedAmount: pricing.finalPayable,
          pricing: computedPricing
        });
      }
      const pricingSnapshot = buildPricingSnapshot(computedPricing, nowIso);

      // Check duplicate TrxID for this user's pending/confirmed txs
      if (cleanTrx) {
        const userTxs = await runStructuredQuery("transactions", idToken, [
          { field: "userId", op: "EQUAL", value: uid }
        ]);
        const dup = userTxs.find(
          (t) =>
            String(t.transactionId || "").toUpperCase() === cleanTrx &&
            t.status !== "rejected" &&
            t.status !== "cancelled"
        );
        if (dup) {
          return res.status(409).json({
            success: false,
            error: `Transaction ID ${cleanTrx} has already been submitted (${dup.status}).`
          });
        }
      }

      const txId = `SUB_EXT_${uid.slice(0, 6)}_${Date.now()}`;
      const memoId = `TUT-${Date.now().toString().slice(-6)}`;
      const effectiveTrx = cleanTrx || `CASH-${Date.now().toString().slice(-6)}`;

      await commitWrites(
        [
          makeUpdateWrite(
            "transactions",
            txId,
            {
              userId: uid,
              userName: userDoc.name || "Member",
              type: "subscription",
              amount: pricing.finalPayable,
              method: cleanMethod,
              accountNumber: cleanAcct,
              transactionId: effectiveTrx,
              memoId,
              status: "pending",
              subscriptionTier: pricing.tier,
              subscriptionMonths: pricing.durationMonths,
              ...pricingSnapshot,
              timestamp: now
            },
            { exists: false }
          )
        ],
        idToken
      );

      res.json({
        success: true,
        txId,
        memoId,
        transactionId: effectiveTrx,
        status: "pending",
        amount: pricing.finalPayable,
        pricingSnapshot,
        message: "Payment slip submitted to Clearing Desk. Contribution & Reserve allocation credit once verified."
      });
    })
  );

  // =========================================================================
  // 2. ADMIN CONTRIBUTION, RESERVE, GRANTS & MIGRATION ENDPOINTS
  // =========================================================================

  app.get(
    "/api/admin/contributions/dashboard",
    safeAsync(async (req, res) => {
      const caller = await assertAdminCaller(req, res);
      if (!caller) return;
      const { idToken } = caller;

      const [
        policy,
        reserve,
        ledgerEntries,
        grants,
        records,
        members,
        publicEntries,
        migrations,
        allSubTxs,
        legacySubFunds,
        allUsers
      ] = await Promise.all([
        getPolicy(idToken),
        getReserveSummary(idToken),
        listCollection("bronze_support_ledger", idToken, 500),
        listCollection("bronze_support_grants", idToken, 300),
        listCollection("contribution_records", idToken, 800),
        listCollection("contribution_members", idToken, 500),
        listCollection("contribution_public_leaderboard", idToken, 500),
        listCollection("contribution_migrations", idToken, 100),
        runStructuredQuery("transactions", idToken, [{ field: "type", op: "EQUAL", value: "subscription" }], 800),
        listCollection("subscription_funds", idToken, 600),
        listCollection("users", idToken, 600)
      ]);

      const nowPeriod = getPeriodKeys();
      const userMap = new Map(allUsers.map((u) => [u.id, u]));

      // Subscription overview metrics across contribution_records & transactions
      let totalVerifiedRevenue = 0;
      let totalRefunds = 0;
      let monthlyRevenue = 0;
      let yearlyRevenue = 0;
      const planBreakdown: Record<string, { count: number; grossAmount: number; netAmount: number }> = {
        bronze: { count: 0, grossAmount: 0, netAmount: 0 },
        silver: { count: 0, grossAmount: 0, netAmount: 0 },
        gold: { count: 0, grossAmount: 0, netAmount: 0 }
      };

      for (const r of records) {
        const gross = Number(r.grossAmount) || 0;
        const refunded = Number(r.refundedAmount) || 0;
        const net = Number(r.netVerifiedAmount) || 0;
        const plan = String(r.plan || "bronze").toLowerCase();

        totalRefunds = roundMoney(totalRefunds + refunded);
        if (r.status !== "refunded" && r.status !== "reversed") {
          totalVerifiedRevenue = roundMoney(totalVerifiedRevenue + net);
          if (r.yearKey === nowPeriod.yearKey) yearlyRevenue = roundMoney(yearlyRevenue + net);
          if (r.monthKey === nowPeriod.monthKey) monthlyRevenue = roundMoney(monthlyRevenue + net);
        }
        if (!planBreakdown[plan]) planBreakdown[plan] = { count: 0, grossAmount: 0, netAmount: 0 };
        planBreakdown[plan].count += 1;
        planBreakdown[plan].grossAmount = roundMoney(planBreakdown[plan].grossAmount + gross);
        planBreakdown[plan].netAmount = roundMoney(planBreakdown[plan].netAmount + net);
      }

      const pendingSubTxs = allSubTxs.filter((t) => t.status === "pending");
      const bronzeEligibleMembers = allUsers.filter(
        (u) => u.status === "approved" && (u.subscriptionTier === "bronze" || !u.subscriptionTier)
      );

      // Admin member directory enriched with real name + public alias
      const enrichedMembers = (members as unknown as ContributionMemberPrivate[]).map((m) => {
        const u = userMap.get(m.uid);
        return {
          ...m,
          memberName: u?.name || "Unknown Member",
          memberEmail: u?.email || "",
          memberId: u?.memberId || ""
        };
      });

      const publicTyped = publicEntries as unknown as ContributionPublicEntry[];
      const leaderboards = {
        since_joining: buildRankedAnonymousLeaderboard(publicTyped, "since_joining").rows,
        this_month: buildRankedAnonymousLeaderboard(publicTyped, "this_month").rows,
        this_year: buildRankedAnonymousLeaderboard(publicTyped, "this_year").rows
      };

      res.json({
        success: true,
        policy,
        achievementCatalog: DEFAULT_ACHIEVEMENT_CATALOG.map((item) => ({
          ...item,
          threshold: policy.achievementThresholds[item.id] ?? item.threshold
        })),
        subscriptionOverview: {
          totalVerifiedRevenue,
          verifiedPaymentsCount: records.filter((r) => r.status !== "refunded" && r.status !== "reversed").length,
          monthlyRevenue,
          yearlyRevenue,
          totalRefunds,
          pendingApprovalsCount: pendingSubTxs.length,
          planBreakdown
        },
        pendingSubscriptionTransactions: pendingSubTxs,
        bronzeSupportReserve: reserve,
        ledgerEntries: [...ledgerEntries].sort((a, b) =>
          String(b.timestamp || "").localeCompare(String(a.timestamp || ""))
        ),
        grants: [...grants].sort((a, b) =>
          String(b.createdAt || "").localeCompare(String(a.createdAt || ""))
        ),
        eligibleBronzeMembersCount: bronzeEligibleMembers.length,
        contributionRecords: [...records].sort((a, b) =>
          String(b.verifiedAt || "").localeCompare(String(a.verifiedAt || ""))
        ),
        members: enrichedMembers.sort((a, b) => b.lifetimeVerifiedAmount - a.lifetimeVerifiedAmount),
        leaderboards,
        migrations: [...migrations].sort((a, b) =>
          String(b.executedAt || "").localeCompare(String(a.executedAt || ""))
        ),
        legacyStats: {
          legacyTransactionsCount: allSubTxs.length,
          legacySubscriptionFundsCount: legacySubFunds.length
        }
      });
    })
  );

  // Admin Verify Pending Subscription Transaction (Idempotent + Atomic)
  app.post(
    "/api/admin/contributions/verify-transaction",
    safeAsync(async (req, res) => {
      const caller = await assertAdminCaller(req, res);
      if (!caller) return;
      const { idToken, tokenUser } = caller;
      const txId = String(req.body?.txId || "").trim();
      const notes = String(req.body?.notes || "Verified by Clearing Desk").trim().slice(0, 500);

      if (!txId) {
        return res.status(400).json({ success: false, error: "txId is required." });
      }

      const [txDoc, existingRecord, policy, reserve] = await Promise.all([
        getDoc("transactions", txId, idToken),
        getDoc("contribution_records", txId, idToken).catch(() => null),
        getPolicy(idToken),
        getReserveSummary(idToken)
      ]);

      if (!txDoc || txDoc.type !== "subscription") {
        return res.status(404).json({ success: false, error: "Subscription transaction not found." });
      }
      if (existingRecord || txDoc.status === "confirmed") {
        return res.status(409).json({
          success: false,
          error: "This subscription payment has already been verified and allocated."
        });
      }
      if (txDoc.status === "rejected" || txDoc.status === "cancelled" || txDoc.status === "refunded") {
        return res.status(400).json({
          success: false,
          error: `Cannot verify a ${txDoc.status} transaction.`
        });
      }

      const uid = String(txDoc.userId || "");
      const [userDoc, memberDoc, existingFunds, existingReserves] = await Promise.all([
        getDoc("users", uid, idToken),
        getDoc("contribution_members", uid, idToken).catch(() => null),
        getDoc("system_controls", "funds", idToken).catch(() => null),
        getDoc("system_controls", "reserves", idToken).catch(() => null)
      ]);
      if (!userDoc) {
        return res.status(404).json({ success: false, error: "Member account record missing." });
      }

      const now = new Date();
      const nowIso = now.toISOString();
      const period = getPeriodKeys(now);
      const grossAmount = roundMoney(Number(txDoc.amount) || 0);
      const tier = String(txDoc.subscriptionTier || "bronze").toLowerCase();
      const months = Number(txDoc.subscriptionMonths) || 1;
      const rawOffers = await listCollection("promo_offers", idToken, 100).catch(() => []);
      const pricingVerification = resolveExpectedPayableFromSnapshot(
        txDoc,
        rawOffers as PricingOfferLike[],
        userDoc.subscriptionTier || "bronze",
        now
      );

      if (pricingVerification.isUnderpaid) {
        return res.status(400).json({
          success: false,
          error: `Underpaid subscription: received ৳${pricingVerification.paidAmount.toLocaleString()}, expected ৳${pricingVerification.expectedPayable.toLocaleString()}.`,
          pricingVerification
        });
      }

      const contributableAmount =
        grossAmount <= 0
          ? 0
          : policy.lateBufferIncludedInContribution
          ? grossAmount
          : Math.min(grossAmount, pricingVerification.expectedPayable || grossAmount);
      const split = calculateAllocationSplit(contributableAmount, policy);

      // Update User Subscription State
      let expiresAt = new Date();
      if (userDoc.subscriptionStatus === "active" && userDoc.subscriptionExpiresAt) {
        const currentExp = new Date(userDoc.subscriptionExpiresAt);
        if (currentExp > now) expiresAt = currentExp;
      }
      expiresAt.setDate(expiresAt.getDate() + months * 30);

      let baseLimit = tier === "gold" ? 2500 : tier === "silver" ? 1500 : 500;
      const nextStreak = (Number(userDoc.continuousSubscriptionMonths) || 0) + months;
      if (nextStreak >= 3) baseLimit += 500;

      const cleanMemoId = txDoc.memoId || `TUT-MEMO-${Math.floor(100000 + Math.random() * 900000)}`;
      const adminEmail = tokenUser.email || "admin@tut.org";

      const writes: any[] = [
        makeUpdateWrite("users", uid, {
          ...userDoc,
          subscriptionTier: tier,
          subscriptionStatus: "active",
          subscriptionExpiresAt: expiresAt.toISOString(),
          continuousSubscriptionMonths: nextStreak,
          borrowingLimit: baseLimit,
          lastSubscriptionPaidAt: nowIso,
          updatedAt: nowIso
        }),
        makeUpdateWrite("transactions", txId, {
          ...txDoc,
          status: "confirmed",
          memoId: cleanMemoId,
          exactAmount: grossAmount,
          decidedBy: adminEmail,
          decidedAt: nowIso,
          adminNotes: `${txDoc.adminNotes || ""}\n[${now.toLocaleDateString()}] Verified by ${adminEmail}: ${notes}`.trim(),
          updatedAt: nowIso
        })
      ];

      if (contributableAmount > 0) {
        const member = await ensureContributionMember(uid, idToken, memberDoc);
        const updatedMember: ContributionMemberPrivate = {
          ...member,
          lifetimeVerifiedAmount: roundMoney(member.lifetimeVerifiedAmount + contributableAmount),
          monthlyVerifiedAmount: roundMoney(member.monthlyVerifiedAmount + contributableAmount),
          yearlyVerifiedAmount: roundMoney(member.yearlyVerifiedAmount + contributableAmount),
          bronzeSupportAllocatedTotal: roundMoney(member.bronzeSupportAllocatedTotal + split.bronzeSupportAmount),
          recentGrowthAmount: roundMoney(member.recentGrowthAmount + contributableAmount),
          verifiedTxCount: member.verifiedTxCount + 1,
          consecutiveMonths: member.consecutiveMonths + months,
          currentMonthKey: period.monthKey,
          currentYearKey: period.yearKey,
          updatedAt: nowIso
        };
        updatedMember.unlockedAchievements = evaluateAchievements(
          {
            verifiedTxCount: updatedMember.verifiedTxCount,
            consecutiveMonths: updatedMember.consecutiveMonths,
            lifetimeVerifiedAmount: updatedMember.lifetimeVerifiedAmount
          },
          policy
        );

        const contribRecord: ContributionRecord = {
          recordId: txId,
          idempotencyKey: txId,
          sourceTxId: txId,
          userId: uid,
          publicAlias: updatedMember.publicAlias,
          plan: tier,
          durationMonths: months,
          grossAmount,
          refundedAmount: 0,
          netVerifiedAmount: contributableAmount,
          allocationPercent: split.allocationPercent,
          bronzeSupportAmount: split.bronzeSupportAmount,
          lendingReserveAmount: roundMoney(grossAmount - split.bronzeSupportAmount),
          paymentMethod: String(txDoc.method || "Bkash"),
          paymentRef: String(txDoc.transactionId || cleanMemoId),
          status: "verified",
          isHistorical: false,
          reconciledForReserve: true,
          verifiedAt: nowIso,
          monthKey: period.monthKey,
          yearKey: period.yearKey,
          updatedAt: nowIso,
          offerId: pricingVerification.offerId,
          offerTitle: pricingVerification.offerTitle,
          basePrice: pricingVerification.basePrice,
          discountPercent: pricingVerification.discountPercent,
          discountAmount: pricingVerification.discountAmount,
          payableAmount: pricingVerification.expectedPayable,
          offerEndAt: pricingVerification.offerEndAt,
          pricingSnapshotAt: typeof txDoc.pricingSnapshotAt === "string" ? txDoc.pricingSnapshotAt : nowIso
        };

        const balanceBefore = reserve.availableBalance;
        const nextReserve: BronzeSupportReserveSummary = {
          ...reserve,
          totalAllocations: roundMoney(reserve.totalAllocations + split.bronzeSupportAmount),
          availableBalance: 0,
          updatedAt: nowIso,
          updatedBy: adminEmail
        };
        nextReserve.availableBalance = computeReserveBalance(nextReserve);

        const ledgerId = `bsl_alloc_${txId}`;
        const ledgerEntry: BronzeSupportLedgerEntry = {
          entryId: ledgerId,
          type: "allocation",
          amount: split.bronzeSupportAmount,
          signedDelta: split.bronzeSupportAmount,
          balanceBefore,
          balanceAfter: nextReserve.availableBalance,
          referenceId: txId,
          sourceTxId: txId,
          reason: `Admin verified ${tier.toUpperCase()} (${months}M) payment allocation (${split.allocationPercent}%)`,
          actorUid: tokenUser.localId,
          actorEmail: adminEmail,
          timestamp: nowIso
        };

        const lendingShare = roundMoney(grossAmount - split.bronzeSupportAmount);
        writes.push(
          makeUpdateWrite("contribution_records", txId, contribRecord, { exists: false }),
          makeUpdateWrite("contribution_members", uid, updatedMember),
          makeUpdateWrite("bronze_support_reserve", "main", nextReserve),
          makeUpdateWrite("bronze_support_ledger", ledgerId, ledgerEntry, { exists: false }),
          makeUpdateWrite("system_controls", "funds", {
            ...(existingFunds || {}),
            personalFund: roundMoney((Number(existingFunds?.personalFund) || 0) + lendingShare),
            subscriptionFund: roundMoney((Number(existingFunds?.subscriptionFund) || 0) + lendingShare),
            updatedAt: now
          }),
          makeUpdateWrite("system_controls", "reserves", {
            ...(existingReserves || {}),
            primaryTarget: roundMoney((Number(existingReserves?.primaryTarget) || 0) + lendingShare),
            updatedAt: nowIso
          })
        );
        if (!updatedMember.optedOut) {
          writes.push(
            makeUpdateWrite(
              "contribution_public_leaderboard",
              updatedMember.publicAliasDocId,
              toPublicLeaderboardDoc(updatedMember)
            )
          );
        }
      }

      writes.push(
        makeUpdateWrite("audit_logs", `aud_verify_${txId}_${Date.now()}`, {
          timestamp: now,
          actorEmail: adminEmail,
          actorName: "Administrator",
          action: "ADMIN_VERIFIED_SUBSCRIPTION_CONTRIBUTION",
          details: `Verified subscription tx ${txId} (paid ৳${grossAmount}, expected ৳${pricingVerification.expectedPayable}${pricingVerification.discountPercent > 0 ? `, base ৳${pricingVerification.basePrice} −${pricingVerification.discountPercent}%` : ""}${pricingVerification.offerExpiredSinceSubmit ? " [offer expired after submit — snapshot honored]" : ""}) -> Contribution ৳${contributableAmount}, Bronze Reserve +৳${split.bronzeSupportAmount}.`,
          severity: "info"
        })
      );

      await commitWrites(writes, idToken);

      res.json({
        success: true,
        txId,
        memoId: cleanMemoId,
        verifiedContribution: contributableAmount,
        bronzeReserveAdded: split.bronzeSupportAmount,
        pricingVerification
      });
    })
  );

  // Full or Partial Subscription Refund + Reversal
  app.post(
    "/api/admin/contributions/refund",
    safeAsync(async (req, res) => {
      const caller = await assertAdminCaller(req, res);
      if (!caller) return;
      const { idToken, tokenUser } = caller;

      const recordId = String(req.body?.recordId || "").trim();
      const refundAmount = roundMoney(Number(req.body?.refundAmount) || 0);
      const reason = String(req.body?.reason || "").trim();
      const creditWalletBalance = Boolean(req.body?.creditWalletBalance);

      if (!recordId || refundAmount <= 0 || reason.length < 4) {
        return res.status(400).json({
          success: false,
          error: "Valid recordId, positive refundAmount, and clear reason are required."
        });
      }

      const [recordDoc, policy, reserve] = await Promise.all([
        getDoc("contribution_records", recordId, idToken),
        getPolicy(idToken),
        getReserveSummary(idToken)
      ]);
      if (!recordDoc) {
        return res.status(404).json({ success: false, error: "Contribution record not found." });
      }
      const currentNet = roundMoney(Number(recordDoc.netVerifiedAmount) || 0);
      if (currentNet <= 0 || recordDoc.status === "refunded" || recordDoc.status === "reversed") {
        return res.status(409).json({ success: false, error: "This contribution has already been fully refunded." });
      }
      if (refundAmount > currentNet) {
        return res.status(400).json({
          success: false,
          error: `Refund amount (৳${refundAmount}) exceeds remaining net verified contribution (৳${currentNet}).`
        });
      }

      const uid = String(recordDoc.userId);
      const isFullRefund = roundMoney(currentNet - refundAmount) <= 0;
      const newNet = isFullRefund ? 0 : roundMoney(currentNet - refundAmount);
      const newRefundedTotal = roundMoney((Number(recordDoc.refundedAmount) || 0) + refundAmount);

      // Proportional Bronze Reserve reversal (only if this record had allocated to reserve)
      const currentBronzeRemaining = roundMoney(Number(recordDoc.bronzeSupportAmount) || 0);
      const ratio = currentNet > 0 ? Math.min(1, refundAmount / currentNet) : 1;
      const bronzeReversal =
        currentBronzeRemaining > 0
          ? isFullRefund
            ? currentBronzeRemaining
            : Math.min(currentBronzeRemaining, roundMoney(currentBronzeRemaining * ratio))
          : 0;
      const remainingBronze = roundMoney(Math.max(0, currentBronzeRemaining - bronzeReversal));

      if (bronzeReversal > reserve.availableBalance) {
        return res.status(409).json({
          success: false,
          error: `Insufficient available Bronze Support Reserve (৳${reserve.availableBalance.toLocaleString()}) to reverse ৳${bronzeReversal.toLocaleString()}. Add reserve adjustment or settle grant deficit first.`
        });
      }

      const now = new Date();
      const nowIso = now.toISOString();
      const adminEmail = tokenUser.email || "admin@tut.org";

      const [txDoc, userDoc, memberDoc] = await Promise.all([
        recordDoc.sourceTxId ? getDoc("transactions", String(recordDoc.sourceTxId), idToken).catch(() => null) : Promise.resolve(null),
        getDoc("users", uid, idToken).catch(() => null),
        getDoc("contribution_members", uid, idToken).catch(() => null)
      ]);

      const updatedRecord: ContributionRecord = {
        ...(recordDoc as unknown as ContributionRecord),
        refundedAmount: newRefundedTotal,
        netVerifiedAmount: newNet,
        bronzeSupportAmount: remainingBronze,
        status: isFullRefund ? "refunded" : "partially_refunded",
        refundReason: reason,
        updatedAt: nowIso
      };

      const ledgerType: BronzeLedgerEntryType = isFullRefund ? "full_refund" : "partial_refund";
      const balanceBefore = reserve.availableBalance;
      const nextReserve: BronzeSupportReserveSummary = {
        ...reserve,
        totalRefundsReversed: roundMoney(reserve.totalRefundsReversed + bronzeReversal),
        availableBalance: 0,
        updatedAt: nowIso,
        updatedBy: adminEmail
      };
      nextReserve.availableBalance = computeReserveBalance(nextReserve);

      const writes: any[] = [makeUpdateWrite("contribution_records", recordId, updatedRecord)];

      if (bronzeReversal > 0) {
        const ledgerId = `bsl_ref_${recordId}_${Date.now()}`;
        writes.push(
          makeUpdateWrite("bronze_support_reserve", "main", nextReserve),
          makeUpdateWrite(
            "bronze_support_ledger",
            ledgerId,
            {
              entryId: ledgerId,
              type: ledgerType,
              amount: bronzeReversal,
              signedDelta: -bronzeReversal,
              balanceBefore,
              balanceAfter: nextReserve.availableBalance,
              referenceId: recordId,
              sourceTxId: recordDoc.sourceTxId || recordId,
              reason: `${isFullRefund ? "Full" : "Partial"} subscription refund: ${reason}`,
              actorUid: tokenUser.localId,
              actorEmail: adminEmail,
              timestamp: nowIso
            } satisfies BronzeSupportLedgerEntry,
            { exists: false }
          )
        );
      }

      if (txDoc) {
        writes.push(
          makeUpdateWrite("transactions", txDoc.id, {
            ...txDoc,
            status: isFullRefund ? "refunded" : "partially_refunded",
            refundedAmount: newRefundedTotal,
            refundReason: reason,
            refundedAt: nowIso,
            refundedBy: adminEmail,
            updatedAt: nowIso
          })
        );
      }

      if (userDoc) {
        const nextUserUpdates: any = { ...userDoc, updatedAt: nowIso };
        if (creditWalletBalance) {
          nextUserUpdates.totalDeposit = roundMoney((Number(userDoc.totalDeposit) || 0) + refundAmount);
        }
        if (isFullRefund && String(userDoc.subscriptionTier || "").toLowerCase() === String(recordDoc.plan || "").toLowerCase()) {
          nextUserUpdates.subscriptionTier = "bronze";
          nextUserUpdates.borrowingLimit = 500;
        }
        writes.push(makeUpdateWrite("users", uid, nextUserUpdates));
      }

      // Recompute member contribution totals cleanly so period totals & achievements adjust accurately
      const baseMember = await ensureContributionMember(uid, idToken, memberDoc);
      const allRecordsForMember = await runStructuredQuery("contribution_records", idToken, [
        { field: "userId", op: "EQUAL", value: uid }
      ]);
      const patchedRecords = allRecordsForMember.map((r) => (r.id === recordId ? updatedRecord : r));
      const nowPeriod = getPeriodKeys(now);
      const thirtyDaysAgoMs = Date.now() - 30 * 24 * 60 * 60 * 1000;
      let life = 0;
      let mon = 0;
      let yr = 0;
      let brTot = 0;
      let growth = 0;
      let cnt = 0;
      const mSet = new Set<string>();
      let firstMonth = nowPeriod.monthKey;

      for (const r of patchedRecords) {
        const netVal = Math.max(0, roundMoney(Number(r.netVerifiedAmount) || 0));
        if (r.status === "refunded" || r.status === "reversed" || netVal <= 0) continue;
        cnt += 1;
        life = roundMoney(life + netVal);
        brTot = roundMoney(brTot + Math.max(0, roundMoney(Number(r.bronzeSupportAmount) || 0)));
        const mk = String(r.monthKey || getPeriodKeys(r.verifiedAt).monthKey);
        const yk = String(r.yearKey || getPeriodKeys(r.verifiedAt).yearKey);
        mSet.add(mk);
        if (mk < firstMonth) firstMonth = mk;
        if (yk === nowPeriod.yearKey) yr = roundMoney(yr + netVal);
        if (mk === nowPeriod.monthKey) mon = roundMoney(mon + netVal);
        const vt = new Date(r.verifiedAt || "").getTime();
        if (!isNaN(vt) && vt >= thirtyDaysAgoMs) growth = roundMoney(growth + netVal);
      }

      const nextMember: ContributionMemberPrivate = {
        ...baseMember,
        lifetimeVerifiedAmount: life,
        monthlyVerifiedAmount: mon,
        yearlyVerifiedAmount: yr,
        bronzeSupportAllocatedTotal: brTot,
        recentGrowthAmount: growth,
        verifiedTxCount: cnt,
        consecutiveMonths: mSet.size,
        currentMonthKey: nowPeriod.monthKey,
        currentYearKey: nowPeriod.yearKey,
        activeSinceMonth: cnt > 0 ? firstMonth : nowPeriod.monthKey,
        unlockedAchievements: evaluateAchievements(
          { verifiedTxCount: cnt, consecutiveMonths: mSet.size, lifetimeVerifiedAmount: life },
          policy
        ),
        updatedAt: nowIso
      };

      writes.push(makeUpdateWrite("contribution_members", uid, nextMember));
      if (nextMember.optedOut || nextMember.lifetimeVerifiedAmount <= 0) {
        writes.push(makeDeleteWrite("contribution_public_leaderboard", nextMember.publicAliasDocId));
      } else {
        writes.push(
          makeUpdateWrite(
            "contribution_public_leaderboard",
            nextMember.publicAliasDocId,
            toPublicLeaderboardDoc(nextMember)
          )
        );
      }

      writes.push(
        makeUpdateWrite("audit_logs", `aud_refund_${recordId}_${Date.now()}`, {
          timestamp: now,
          actorEmail: adminEmail,
          actorName: "Administrator",
          action: isFullRefund ? "SUBSCRIPTION_FULL_REFUND" : "SUBSCRIPTION_PARTIAL_REFUND",
          details: `Refunded ৳${refundAmount} on record ${recordId}. Bronze Reserve reversed: ৳${bronzeReversal}. Reason: ${reason}`,
          severity: "warning"
        })
      );

      await commitWrites(writes, idToken);

      res.json({
        success: true,
        record: updatedRecord,
        bronzeReversal,
        availableReserveBalance: nextReserve.availableBalance
      });
    })
  );

  // Admin Bronze Support Expenditure / Grant
  app.post(
    "/api/admin/contributions/bronze-reserve/expenditure",
    safeAsync(async (req, res) => {
      const caller = await assertAdminCaller(req, res);
      if (!caller) return;
      const { idToken, tokenUser } = caller;

      const amount = roundMoney(Number(req.body?.amount) || 0);
      const category = String(req.body?.category || "membership_subsidy");
      const description = String(req.body?.description || "").trim();
      const beneficiaryUid = req.body?.beneficiaryUid ? String(req.body.beneficiaryUid).trim() : undefined;

      const validCats = ["membership_subsidy", "emergency_waiver", "fee_relief", "onboarding_support"];
      if (!validCats.includes(category) || amount <= 0 || description.length < 4) {
        return res.status(400).json({
          success: false,
          error: "Valid category, positive amount, and expenditure description are required."
        });
      }

      const reserve = await getReserveSummary(idToken);
      if (amount > reserve.availableBalance) {
        return res.status(409).json({
          success: false,
          error: `Requested expenditure (৳${amount}) exceeds Bronze Support Reserve available balance (৳${reserve.availableBalance}).`
        });
      }

      let beneficiaryAlias = "General Bronze Pool";
      if (beneficiaryUid) {
        const bMember = await getDoc("contribution_members", beneficiaryUid, idToken).catch(() => null);
        beneficiaryAlias = bMember?.publicAlias || deriveAnonymousIdentity(beneficiaryUid).publicAlias;
      }

      const now = new Date();
      const nowIso = now.toISOString();
      const adminEmail = tokenUser.email || "admin@tut.org";
      const grantId = `bsg_${Date.now()}_${crypto.randomBytes(3).toString("hex")}`;
      const ledgerEntryId = `bsl_exp_${grantId}`;

      const balanceBefore = reserve.availableBalance;
      const nextReserve: BronzeSupportReserveSummary = {
        ...reserve,
        totalExpenditures: roundMoney(reserve.totalExpenditures + amount),
        availableBalance: 0,
        updatedAt: nowIso,
        updatedBy: adminEmail
      };
      nextReserve.availableBalance = computeReserveBalance(nextReserve);

      const grant: BronzeSupportGrant = {
        grantId,
        ...(beneficiaryUid ? { beneficiaryUid } : {}),
        beneficiaryAlias,
        category: category as BronzeSupportGrant["category"],
        amount,
        description,
        approvedBy: adminEmail,
        ledgerEntryId,
        createdAt: nowIso
      };

      const ledgerEntry: BronzeSupportLedgerEntry = {
        entryId: ledgerEntryId,
        type: "expenditure",
        amount,
        signedDelta: -amount,
        balanceBefore,
        balanceAfter: nextReserve.availableBalance,
        referenceId: grantId,
        reason: `[${category}] ${description}`,
        actorUid: tokenUser.localId,
        actorEmail: adminEmail,
        timestamp: nowIso
      };

      await commitWrites(
        [
          makeUpdateWrite("bronze_support_reserve", "main", nextReserve),
          makeUpdateWrite("bronze_support_grants", grantId, grant, { exists: false }),
          makeUpdateWrite("bronze_support_ledger", ledgerEntryId, ledgerEntry, { exists: false }),
          makeUpdateWrite("audit_logs", `aud_exp_${grantId}`, {
            timestamp: now,
            actorEmail: adminEmail,
            actorName: "Administrator",
            action: "BRONZE_SUPPORT_EXPENDITURE",
            details: `Disbursed ৳${amount} (${category}) from Bronze Support Reserve. Remaining balance: ৳${nextReserve.availableBalance}. Reason: ${description}`,
            severity: "info"
          })
        ],
        idToken
      );

      res.json({ success: true, grant, reserve: nextReserve });
    })
  );

  // Admin Reserve Adjustment (Opening Balance / Manual Adjustment with mandatory reason)
  app.post(
    "/api/admin/contributions/bronze-reserve/adjust",
    safeAsync(async (req, res) => {
      const caller = await assertAdminCaller(req, res);
      if (!caller) return;
      const { idToken, tokenUser } = caller;

      const mode = String(req.body?.mode || "credit"); // credit | debit | set_opening
      const amount = roundMoney(Number(req.body?.amount) || 0);
      const reason = String(req.body?.reason || "").trim();

      if (amount <= 0 || reason.length < 5) {
        return res.status(400).json({
          success: false,
          error: "Positive amount and an audit reason (min 5 chars) are required."
        });
      }

      const reserve = await getReserveSummary(idToken);
      const now = new Date();
      const nowIso = now.toISOString();
      const adminEmail = tokenUser.email || "admin@tut.org";

      const balanceBefore = reserve.availableBalance;
      const nextReserve: BronzeSupportReserveSummary = {
        ...reserve,
        updatedAt: nowIso,
        updatedBy: adminEmail
      };

      let signedDelta = amount;
      if (mode === "set_opening") {
        const diff = roundMoney(amount - reserve.openingBalance);
        nextReserve.openingBalance = amount;
        signedDelta = diff;
      } else if (mode === "debit") {
        if (amount > reserve.availableBalance) {
          return res.status(409).json({
            success: false,
            error: `Cannot debit ৳${amount}: available Bronze Support Reserve is only ৳${reserve.availableBalance}.`
          });
        }
        nextReserve.totalAdjustments = roundMoney(reserve.totalAdjustments - amount);
        signedDelta = -amount;
      } else {
        nextReserve.totalAdjustments = roundMoney(reserve.totalAdjustments + amount);
        signedDelta = amount;
      }

      nextReserve.availableBalance = computeReserveBalance(nextReserve);
      if (nextReserve.availableBalance < 0) {
        return res.status(409).json({ success: false, error: "Resulting reserve balance cannot be negative." });
      }

      const entryId = `bsl_adj_${Date.now()}_${crypto.randomBytes(2).toString("hex")}`;
      await commitWrites(
        [
          makeUpdateWrite("bronze_support_reserve", "main", nextReserve),
          makeUpdateWrite(
            "bronze_support_ledger",
            entryId,
            {
              entryId,
              type: "adjustment",
              amount,
              signedDelta,
              balanceBefore,
              balanceAfter: nextReserve.availableBalance,
              referenceId: entryId,
              reason: `[${mode.toUpperCase()}] ${reason}`,
              actorUid: tokenUser.localId,
              actorEmail: adminEmail,
              timestamp: nowIso
            } satisfies BronzeSupportLedgerEntry,
            { exists: false }
          ),
          makeUpdateWrite("audit_logs", `aud_${entryId}`, {
            timestamp: now,
            actorEmail: adminEmail,
            actorName: "Administrator",
            action: "BRONZE_RESERVE_ADJUSTMENT",
            details: `Adjusted Bronze Support Reserve (${mode}) by ${signedDelta >= 0 ? "+" : ""}৳${signedDelta}. New balance: ৳${nextReserve.availableBalance}. Reason: ${reason}`,
            severity: "warning"
          })
        ],
        idToken
      );

      res.json({ success: true, reserve: nextReserve });
    })
  );

  // Admin Policy & Achievement Configuration
  app.post(
    "/api/admin/contributions/policy",
    safeAsync(async (req, res) => {
      const caller = await assertAdminCaller(req, res);
      if (!caller) return;
      const { idToken, tokenUser } = caller;

      const bronzePct = Number(req.body?.bronzeSupportAllocationPercent);
      if (!Number.isFinite(bronzePct) || bronzePct < 0 || bronzePct > 100) {
        return res.status(400).json({
          success: false,
          error: "Bronze Support allocation percentage must be between 0% and 100%."
        });
      }

      const nextPolicy = normalizeContributionPolicy({
        ...req.body,
        bronzeSupportAllocationPercent: roundMoney(bronzePct),
        lendingPoolAllocationPercent: roundMoney(100 - bronzePct),
        updatedAt: new Date().toISOString(),
        updatedBy: tokenUser.email || "admin@tut.org"
      });

      const now = new Date();
      await commitWrites(
        [
          makeUpdateWrite("contribution_settings", "policy", nextPolicy),
          makeUpdateWrite("audit_logs", `aud_policy_${Date.now()}`, {
            timestamp: now,
            actorEmail: tokenUser.email || "admin@tut.org",
            actorName: "Administrator",
            action: "CONTRIBUTION_POLICY_UPDATED",
            details: `Updated allocation split: ${nextPolicy.bronzeSupportAllocationPercent}% Bronze Support Reserve / ${nextPolicy.lendingPoolAllocationPercent}% Lending Pool. Achievement thresholds updated.`,
            severity: "info"
          })
        ],
        idToken
      );

      res.json({ success: true, policy: nextPolicy });
    })
  );

  // Admin Opt-Out & Alias Governance
  app.post(
    "/api/admin/contributions/member-visibility",
    safeAsync(async (req, res) => {
      const caller = await assertAdminCaller(req, res);
      if (!caller) return;
      const { idToken, tokenUser } = caller;

      const targetUid = String(req.body?.uid || "").trim();
      const optedOut = Boolean(req.body?.optedOut);
      if (!targetUid) {
        return res.status(400).json({ success: false, error: "Target member uid required." });
      }

      const [memberDoc, policy] = await Promise.all([
        getDoc("contribution_members", targetUid, idToken).catch(() => null),
        getPolicy(idToken)
      ]);
      const baseMember = await ensureContributionMember(targetUid, idToken, memberDoc);
      const updatedMember = await recomputeMemberTotalsFromRecords(targetUid, idToken, policy, {
        ...baseMember,
        optedOut
      });

      const writes: any[] = [
        makeUpdateWrite("contribution_members", targetUid, updatedMember),
        makeUpdateWrite("audit_logs", `aud_vis_${targetUid.slice(0, 8)}_${Date.now()}`, {
          timestamp: new Date(),
          actorEmail: tokenUser.email || "admin@tut.org",
          actorName: "Administrator",
          action: "CONTRIBUTION_VISIBILITY_UPDATED",
          details: `Admin updated leaderboard visibility for ${updatedMember.publicAlias} (optedOut=${optedOut}).`,
          severity: "info"
        })
      ];

      if (optedOut || updatedMember.lifetimeVerifiedAmount <= 0) {
        writes.push(makeDeleteWrite("contribution_public_leaderboard", updatedMember.publicAliasDocId));
      } else {
        writes.push(
          makeUpdateWrite(
            "contribution_public_leaderboard",
            updatedMember.publicAliasDocId,
            toPublicLeaderboardDoc(updatedMember)
          )
        );
      }

      await commitWrites(writes, idToken);
      res.json({ success: true, member: updatedMember });
    })
  );

  // =========================================================================
  // 3. HISTORICAL DATA BACKUP, DRY-RUN PREVIEW, MIGRATION & ROLLBACK
  // =========================================================================

  const buildMigrationClassification = async (
    idToken: string,
    reconciledCashBudget: number
  ): Promise<{
    items: MigrationRecordDetail[];
    report: ContributionMigrationReport;
    policy: ContributionPolicyConfig;
  }> => {
    const [policy, txs, subFunds, existingRecords, users] = await Promise.all([
      getPolicy(idToken),
      runStructuredQuery("transactions", idToken, [{ field: "type", op: "EQUAL", value: "subscription" }], 1000),
      listCollection("subscription_funds", idToken, 1000),
      listCollection("contribution_records", idToken, 1200),
      listCollection("users", idToken, 800)
    ]);

    const userSet = new Set(users.map((u) => u.id));
    const existingSourceIds = new Set(existingRecords.map((r) => String(r.sourceTxId || r.id)));
    const existingRefSigs = new Set(
      existingRecords.map(
        (r) => `${r.userId}|${roundMoney(Number(r.grossAmount) || 0)}|${String(r.paymentRef || "").toUpperCase()}`
      )
    );

    const seenInBatchSigs = new Set<string>();
    const items: MigrationRecordDetail[] = [];

    // Primary historical source: transactions(type === 'subscription')
    for (const tx of txs) {
      const uid = String(tx.userId || "").trim();
      const amount = roundMoney(Number(tx.amount) || 0);
      const status = String(tx.status || "").toLowerCase();
      const ref = String(tx.transactionId || tx.memoId || tx.id).trim();
      const origDate = String(tx.approvedAt || tx.decidedAt || tx.timestamp || tx.createdAt || new Date().toISOString());
      const plan = String(tx.subscriptionTier || "bronze").toLowerCase();
      const sig = `${uid}|${amount}|${ref.toUpperCase()}`;

      if (!uid || !userSet.has(uid) || !Number.isFinite(amount) || amount < 0) {
        items.push({
          sourceCollection: "transactions",
          sourceDocId: tx.id,
          userId: uid || "UNKNOWN",
          plan,
          amount,
          paymentMethod: String(tx.method || "Unknown"),
          paymentRef: ref,
          originalDate: origDate,
          originalStatus: status || "unknown",
          classification: "unresolved",
          reason: !uid || !userSet.has(uid) ? "Referenced member does not exist in users ledger." : "Invalid amount.",
          historicalCreditEligible: false,
          theoreticalBronzeAllocation: 0,
          reconciledBronzeAllocation: 0
        });
        continue;
      }

      if (existingSourceIds.has(tx.id) || existingRefSigs.has(sig) || seenInBatchSigs.has(sig)) {
        items.push({
          sourceCollection: "transactions",
          sourceDocId: tx.id,
          userId: uid,
          plan,
          amount,
          paymentMethod: String(tx.method || "Unknown"),
          paymentRef: ref,
          originalDate: origDate,
          originalStatus: status,
          classification: "duplicated",
          reason: existingSourceIds.has(tx.id) || existingRefSigs.has(sig)
            ? "Already imported into contribution_records."
            : "Duplicate reference inside legacy history.",
          historicalCreditEligible: false,
          theoreticalBronzeAllocation: 0,
          reconciledBronzeAllocation: 0
        });
        continue;
      }

      if (amount <= 0 || plan === "bronze") {
        items.push({
          sourceCollection: "transactions",
          sourceDocId: tx.id,
          userId: uid,
          plan,
          amount,
          paymentMethod: String(tx.method || "Free Tier"),
          paymentRef: ref,
          originalDate: origDate,
          originalStatus: status,
          classification: "skipped",
          reason: "Free Bronze membership (৳0) — no financial contribution or reserve cash.",
          historicalCreditEligible: false,
          theoreticalBronzeAllocation: 0,
          reconciledBronzeAllocation: 0
        });
        continue;
      }

      if (status !== "confirmed" && status !== "approved" && status !== "settled") {
        items.push({
          sourceCollection: "transactions",
          sourceDocId: tx.id,
          userId: uid,
          plan,
          amount,
          paymentMethod: String(tx.method || "Unknown"),
          paymentRef: ref,
          originalDate: origDate,
          originalStatus: status,
          classification: "skipped",
          reason: `Payment status is '${status}' — unverified/cancelled/refunded records are excluded.`,
          historicalCreditEligible: false,
          theoreticalBronzeAllocation: 0,
          reconciledBronzeAllocation: 0
        });
        continue;
      }

      seenInBatchSigs.add(sig);
      const pricing = computeCanonicalPackagePrice(plan, Number(tx.subscriptionMonths) || 1, true);
      const creditAmount = policy.lateBufferIncludedInContribution
        ? amount
        : Math.min(amount, pricing.netSubscriptionFee || amount);
      const theoreticalSplit = calculateAllocationSplit(creditAmount, policy);

      items.push({
        sourceCollection: "transactions",
        sourceDocId: tx.id,
        userId: uid,
        plan,
        amount: creditAmount,
        paymentMethod: String(tx.method || "Legacy"),
        paymentRef: ref,
        originalDate: origDate,
        originalStatus: status,
        classification: "importable",
        reason: "Verified legacy paid subscription ready for historical contribution credit.",
        historicalCreditEligible: true,
        theoreticalBronzeAllocation: theoreticalSplit.bronzeSupportAmount,
        reconciledBronzeAllocation: 0
      });
    }

    // Secondary historical source: legacy subscription_funds (deduplicated against transactions!)
    for (const sf of subFunds) {
      const uid = String(sf.userId || "").trim();
      const amount = roundMoney(Number(sf.amount) || 0);
      const status = String(sf.status || "").toLowerCase();
      const ref = String(sf.transactionId || sf.memoId || sf.id).trim();
      const origDate = String(sf.createdAt || sf.timestamp || new Date().toISOString());
      const plan = String(sf.tier || "bronze").toLowerCase();
      const sig = `${uid}|${amount}|${ref.toUpperCase()}`;

      if (existingRefSigs.has(sig) || seenInBatchSigs.has(sig) || existingSourceIds.has(`sf_${sf.id}`)) {
        items.push({
          sourceCollection: "subscription_funds",
          sourceDocId: sf.id,
          userId: uid || "UNKNOWN",
          plan,
          amount,
          paymentMethod: String(sf.paymentMethod || "Unknown"),
          paymentRef: ref,
          originalDate: origDate,
          originalStatus: status,
          classification: "duplicated",
          reason: "Matches transaction already queued or imported from transactions collection.",
          historicalCreditEligible: false,
          theoreticalBronzeAllocation: 0,
          reconciledBronzeAllocation: 0
        });
        continue;
      }

      if (!uid || !userSet.has(uid) || amount <= 0 || status !== "confirmed") {
        items.push({
          sourceCollection: "subscription_funds",
          sourceDocId: sf.id,
          userId: uid || "UNKNOWN",
          plan,
          amount,
          paymentMethod: String(sf.paymentMethod || "Unknown"),
          paymentRef: ref,
          originalDate: origDate,
          originalStatus: status || "unverified",
          classification: amount <= 0 ? "skipped" : "unresolved",
          reason:
            amount <= 0
              ? "Zero-value entry skipped."
              : !uid || !userSet.has(uid)
              ? "Missing member reference."
              : "Legacy subscription_funds entry lacks confirmed ledger status; manual reconciliation required.",
          historicalCreditEligible: false,
          theoreticalBronzeAllocation: 0,
          reconciledBronzeAllocation: 0
        });
        continue;
      }

      // If confirmed & missing from transactions ledger, treat as unresolved unless backed by confirmed payment proof (memoId & transactionId present)
      if (!sf.transactionId && !sf.memoId) {
        items.push({
          sourceCollection: "subscription_funds",
          sourceDocId: sf.id,
          userId: uid,
          plan,
          amount,
          paymentMethod: String(sf.paymentMethod || "Unknown"),
          paymentRef: ref,
          originalDate: origDate,
          originalStatus: status,
          classification: "unresolved",
          reason: "Missing payment transaction reference/memoId for independent reconciliation.",
          historicalCreditEligible: false,
          theoreticalBronzeAllocation: 0,
          reconciledBronzeAllocation: 0
        });
        continue;
      }

      seenInBatchSigs.add(sig);
      const creditAmount = policy.lateBufferIncludedInContribution
        ? amount
        : Math.max(0, roundMoney(amount - (Number(sf.lateBuffer) || 0)));
      const theoreticalSplit = calculateAllocationSplit(creditAmount, policy);

      items.push({
        sourceCollection: "subscription_funds",
        sourceDocId: sf.id,
        userId: uid,
        plan,
        amount: creditAmount,
        paymentMethod: String(sf.paymentMethod || "Legacy"),
        paymentRef: ref,
        originalDate: origDate,
        originalStatus: status,
        classification: "importable",
        reason: "Verified legacy subscription_funds record with valid reference.",
        historicalCreditEligible: true,
        theoreticalBronzeAllocation: theoreticalSplit.bronzeSupportAmount,
        reconciledBronzeAllocation: 0
      });
    }

    // Allocate ONLY up to admin-verified available reconciled historical reserve budget!
    // Never create reserve money merely because a historical record exists.
    let remainingBudget = Math.max(0, roundMoney(reconciledCashBudget));
    let historicalCreditTotal = 0;
    let theoreticalReserveTotal = 0;
    let reconciledReserveTotal = 0;

    for (const item of items) {
      if (item.classification === "importable") {
        historicalCreditTotal = roundMoney(historicalCreditTotal + item.amount);
        theoreticalReserveTotal = roundMoney(theoreticalReserveTotal + item.theoreticalBronzeAllocation);
        if (remainingBudget > 0 && item.theoreticalBronzeAllocation > 0) {
          const alloc = Math.min(remainingBudget, item.theoreticalBronzeAllocation);
          item.reconciledBronzeAllocation = roundMoney(alloc);
          remainingBudget = roundMoney(remainingBudget - alloc);
          reconciledReserveTotal = roundMoney(reconciledReserveTotal + item.reconciledBronzeAllocation);
        }
      }
    }

    const report: ContributionMigrationReport = {
      runId: `mig_preview_${Date.now()}`,
      status: "preview",
      importedCount: items.filter((i) => i.classification === "importable").length,
      skippedCount: items.filter((i) => i.classification === "skipped").length,
      duplicatedCount: items.filter((i) => i.classification === "duplicated").length,
      unresolvedCount: items.filter((i) => i.classification === "unresolved").length,
      historicalCreditTotal,
      theoreticalReserveTotal,
      reconciledReserveTotal,
      executedBy: "preview",
      executedAt: new Date().toISOString(),
      items
    };

    return { items, report, policy };
  };

  app.post(
    "/api/admin/contributions/migration/backup",
    safeAsync(async (req, res) => {
      const caller = await assertAdminCaller(req, res);
      if (!caller) return;
      const { idToken, tokenUser } = caller;

      const [txs, subFunds, reserve, members] = await Promise.all([
        runStructuredQuery("transactions", idToken, [{ field: "type", op: "EQUAL", value: "subscription" }], 1000),
        listCollection("subscription_funds", idToken, 1000),
        getReserveSummary(idToken),
        listCollection("contribution_members", idToken, 500)
      ]);

      const backupId = `bkp_${Date.now()}`;
      const snapshot = {
        backupId,
        createdAt: new Date().toISOString(),
        createdBy: tokenUser.email || "admin@tut.org",
        counts: {
          transactions: txs.length,
          subscription_funds: subFunds.length,
          contribution_members: members.length
        },
        bronzeReserveBefore: reserve,
        subscriptionTransactionIds: txs.map((t) => t.id),
        subscriptionFundIds: subFunds.map((s) => s.id)
      };

      await commitWrites([makeUpdateWrite("contribution_backups", backupId, snapshot, { exists: false })], idToken);

      res.json({ success: true, backup: snapshot });
    })
  );

  app.post(
    "/api/admin/contributions/migration/preview",
    safeAsync(async (req, res) => {
      const caller = await assertAdminCaller(req, res);
      if (!caller) return;
      const budget = Number(req.body?.reconciledReserveBudget) || 0;
      const { report } = await buildMigrationClassification(caller.idToken, budget);
      report.executedBy = caller.tokenUser.email || "admin@tut.org";
      res.json({ success: true, report });
    })
  );

  app.post(
    "/api/admin/contributions/migration/execute",
    safeAsync(async (req, res) => {
      const caller = await assertAdminCaller(req, res);
      if (!caller) return;
      const { idToken, tokenUser } = caller;
      const adminEmail = tokenUser.email || "admin@tut.org";
      const budget = Math.max(0, roundMoney(Number(req.body?.reconciledReserveBudget) || 0));

      // Verify reconciled budget against existing system reserve funds if > 0
      if (budget > 0) {
        const fundsDoc = await getDoc("system_controls", "funds", idToken).catch(() => null);
        const personalFund = Number(fundsDoc?.personalFund) || 0;
        if (personalFund > 0 && budget > personalFund) {
          return res.status(409).json({
            success: false,
            error: `Reconciled reserve allocation (৳${budget.toLocaleString()}) cannot exceed available Authority reserve fund (৳${personalFund.toLocaleString()}).`
          });
        }
      }

      // 1. Always capture pre-migration backup snapshot first!
      const [existingTxs, existingSubFunds, reserve, existingMembers, existingRecords] = await Promise.all([
        runStructuredQuery("transactions", idToken, [{ field: "type", op: "EQUAL", value: "subscription" }], 1000),
        listCollection("subscription_funds", idToken, 1000),
        getReserveSummary(idToken),
        listCollection("contribution_members", idToken, 500),
        listCollection("contribution_records", idToken, 1200)
      ]);

      const { items, report, policy } = await buildMigrationClassification(idToken, budget);
      const importable = items.filter((i) => i.classification === "importable");

      const runId = `mig_${Date.now()}_${crypto.randomBytes(2).toString("hex")}`;
      const backupId = `bkp_${runId}`;
      const nowIso = new Date().toISOString();

      const writes: any[] = [
        makeUpdateWrite(
          "contribution_backups",
          backupId,
          {
            backupId,
            runId,
            createdAt: nowIso,
            createdBy: adminEmail,
            bronzeReserveBefore: reserve,
            legacyTxCount: existingTxs.length,
            legacySubFundsCount: existingSubFunds.length
          },
          { exists: false }
        )
      ];

      // Group newly imported records alongside existing records per member so we write each member doc ONCE
      const memberDocMap = new Map<string, Record<string, any> & { id: string }>(
        existingMembers.map((m) => [m.id, m])
      );
      const recordsByUid = new Map<string, ContributionRecord[]>();
      for (const r of existingRecords) {
        const uid = String(r.userId);
        if (!recordsByUid.has(uid)) recordsByUid.set(uid, []);
        recordsByUid.get(uid)!.push(r as unknown as ContributionRecord);
      }

      const affectedUids = new Set<string>();
      for (const item of importable) {
        affectedUids.add(item.userId);
        const recId =
          item.sourceCollection === "transactions"
            ? item.sourceDocId
            : `sf_${item.sourceDocId}`;
        const pKeys = getPeriodKeys(item.originalDate);
        const existingMem = memberDocMap.get(item.userId);
        const memberAlias = existingMem?.publicAlias || deriveAnonymousIdentity(item.userId).publicAlias;

        const record: ContributionRecord = {
          recordId: recId,
          idempotencyKey: recId,
          sourceTxId: item.sourceCollection === "transactions" ? item.sourceDocId : `sf_${item.sourceDocId}`,
          userId: item.userId,
          publicAlias: memberAlias,
          plan: item.plan,
          durationMonths: 1,
          grossAmount: item.amount,
          refundedAmount: 0,
          netVerifiedAmount: item.amount,
          allocationPercent:
            item.reconciledBronzeAllocation > 0
              ? roundMoney((item.reconciledBronzeAllocation / item.amount) * 100)
              : 0,
          bronzeSupportAmount: item.reconciledBronzeAllocation,
          lendingReserveAmount: roundMoney(item.amount - item.reconciledBronzeAllocation),
          paymentMethod: item.paymentMethod,
          paymentRef: item.paymentRef,
          status: "verified",
          isHistorical: true,
          reconciledForReserve: item.reconciledBronzeAllocation > 0,
          migrationRunId: runId,
          verifiedAt: new Date(item.originalDate).toISOString() || nowIso,
          monthKey: pKeys.monthKey,
          yearKey: pKeys.yearKey,
          updatedAt: nowIso
        };

        writes.push(makeUpdateWrite("contribution_records", recId, record, { exists: false }));
        if (!recordsByUid.has(item.userId)) recordsByUid.set(item.userId, []);
        recordsByUid.get(item.userId)!.push(record);
      }

      // Compute updated member totals once per member
      const nowPeriod = getPeriodKeys(nowIso);
      const thirtyDaysAgoMs = Date.now() - 30 * 24 * 60 * 60 * 1000;
      for (const uid of affectedUids) {
        const base = await ensureContributionMember(uid, idToken, memberDocMap.get(uid) || null);
        const recs = recordsByUid.get(uid) || [];
        let life = 0;
        let mon = 0;
        let yr = 0;
        let brTot = 0;
        let growth = 0;
        let cnt = 0;
        const mSet = new Set<string>();
        let earliest = nowPeriod.monthKey;

        for (const r of recs) {
          const net = Math.max(0, roundMoney(Number(r.netVerifiedAmount) || 0));
          if (r.status === "refunded" || r.status === "reversed" || net <= 0) continue;
          cnt += 1;
          life = roundMoney(life + net);
          brTot = roundMoney(brTot + Math.max(0, roundMoney(Number(r.bronzeSupportAmount) || 0)));
          const mk = String(r.monthKey || getPeriodKeys(r.verifiedAt).monthKey);
          const yk = String(r.yearKey || getPeriodKeys(r.verifiedAt).yearKey);
          mSet.add(mk);
          if (mk < earliest) earliest = mk;
          if (yk === nowPeriod.yearKey) yr = roundMoney(yr + net);
          if (mk === nowPeriod.monthKey) mon = roundMoney(mon + net);
          const vt = new Date(r.verifiedAt || "").getTime();
          if (!isNaN(vt) && vt >= thirtyDaysAgoMs) growth = roundMoney(growth + net);
        }

        const updatedMember: ContributionMemberPrivate = {
          ...base,
          lifetimeVerifiedAmount: life,
          monthlyVerifiedAmount: mon,
          yearlyVerifiedAmount: yr,
          bronzeSupportAllocatedTotal: brTot,
          recentGrowthAmount: growth,
          verifiedTxCount: cnt,
          consecutiveMonths: mSet.size,
          currentMonthKey: nowPeriod.monthKey,
          currentYearKey: nowPeriod.yearKey,
          activeSinceMonth: cnt > 0 ? earliest : nowPeriod.monthKey,
          unlockedAchievements: evaluateAchievements(
            { verifiedTxCount: cnt, consecutiveMonths: mSet.size, lifetimeVerifiedAmount: life },
            policy
          ),
          updatedAt: nowIso
        };

        writes.push(makeUpdateWrite("contribution_members", uid, updatedMember));
        if (!updatedMember.optedOut && updatedMember.lifetimeVerifiedAmount > 0) {
          writes.push(
            makeUpdateWrite(
              "contribution_public_leaderboard",
              updatedMember.publicAliasDocId,
              toPublicLeaderboardDoc(updatedMember)
            )
          );
        }
      }

      // Allocate reconciled historical funds ONLY if > 0
      if (report.reconciledReserveTotal > 0) {
        const balanceBefore = reserve.availableBalance;
        const nextReserve: BronzeSupportReserveSummary = {
          ...reserve,
          historicalAllocations: roundMoney(reserve.historicalAllocations + report.reconciledReserveTotal),
          availableBalance: 0,
          updatedAt: nowIso,
          updatedBy: adminEmail
        };
        nextReserve.availableBalance = computeReserveBalance(nextReserve);
        const ledgerId = `bsl_hist_${runId}`;
        writes.push(
          makeUpdateWrite("bronze_support_reserve", "main", nextReserve),
          makeUpdateWrite(
            "bronze_support_ledger",
            ledgerId,
            {
              entryId: ledgerId,
              type: "historical_allocation",
              amount: report.reconciledReserveTotal,
              signedDelta: report.reconciledReserveTotal,
              balanceBefore,
              balanceAfter: nextReserve.availableBalance,
              referenceId: runId,
              reason: `Reconciled historical allocation across ${importable.length} verified records`,
              actorUid: tokenUser.localId,
              actorEmail: adminEmail,
              migrationRunId: runId,
              timestamp: nowIso
            } satisfies BronzeSupportLedgerEntry,
            { exists: false }
          )
        );
      }

      const finalReport: ContributionMigrationReport = {
        ...report,
        runId,
        status: "completed",
        backupId,
        executedBy: adminEmail,
        executedAt: nowIso,
        items: items.slice(0, 150) // store bounded summary inside report doc
      };

      writes.push(makeUpdateWrite("contribution_migrations", runId, finalReport, { exists: false }));
      writes.push(
        makeUpdateWrite("audit_logs", `aud_mig_${runId}`, {
          timestamp: new Date(),
          actorEmail: adminEmail,
          actorName: "Administrator",
          action: "HISTORICAL_CONTRIBUTION_MIGRATION",
          details: `Migration ${runId}: imported=${finalReport.importedCount}, skipped=${finalReport.skippedCount}, duplicated=${finalReport.duplicatedCount}, unresolved=${finalReport.unresolvedCount}. Historical credit=৳${finalReport.historicalCreditTotal}, Reconciled Reserve=৳${finalReport.reconciledReserveTotal}.`,
          severity: "info"
        })
      );

      await commitWrites(writes, idToken);

      res.json({ success: true, report: finalReport });
    })
  );

  app.post(
    "/api/admin/contributions/migration/rollback",
    safeAsync(async (req, res) => {
      const caller = await assertAdminCaller(req, res);
      if (!caller) return;
      const { idToken, tokenUser } = caller;
      const runId = String(req.body?.runId || "").trim();
      if (!runId) {
        return res.status(400).json({ success: false, error: "runId is required." });
      }

      const [migDoc, policy, reserve] = await Promise.all([
        getDoc("contribution_migrations", runId, idToken),
        getPolicy(idToken),
        getReserveSummary(idToken)
      ]);
      if (!migDoc) {
        return res.status(404).json({ success: false, error: "Migration run not found." });
      }
      if (migDoc.status === "rolled_back") {
        return res.status(409).json({ success: false, error: "Migration has already been rolled back." });
      }

      const migRecords = await runStructuredQuery("contribution_records", idToken, [
        { field: "migrationRunId", op: "EQUAL", value: runId }
      ]);

      const reconciledReserveToReverse = roundMoney(Number(migDoc.reconciledReserveTotal) || 0);
      if (reconciledReserveToReverse > reserve.availableBalance) {
        return res.status(409).json({
          success: false,
          error: `Cannot rollback ৳${reconciledReserveToReverse}: current available Bronze Support Reserve is only ৳${reserve.availableBalance}.`
        });
      }

      const nowIso = new Date().toISOString();
      const adminEmail = tokenUser.email || "admin@tut.org";
      const writes: any[] = [];
      const affectedUids = new Set<string>();
      const deletedRecordIds = new Set<string>();

      for (const r of migRecords) {
        affectedUids.add(String(r.userId));
        deletedRecordIds.add(r.id);
        writes.push(makeDeleteWrite("contribution_records", r.id));
      }

      if (reconciledReserveToReverse > 0) {
        const balanceBefore = reserve.availableBalance;
        const nextReserve: BronzeSupportReserveSummary = {
          ...reserve,
          historicalAllocations: Math.max(0, roundMoney(reserve.historicalAllocations - reconciledReserveToReverse)),
          availableBalance: 0,
          updatedAt: nowIso,
          updatedBy: adminEmail
        };
        nextReserve.availableBalance = computeReserveBalance(nextReserve);
        const ledgerId = `bsl_rb_${runId}`;
        writes.push(
          makeUpdateWrite("bronze_support_reserve", "main", nextReserve),
          makeUpdateWrite(
            "bronze_support_ledger",
            ledgerId,
            {
              entryId: ledgerId,
              type: "adjustment",
              amount: reconciledReserveToReverse,
              signedDelta: -reconciledReserveToReverse,
              balanceBefore,
              balanceAfter: nextReserve.availableBalance,
              referenceId: runId,
              reason: `Rollback of migration run ${runId}`,
              actorUid: tokenUser.localId,
              actorEmail: adminEmail,
              timestamp: nowIso
            } satisfies BronzeSupportLedgerEntry,
            { exists: false }
          )
        );
      }

      // Recompute member totals excluding the deleted migration records
      for (const uid of affectedUids) {
        const base = await ensureContributionMember(uid, idToken);
        const allRecs = await runStructuredQuery("contribution_records", idToken, [
          { field: "userId", op: "EQUAL", value: uid }
        ]);
        const remaining = allRecs.filter((r) => !deletedRecordIds.has(r.id));
        const nowPeriod = getPeriodKeys(nowIso);
        const thirtyDaysAgoMs = Date.now() - 30 * 24 * 60 * 60 * 1000;
        let life = 0;
        let mon = 0;
        let yr = 0;
        let brTot = 0;
        let growth = 0;
        let cnt = 0;
        const mSet = new Set<string>();
        let earliest = nowPeriod.monthKey;

        for (const r of remaining) {
          const net = Math.max(0, roundMoney(Number(r.netVerifiedAmount) || 0));
          if (r.status === "refunded" || r.status === "reversed" || net <= 0) continue;
          cnt += 1;
          life = roundMoney(life + net);
          brTot = roundMoney(brTot + Math.max(0, roundMoney(Number(r.bronzeSupportAmount) || 0)));
          const mk = String(r.monthKey || getPeriodKeys(r.verifiedAt).monthKey);
          const yk = String(r.yearKey || getPeriodKeys(r.verifiedAt).yearKey);
          mSet.add(mk);
          if (mk < earliest) earliest = mk;
          if (yk === nowPeriod.yearKey) yr = roundMoney(yr + net);
          if (mk === nowPeriod.monthKey) mon = roundMoney(mon + net);
          const vt = new Date(r.verifiedAt || "").getTime();
          if (!isNaN(vt) && vt >= thirtyDaysAgoMs) growth = roundMoney(growth + net);
        }

        const nextMember: ContributionMemberPrivate = {
          ...base,
          lifetimeVerifiedAmount: life,
          monthlyVerifiedAmount: mon,
          yearlyVerifiedAmount: yr,
          bronzeSupportAllocatedTotal: brTot,
          recentGrowthAmount: growth,
          verifiedTxCount: cnt,
          consecutiveMonths: mSet.size,
          currentMonthKey: nowPeriod.monthKey,
          currentYearKey: nowPeriod.yearKey,
          activeSinceMonth: cnt > 0 ? earliest : nowPeriod.monthKey,
          unlockedAchievements: evaluateAchievements(
            { verifiedTxCount: cnt, consecutiveMonths: mSet.size, lifetimeVerifiedAmount: life },
            policy
          ),
          updatedAt: nowIso
        };

        writes.push(makeUpdateWrite("contribution_members", uid, nextMember));
        if (nextMember.optedOut || nextMember.lifetimeVerifiedAmount <= 0) {
          writes.push(makeDeleteWrite("contribution_public_leaderboard", nextMember.publicAliasDocId));
        } else {
          writes.push(
            makeUpdateWrite(
              "contribution_public_leaderboard",
              nextMember.publicAliasDocId,
              toPublicLeaderboardDoc(nextMember)
            )
          );
        }
      }

      writes.push(
        makeUpdateWrite("contribution_migrations", runId, {
          ...migDoc,
          status: "rolled_back",
          rolledBackBy: adminEmail,
          rolledBackAt: nowIso
        })
      );
      writes.push(
        makeUpdateWrite("audit_logs", `aud_rb_${runId}`, {
          timestamp: new Date(),
          actorEmail: adminEmail,
          actorName: "Administrator",
          action: "HISTORICAL_MIGRATION_ROLLED_BACK",
          details: `Rolled back migration ${runId}: removed ${migRecords.length} imported contribution records.`,
          severity: "warning"
        })
      );

      await commitWrites(writes, idToken);

      res.json({ success: true, runId, removedRecords: migRecords.length });
    })
  );
}
