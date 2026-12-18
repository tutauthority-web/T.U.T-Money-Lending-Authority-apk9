import type express from "express";
import crypto from "crypto";
import { calculateMemberLoanAllocations } from "../src/utils/loanAllocationEngine";
import { EMERGENCY_MAX_WRONG_ATTEMPTS, EMERGENCY_OTP_TTL_MS } from "../src/utils/savingsEngine";

export interface SavingsRoutesDeps {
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

function roundMoney(v: number): number {
  return Math.round((Number(v) || 0) * 100) / 100;
}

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

function sanitizeDocForWrite(docObj: Record<string, any>, extra: Record<string, any>): Record<string, any> {
  const { id: _ignored, ...rest } = docObj;
  const merged = { ...rest, ...extra };
  // Preserve `id` if collection schema expects it inside the document
  if (docObj.id && merged.id === undefined) {
    merged.id = docObj.id;
  }
  return merged;
}

export function mountSavingsRoutes(deps: SavingsRoutesDeps): void {
  const { app, safeAsync, verifyFirebaseIdToken, firebaseConfig, signingSecret } = deps;

  const projectId = firebaseConfig.projectId || "";
  const databaseId = firebaseConfig.firestoreDatabaseId || "(default)";
  const docsBasePath = `projects/${projectId}/databases/${databaseId}/documents`;
  const apiBaseUrl = `https://firestore.googleapis.com/v1/${docsBasePath}`;

  const persistentSeed =
    process.env.TUT_GATEWAY_SIGNING_SECRET?.trim() ||
    process.env.WEB_PUSH_VAPID_PRIVATE_KEY?.trim() ||
    signingSecret ||
    "tut-amanah-savings-fallback-key";
  const aesKey = crypto.createHash("sha256").update(`savings-otp:${persistentSeed}`).digest();

  const sealOtpCapsule = (payload: {
    otp: string;
    uid: string;
    requestId: string;
    planId: string;
    requestedAmount: number;
    codeExpiresAtMs: number;
  }): string => {
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv("aes-256-gcm", aesKey, iv);
    const ciphertext = Buffer.concat([cipher.update(JSON.stringify(payload), "utf8"), cipher.final()]);
    const tag = cipher.getAuthTag();
    return `${iv.toString("base64url")}.${tag.toString("base64url")}.${ciphertext.toString("base64url")}`;
  };

  const openOtpCapsule = (capsule: string): {
    otp: string;
    uid: string;
    requestId: string;
    planId: string;
    requestedAmount: number;
    codeExpiresAtMs: number;
  } | null => {
    try {
      const parts = String(capsule || "").split(".");
      if (parts.length !== 3) return null;
      const iv = Buffer.from(parts[0], "base64url");
      const tag = Buffer.from(parts[1], "base64url");
      const data = Buffer.from(parts[2], "base64url");
      const decipher = crypto.createDecipheriv("aes-256-gcm", aesKey, iv);
      decipher.setAuthTag(tag);
      const plain = Buffer.concat([decipher.update(data), decipher.final()]).toString("utf8");
      return JSON.parse(plain);
    } catch {
      return null;
    }
  };

  const hashOtp = (requestId: string, uid: string, otp: string) =>
    crypto.createHmac("sha256", aesKey).update(`${requestId}:${uid}:${otp}`).digest("hex");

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

  const runStructuredQuery = async (
    col: string,
    idToken: string,
    filters: Array<{ field: string; op: "EQUAL" | "IN"; value: any }>,
    limitCount = 250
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
    const resp = await fetch(`${apiBaseUrl}:commit`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${idToken}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({ writes })
    });
    if (!resp.ok) {
      const txt = await resp.text().catch(() => "");
      const err: any = new Error(`Firestore atomic commit failed (${resp.status}): ${txt.slice(0, 300)}`);
      err.statusCode = resp.status;
      throw err;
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

  const extractCallerToken = async (req: express.Request, res: express.Response) => {
    const authHeader = String(req.headers.authorization || "");
    const idToken = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
    if (!idToken) {
      res.status(401).json({ success: false, error: "Authentication token missing." });
      return null;
    }
    const tokenUser = await verifyFirebaseIdToken(idToken);
    if (!tokenUser?.localId) {
      res.status(401).json({ success: false, error: "Invalid or expired session token." });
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

  // 1. ADMIN APPROVES EMERGENCY UNLOCK -> ISSUES 6-DIGIT OTP (10 MIN EXPIRY, SINGLE USE, MAX 3 TRIES)
  app.post(
    "/api/savings/emergency-approve",
    safeAsync(async (req, res) => {
      const caller = await assertAdminCaller(req, res);
      if (!caller) return;
      const { idToken, tokenUser } = caller;

      const requestId = String(req.body?.requestId || "").trim();
      const waiveWait24h = Boolean(req.body?.waiveWait24h);
      const adminNotes = String(req.body?.adminNotes || "").trim().slice(0, 800);
      if (!requestId) {
        return res.status(400).json({ success: false, error: "requestId is required." });
      }

      const emgDoc = await getDoc("savings_emergency_requests", requestId, idToken);
      if (!emgDoc) {
        return res.status(404).json({ success: false, error: "Emergency unlock request not found." });
      }
      if (!["verification", "expired", "locked_attempts"].includes(String(emgDoc.status))) {
        return res.status(409).json({
          success: false,
          error: `Request is already in state '${emgDoc.status}'.`
        });
      }
      if (emgDoc.used) {
        return res.status(409).json({ success: false, error: "Emergency unlock code has already been redeemed." });
      }

      const otp = String(crypto.randomInt(100000, 1000000));
      const nowMs = Date.now();
      const nowIso = new Date(nowMs).toISOString();
      const codeExpiresAtMs = nowMs + EMERGENCY_OTP_TTL_MS;

      const sealedCapsule = sealOtpCapsule({
        otp,
        uid: String(emgDoc.userId),
        requestId,
        planId: String(emgDoc.planId),
        requestedAmount: Number(emgDoc.requestedAmount) || 0,
        codeExpiresAtMs
      });
      const otpHash = hashOtp(requestId, String(emgDoc.userId), otp);

      const updatedDoc = sanitizeDocForWrite(emgDoc, {
        id: requestId,
        status: "approved_code_issued",
        waiveWait24h: waiveWait24h || Boolean(emgDoc.waiveWait24h),
        codeIssuedAtIso: nowIso,
        codeExpiresAtMs,
        attemptsUsed: 0,
        maxAttempts: EMERGENCY_MAX_WRONG_ATTEMPTS,
        used: false,
        sealedCapsule,
        otpHash,
        ...(adminNotes ? { adminNotes } : {}),
        decidedBy: tokenUser.email || tokenUser.localId,
        decidedAt: nowIso,
        updatedAt: nowIso
      });

      const auditId = `aud_emg_app_${Date.now()}_${crypto.randomBytes(3).toString("hex")}`;
      await commitWrites(
        [
          makeUpdateWrite("savings_emergency_requests", requestId, updatedDoc, { exists: true }),
          makeUpdateWrite(
            "audit_logs",
            auditId,
            {
              timestamp: nowIso,
              actorEmail: tokenUser.email || tokenUser.localId,
              actorName: "Administrator",
              action: "SAVINGS_EMERGENCY_OTP_ISSUED",
              details: `Issued 10-minute emergency unlock OTP for ${emgDoc.requestNumber} (${emgDoc.planTitle}, ৳${emgDoc.requestedAmount}) for member ${emgDoc.userName}`,
              severity: "warning"
            },
            { exists: false }
          )
        ],
        idToken
      );

      return res.json({
        success: true,
        requestId,
        requestNumber: emgDoc.requestNumber,
        userId: emgDoc.userId,
        userEmail: emgDoc.userEmail || "",
        userName: emgDoc.userName,
        planId: emgDoc.planId,
        planTitle: emgDoc.planTitle,
        requestedAmount: emgDoc.requestedAmount,
        otp,
        codeExpiresAtMs
      });
    })
  );

  // 2. MEMBER REVEALS ISSUED OTP IN-APP (OWNER ONLY, WHILE VALID & UNEXPIRED)
  app.post(
    "/api/savings/emergency-reveal",
    safeAsync(async (req, res) => {
      const caller = await extractCallerToken(req, res);
      if (!caller) return;
      const { idToken, tokenUser } = caller;

      const requestId = String(req.body?.requestId || "").trim();
      if (!requestId) {
        return res.status(400).json({ success: false, error: "requestId is required." });
      }

      const emgDoc = await getDoc("savings_emergency_requests", requestId, idToken);
      if (!emgDoc) {
        return res.status(404).json({ success: false, error: "Emergency request not found." });
      }
      if (emgDoc.userId !== tokenUser.localId) {
        return res.status(403).json({ success: false, error: "Access denied." });
      }
      if (emgDoc.used || emgDoc.status !== "approved_code_issued") {
        return res.status(409).json({
          success: false,
          error: "No active unlock code is available for this request."
        });
      }

      const nowMs = Date.now();
      const codeExpiresAtMs = Number(emgDoc.codeExpiresAtMs || 0);
      if (!codeExpiresAtMs || nowMs > codeExpiresAtMs) {
        return res.status(410).json({
          success: false,
          expired: true,
          error: "Your 10-minute unlock code has expired."
        });
      }

      const capsule = openOtpCapsule(String(emgDoc.sealedCapsule || ""));
      if (!capsule || capsule.uid !== tokenUser.localId || capsule.requestId !== requestId) {
        return res.status(500).json({ success: false, error: "Could not read encrypted unlock code." });
      }

      return res.json({
        success: true,
        otp: capsule.otp,
        codeExpiresAtMs,
        attemptsUsed: Number(emgDoc.attemptsUsed || 0),
        attemptsRemaining: Math.max(0, EMERGENCY_MAX_WRONG_ATTEMPTS - Number(emgDoc.attemptsUsed || 0))
      });
    })
  );

  // 3. MEMBER VERIFIES 6-DIGIT OTP & ATOMICALLY RELEASES TO FLEXIBLE BALANCE
  app.post(
    "/api/savings/emergency-verify",
    safeAsync(async (req, res) => {
      const caller = await extractCallerToken(req, res);
      if (!caller) return;
      const { idToken, tokenUser } = caller;

      const requestId = String(req.body?.requestId || "").trim();
      const code = String(req.body?.code || "").trim();
      if (!requestId || !/^\d{6}$/.test(code)) {
        return res.status(400).json({ success: false, error: "Enter the 6-digit numeric unlock code." });
      }

      const emgDoc = await getDoc("savings_emergency_requests", requestId, idToken);
      if (!emgDoc) {
        return res.status(404).json({ success: false, error: "Emergency request not found." });
      }
      if (emgDoc.userId !== tokenUser.localId) {
        return res.status(403).json({ success: false, error: "Unauthorized caller." });
      }
      if (emgDoc.used || emgDoc.status === "completed") {
        return res.status(409).json({
          success: false,
          error: "This unlock code has already been used (single-use only)."
        });
      }
      if (emgDoc.status === "locked_attempts" || Number(emgDoc.attemptsUsed || 0) >= EMERGENCY_MAX_WRONG_ATTEMPTS) {
        return res.status(423).json({
          success: false,
          locked: true,
          attemptsRemaining: 0,
          error: "Maximum 3 wrong attempts reached. Request locked for security."
        });
      }
      if (emgDoc.status !== "approved_code_issued") {
        return res.status(409).json({
          success: false,
          error: `Request cannot be verified while status is '${emgDoc.status}'.`
        });
      }

      const nowMs = Date.now();
      const nowIso = new Date(nowMs).toISOString();
      const codeExpiresAtMs = Number(emgDoc.codeExpiresAtMs || 0);

      if (!codeExpiresAtMs || nowMs > codeExpiresAtMs) {
        const expiredDoc = sanitizeDocForWrite(emgDoc, {
          status: "expired",
          updatedAt: nowIso
        });
        await commitWrites(
          [makeUpdateWrite("savings_emergency_requests", requestId, expiredDoc, { exists: true })],
          idToken
        );
        return res.status(410).json({
          success: false,
          expired: true,
          error: "This unlock code expired after 10 minutes. Ask Admin to issue a new code or start again."
        });
      }

      // Check overdue loans server-side before releasing any funds
      const [planDoc, userDoc, userTxs] = await Promise.all([
        getDoc("savings_plans", String(emgDoc.planId), idToken),
        getDoc("users", tokenUser.localId, idToken),
        runStructuredQuery("transactions", idToken, [{ field: "userId", op: "EQUAL", value: tokenUser.localId }], 250)
      ]);

      if (!planDoc || !userDoc) {
        return res.status(404).json({ success: false, error: "Savings plan or member profile not found." });
      }
      if (planDoc.emergencyUnlockUsed) {
        return res.status(409).json({ success: false, error: "Emergency unlock has already been used on this plan." });
      }

      const allocation = calculateMemberLoanAllocations(tokenUser.localId, userTxs, {
        remainingDebt: Number(userDoc.remainingDebt || 0),
        totalLoan: Number(userDoc.totalLoan || 0),
        totalRepaid: Number(userDoc.totalRepaid || 0)
      });
      const hasOverdueLoan = allocation.loans.some((l) => l.isOverdue && l.remainingAmount > 0);
      if (hasOverdueLoan) {
        return res.status(409).json({
          success: false,
          error: "Emergency unlock is blocked because you currently have an overdue loan repayment."
        });
      }

      const capsule = openOtpCapsule(String(emgDoc.sealedCapsule || ""));
      if (!capsule || capsule.uid !== tokenUser.localId || capsule.requestId !== requestId) {
        return res.status(500).json({ success: false, error: "Encrypted unlock capsule could not be verified." });
      }

      const expectedHash = String(emgDoc.otpHash || "");
      const submittedHash = hashOtp(requestId, tokenUser.localId, code);
      const isMatch =
        expectedHash.length === submittedHash.length &&
        crypto.timingSafeEqual(Buffer.from(expectedHash, "utf8"), Buffer.from(submittedHash, "utf8")) &&
        capsule.otp === code;

      if (!isMatch) {
        const nextAttempts = Math.min(EMERGENCY_MAX_WRONG_ATTEMPTS, Number(emgDoc.attemptsUsed || 0) + 1);
        const locked = nextAttempts >= EMERGENCY_MAX_WRONG_ATTEMPTS;
        const failedDoc = sanitizeDocForWrite(emgDoc, {
          attemptsUsed: nextAttempts,
          status: locked ? "locked_attempts" : "approved_code_issued",
          updatedAt: nowIso
        });
        await commitWrites(
          [makeUpdateWrite("savings_emergency_requests", requestId, failedDoc, { exists: true })],
          idToken
        );
        return res.status(locked ? 423 : 400).json({
          success: false,
          locked,
          attemptsUsed: nextAttempts,
          attemptsRemaining: Math.max(0, EMERGENCY_MAX_WRONG_ATTEMPTS - nextAttempts),
          error: locked
            ? "Too many incorrect attempts (3/3). Emergency unlock request locked for security."
            : `Invalid code. ${EMERGENCY_MAX_WRONG_ATTEMPTS - nextAttempts} attempt(s) remaining.`
        });
      }

      const prevReleased = Number(planDoc.releasedAmount || 0);
      const totalSaved = Number(planDoc.savedAmount || 0);
      const availableInPlan = Math.max(0, roundMoney(totalSaved - prevReleased));
      const releaseAmount = Math.min(availableInPlan, roundMoney(Number(emgDoc.requestedAmount) || 0));
      if (releaseAmount <= 0) {
        return res.status(409).json({ success: false, error: "No remaining locked funds to release." });
      }

      const nextReleased = roundMoney(prevReleased + releaseAmount);
      const isFullRelease = nextReleased >= totalSaved;

      const updatedEmgDoc = sanitizeDocForWrite(emgDoc, {
        status: "completed",
        used: true,
        redeemedAtIso: nowIso,
        updatedAt: nowIso
      });

      const updatedPlanDoc = sanitizeDocForWrite(planDoc, {
        releasedAmount: nextReleased,
        emergencyUnlockUsed: true,
        rewardStatus: "revoked",
        rewardSuspendedReason: "Emergency unlock used — loyalty rewards ended on this plan.",
        status: isFullRelease ? "completed" : planDoc.status,
        fundsMovedToFlexible: isFullRelease ? true : Boolean(planDoc.fundsMovedToFlexible),
        fundsMovedAtIso: isFullRelease ? nowIso : planDoc.fundsMovedAtIso || null,
        updatedAt: nowIso
      });

      const prevFlexible = Number(userDoc.totalDeposit || 0);
      const updatedUserFields: Record<string, any> = {
        ...userDoc,
        totalDeposit: roundMoney(prevFlexible + releaseAmount),
        hasUsedFirstSavingsPlanBenefit: true,
        updatedAt: nowIso
      };
      delete updatedUserFields.id;
      if (planDoc.isFirstPlan && userDoc.savingsLimitBonusStatus === "active") {
        updatedUserFields.savingsLimitBonusAmount = 0;
        updatedUserFields.savingsLimitBonusStatus = "revoked";
      }

      const instId = `inst_emg_${requestId}`;
      const txId = `tx_emg_${requestId}`;
      const auditId = `aud_emg_ok_${Date.now()}`;
      const memoId = `TUT-SAV-${Math.floor(100000 + Math.random() * 900000)}`;

      await commitWrites(
        [
          makeUpdateWrite("savings_emergency_requests", requestId, updatedEmgDoc, { exists: true }),
          makeUpdateWrite("savings_plans", String(emgDoc.planId), updatedPlanDoc, { exists: true }),
          makeUpdateWrite("users", tokenUser.localId, updatedUserFields, { exists: true }),
          makeUpdateWrite(
            "savings_installments",
            instId,
            {
              id: instId,
              planId: String(emgDoc.planId),
              userId: tokenUser.localId,
              userName: String(userDoc.name || emgDoc.userName),
              planTitle: String(planDoc.title),
              weekIndex: 0,
              kind: "withdrawal_release",
              amount: releaseAmount,
              method: "Account Balance",
              memoId,
              linkedTxId: txId,
              idempotencyKey: `emg_release_${requestId}`,
              status: "confirmed",
              createdAt: nowIso,
              updatedAt: nowIso
            },
            { exists: false }
          ),
          makeUpdateWrite(
            "transactions",
            txId,
            {
              userId: tokenUser.localId,
              userName: String(userDoc.name || emgDoc.userName),
              type: "savings_emergency_release",
              savingsKind: "withdrawal_release",
              savingsPlanId: String(emgDoc.planId),
              savingsInstallmentId: instId,
              amount: releaseAmount,
              exactAmount: releaseAmount,
              method: "Account Balance",
              status: "confirmed",
              memoId,
              reference: `Emergency Unlock (${emgDoc.requestNumber}) -> Flexible Balance`,
              idempotencyKey: `tx_emg_release_${requestId}`,
              timestamp: nowIso,
              updatedAt: nowIso
            },
            { exists: false }
          ),
          makeUpdateWrite(
            "audit_logs",
            auditId,
            {
              timestamp: nowIso,
              actorEmail: tokenUser.email || tokenUser.localId,
              actorName: String(userDoc.name || emgDoc.userName),
              action: "SAVINGS_EMERGENCY_UNLOCK_REDEEMED",
              details: `Member redeemed OTP ${emgDoc.requestNumber} releasing ৳${releaseAmount} from ${planDoc.title} to Flexible Balance. Rewards ended.`,
              severity: "warning"
            },
            { exists: false }
          )
        ],
        idToken
      );

      return res.json({
        success: true,
        releasedAmount: releaseAmount,
        newFlexibleBalance: roundMoney(prevFlexible + releaseAmount),
        planId: String(emgDoc.planId),
        planTitle: String(planDoc.title),
        requestNumber: emgDoc.requestNumber
      });
    })
  );
}
