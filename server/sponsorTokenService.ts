import crypto from 'crypto';
import type { Firestore } from 'firebase-admin/firestore';
import { getDhakaDateKey, isCampaignExpiredByDate } from '../src/utils/sponsorshipEngine';
import type { LiveSponsoredCampaign, SponsorPinDoc } from '../src/types/sponsorship';

export type SponsorTokenType = 'record' | 'merchant';
export type SponsorTokenErrorCode =
  | 'INVALID_FORMAT'
  | 'NOT_FOUND'
  | 'WRONG_TYPE'
  | 'EXPIRED'
  | 'REVOKED'
  | 'SERVER_ERROR';

export interface SponsorTokenRecord {
  tokenHash: string;
  tokenPreview: string;
  tokenEncrypted: string;
  type: SponsorTokenType;
  campaignId: string;
  active: boolean;
  status: 'active' | 'revoked';
  tokenVersion: 1 | 2;
  isLegacy: boolean;
  createdAt: string;
  createdBy: string;
  revokedAt?: string;
  revokedBy?: string;
}

export interface SponsorTokenFailureLog {
  tokenPreview: string;
  expectedType: SponsorTokenType | 'verify';
  reasonCode: SponsorTokenErrorCode;
  endpoint: string;
  campaignId?: string;
  createdAt: string;
}

export interface TokenValidationSuccess {
  ok: true;
  campaignId: string;
  campaign: LiveSponsoredCampaign;
  tokenRecord: SponsorTokenRecord | null;
  matchedBy: 'v2_token' | 'legacy_token' | 'campaign_id_fallback';
  isExpired: boolean;
  canonicalToken: string;
}

export interface TokenValidationFailure {
  ok: false;
  status: number;
  errorCode: SponsorTokenErrorCode;
  message: string;
}

export type TokenValidationResult = TokenValidationSuccess | TokenValidationFailure;

export interface TokenLinkCheckEntry {
  ok: boolean;
  status: number;
  errorCode?: SponsorTokenErrorCode;
  message: string;
  url: string;
  isExpired?: boolean;
  tokenVersion?: number;
  isLegacy?: boolean;
}

export interface CampaignLinksTestReport {
  campaignId: string;
  businessName: string;
  ok: boolean;
  linksStatus: 'healthy' | 'reissue_required';
  links: {
    record: TokenLinkCheckEntry;
    merchant: TokenLinkCheckEntry;
    verify: TokenLinkCheckEntry;
  };
}

export interface CampaignTokenAuditItem {
  campaignId: string;
  businessName: string;
  status: string;
  linksStatus: 'healthy' | 'repaired' | 'reissue_required';
  recordTokenPresent: boolean;
  merchantTokenPresent: boolean;
  recordVersion?: number;
  merchantVersion?: number;
  plainTokenRemovedFromCampaign?: boolean;
  reason?: string;
  repairedActions: string[];
}

export interface SponsorTokenAuditReport {
  totalCampaigns: number;
  alreadyHealthy: number;
  repaired: number;
  reissueRequired: number;
  auditedAt: string;
  items: CampaignTokenAuditItem[];
}

/**
 * Minimal Firestore-compatible adapter so the exact same validation, migration,
 * reissue, and audit engine runs in both production and build-time tests.
 */
export interface TokenStoreAdapter {
  getTokenByHash(hash: string): Promise<SponsorTokenRecord | null>;
  listTokensByCampaign(campaignId: string): Promise<SponsorTokenRecord[]>;
  saveToken(record: SponsorTokenRecord): Promise<void>;
  updateToken(hash: string, patch: Partial<SponsorTokenRecord>): Promise<void>;
  getLegacyRecordToken(rawToken: string): Promise<{ token: string; campaignId: string; active: boolean; createdAt?: string; createdBy?: string; revokedAt?: string } | null>;
  listLegacyRecordTokensByCampaign(campaignId: string): Promise<Array<{ token: string; campaignId: string; active: boolean; createdAt?: string; createdBy?: string; revokedAt?: string }>>;
  getSponsorPin(campaignId: string): Promise<SponsorPinDoc | null>;
  getCampaign(campaignId: string): Promise<(LiveSponsoredCampaign & Record<string, any>) | null>;
  listAllCampaigns(): Promise<Array<{ id: string; data: LiveSponsoredCampaign & Record<string, any> }>>;
  updateCampaign(campaignId: string, patch: Record<string, any>): Promise<void>;
  logFailure(entry: SponsorTokenFailureLog): Promise<void>;
  listRecentFailures(limitCount?: number): Promise<SponsorTokenFailureLog[]>;
}

const TOKEN_PREFIX: Record<SponsorTokenType, string> = {
  record: 'rec_',
  merchant: 'mer_'
};

const LEGACY_PLAIN_TOKEN_KEYS = [
  'recordToken',
  'merchantToken',
  'sponsorToken',
  'shareToken',
  'accessToken',
  'publicToken'
] as const;

const ERROR_MESSAGES_BN: Record<SponsorTokenErrorCode, string> = {
  INVALID_FORMAT: 'লিংকটির ফরম্যাট সঠিক নয়। অনুগ্রহ করে সঠিক লিংক ব্যবহার করুন।',
  NOT_FOUND: 'এই লিংকটি পাওয়া যায়নি।',
  WRONG_TYPE: 'ভুল ধরনের লিংক ব্যবহার করা হয়েছে।',
  EXPIRED: 'এই ক্যাম্পেইনের মেয়াদ শেষ হয়েছে।',
  REVOKED: 'এই লিংকটি অ্যাডমিন বাতিল করেছেন। নতুন লিংকের জন্য যোগাযোগ করুন।',
  SERVER_ERROR: 'সার্ভারে সাময়িক সমস্যা হয়েছে, অনুগ্রহ করে আবার চেষ্টা করুন।'
};

export function hashToken(rawToken: string): string {
  return crypto.createHash('sha256').update(String(rawToken || ''), 'utf8').digest('hex');
}

export function constantTimeEqualHex(a: string, b: string): boolean {
  const sa = String(a || '');
  const sb = String(b || '');
  if (!sa || !sb || sa.length !== sb.length) return false;
  const ba = Buffer.from(sa, 'utf8');
  const bb = Buffer.from(sb, 'utf8');
  if (ba.length !== bb.length) return false;
  return crypto.timingSafeEqual(ba, bb);
}

/**
 * Generates a crypto-random URL-safe typed token (32 bytes = 256 bits entropy)
 * with explicit `rec_` or `mer_` prefix.
 */
export function generateTypedToken(type: SponsorTokenType): string {
  const randomPart = crypto.randomBytes(32).toString('base64url');
  return `${TOKEN_PREFIX[type]}${randomPart}`;
}

/**
 * Produces a safe redacted preview (first 8 characters max + "...") so full tokens
 * are NEVER stored in failure logs or audit trails.
 */
export function redactTokenPreview(rawToken: string): string {
  const clean = String(rawToken || '').trim();
  if (!clean) return '<empty>';
  if (clean.length <= 8) return `${clean.slice(0, 3)}...`;
  return `${clean.slice(0, 8)}...`;
}

export const MIN_TOKEN_ENCRYPTION_KEY_LENGTH = 32;

/**
 * Accepts ANY UTF-8 string format (hex, base64, URL-safe random, or passphrase)
 * as long as it is at least 32 characters after trimming. Throws loudly with a
 * clear message (never logging the secret value) if missing or too short.
 */
export function validateAndResolveTokenEncryptionKey(rawKey?: string): string {
  const material = String(rawKey ?? '').trim();
  if (!material) {
    throw new Error(
      'TUT_TOKEN_ENCRYPTION_KEY is missing. Set any persistent string of at least 32 characters (hex, base64, or random passphrase) in Settings -> Secrets / environment variables.'
    );
  }
  if (material.length < MIN_TOKEN_ENCRYPTION_KEY_LENGTH) {
    throw new Error(
      `TUT_TOKEN_ENCRYPTION_KEY must be at least ${MIN_TOKEN_ENCRYPTION_KEY_LENGTH} characters long (got ${material.length}). Any format (hex, base64, or random string) is accepted.`
    );
  }
  return material;
}

function deriveAesKey(encryptionSecret: string): Buffer {
  const material = validateAndResolveTokenEncryptionKey(encryptionSecret);
  return crypto.createHash('sha256').update(`tut-sponsor-token-aes:${material}`, 'utf8').digest();
}

export function encryptToken(rawToken: string, encryptionSecret: string): string {
  const key = deriveAesKey(encryptionSecret);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(String(rawToken), 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `enc:v1:${iv.toString('base64url')}:${tag.toString('base64url')}:${encrypted.toString('base64url')}`;
}

export function decryptToken(payload: string, encryptionSecret: string): string | null {
  try {
    const parts = String(payload || '').split(':');
    if (parts.length !== 5 || parts[0] !== 'enc' || parts[1] !== 'v1') return null;
    const key = deriveAesKey(encryptionSecret);
    const iv = Buffer.from(parts[2], 'base64url');
    const tag = Buffer.from(parts[3], 'base64url');
    const data = Buffer.from(parts[4], 'base64url');
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(tag);
    const decrypted = Buffer.concat([decipher.update(data), decipher.final()]);
    return decrypted.toString('utf8');
  } catch {
    return null;
  }
}

export function classifyTokenFormat(rawToken: string): {
  valid: boolean;
  prefixType: SponsorTokenType | 'legacy' | 'invalid';
} {
  const clean = String(rawToken || '').trim();
  if (!clean || clean.length < 16 || clean.length > 160 || !/^[A-Za-z0-9_-]+$/.test(clean)) {
    return { valid: false, prefixType: 'invalid' };
  }
  if (clean.startsWith('rec_')) return { valid: true, prefixType: 'record' };
  if (clean.startsWith('mer_')) return { valid: true, prefixType: 'merchant' };
  return { valid: true, prefixType: 'legacy' };
}

export function createFirestoreTokenStore(adminDb: Firestore): TokenStoreAdapter {
  const tokensCol = adminDb.collection('sponsor_tokens');
  const failuresCol = adminDb.collection('sponsor_token_failures');

  return {
    async getTokenByHash(hash) {
      const snap = await tokensCol.doc(hash).get();
      return snap.exists ? (snap.data() as SponsorTokenRecord) : null;
    },
    async listTokensByCampaign(campaignId) {
      const snap = await tokensCol.where('campaignId', '==', campaignId).limit(50).get();
      return snap.docs.map((d) => d.data() as SponsorTokenRecord);
    },
    async saveToken(record) {
      await tokensCol.doc(record.tokenHash).set(record);
    },
    async updateToken(hash, patch) {
      await tokensCol.doc(hash).set(patch, { merge: true });
    },
    async getLegacyRecordToken(rawToken) {
      const snap = await adminDb.collection('sponsor_record_tokens').doc(rawToken).get();
      if (!snap.exists) return null;
      const d = snap.data() as Record<string, any>;
      return {
        token: rawToken,
        campaignId: String(d.campaignId || ''),
        active: Boolean(d.active),
        createdAt: d.createdAt ? String(d.createdAt) : undefined,
        createdBy: d.createdBy ? String(d.createdBy) : undefined,
        revokedAt: d.revokedAt ? String(d.revokedAt) : undefined
      };
    },
    async listLegacyRecordTokensByCampaign(campaignId) {
      const snap = await adminDb
        .collection('sponsor_record_tokens')
        .where('campaignId', '==', campaignId)
        .limit(20)
        .get();
      return snap.docs.map((docSnap) => {
        const d = docSnap.data() as Record<string, any>;
        return {
          token: String(d.token || docSnap.id),
          campaignId: String(d.campaignId || ''),
          active: Boolean(d.active),
          createdAt: d.createdAt ? String(d.createdAt) : undefined,
          createdBy: d.createdBy ? String(d.createdBy) : undefined,
          revokedAt: d.revokedAt ? String(d.revokedAt) : undefined
        };
      });
    },
    async getSponsorPin(campaignId) {
      const snap = await adminDb.collection('sponsor_pins').doc(campaignId).get();
      return snap.exists ? (snap.data() as SponsorPinDoc) : null;
    },
    async getCampaign(campaignId) {
      const snap = await adminDb.collection('sponsorships').doc(campaignId).get();
      return snap.exists ? (snap.data() as LiveSponsoredCampaign & Record<string, any>) : null;
    },
    async listAllCampaigns() {
      const snap = await adminDb.collection('sponsorships').limit(1000).get();
      return snap.docs.map((d) => ({
        id: d.id,
        data: d.data() as LiveSponsoredCampaign & Record<string, any>
      }));
    },
    async updateCampaign(campaignId, patch) {
      await adminDb.collection('sponsorships').doc(campaignId).set(patch, { merge: true });
    },
    async logFailure(entry) {
      await failuresCol.add(entry).catch(() => {});
    },
    async listRecentFailures(limitCount = 50) {
      const snap = await failuresCol.limit(Math.min(200, Math.max(10, limitCount))).get();
      return snap.docs
        .map((d) => d.data() as SponsorTokenFailureLog)
        .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')))
        .slice(0, limitCount);
    }
  };
}

function buildTokenRecord(params: {
  rawToken: string;
  type: SponsorTokenType;
  campaignId: string;
  encryptionSecret: string;
  tokenVersion: 1 | 2;
  isLegacy: boolean;
  createdBy: string;
  active?: boolean;
  createdAt?: string;
  revokedAt?: string;
}): SponsorTokenRecord {
  const active = params.active !== false;
  return {
    tokenHash: hashToken(params.rawToken),
    tokenPreview: redactTokenPreview(params.rawToken),
    tokenEncrypted: encryptToken(params.rawToken, params.encryptionSecret),
    type: params.type,
    campaignId: params.campaignId,
    active,
    status: active ? 'active' : 'revoked',
    tokenVersion: params.tokenVersion,
    isLegacy: params.isLegacy,
    createdAt: params.createdAt || new Date().toISOString(),
    createdBy: params.createdBy || 'system',
    ...(params.revokedAt ? { revokedAt: params.revokedAt } : {})
  };
}

const MAX_IN_MEMORY_TOKEN_FAILURES = 100;
const recentTokenFailures: SponsorTokenFailureLog[] = [];

export function getInMemoryRecentTokenFailures(limitCount = 50): SponsorTokenFailureLog[] {
  return recentTokenFailures.slice(-limitCount).reverse();
}

async function safeRecordFailure(
  _store: TokenStoreAdapter,
  entry: Omit<SponsorTokenFailureLog, 'createdAt'>
): Promise<void> {
  // Token validation MUST stay 100% read-only (zero Firestore writes per probe/typo).
  // Keep redacted failure telemetry in a bounded in-memory ring buffer + structured warn log.
  try {
    const record: SponsorTokenFailureLog = {
      ...entry,
      createdAt: new Date().toISOString()
    };
    recentTokenFailures.push(record);
    if (recentTokenFailures.length > MAX_IN_MEMORY_TOKEN_FAILURES) {
      recentTokenFailures.splice(0, recentTokenFailures.length - MAX_IN_MEMORY_TOKEN_FAILURES);
    }
    console.warn(
      `[sponsorTokenService] validation_failed reason=${record.reasonCode} type=${record.expectedType} endpoint=${record.endpoint} preview=${record.tokenPreview}`
    );
  } catch {
    // Failure logging must never crash the primary response
  }
}

function buildWrongTypeMessage(expectedType: SponsorTokenType): string {
  if (expectedType === 'record') {
    return 'ভুল লিংক — এটি Merchant লিংক, স্পনসর রেকর্ড লিংক নয়।';
  }
  return 'ভুল লিংক — এটি স্পনসর রেকর্ড লিংক, Merchant লিংক নয়।';
}

/**
 * Single authoritative token validator used by ALL public token endpoints.
 * Guarantees:
 * - Constant-time hash comparison
 * - Distinct error codes (INVALID_FORMAT, NOT_FOUND, WRONG_TYPE, EXPIRED, REVOKED, SERVER_ERROR)
 * - Legacy v1 token backward compatibility (without breaking any issued link)
 * - Safe failure logging (never logs full token)
 * - Server/DB errors NEVER masquerade as "link invalid"
 */
export async function validateTokenAgainstStore(params: {
  store: TokenStoreAdapter;
  rawToken: string;
  expectedType: SponsorTokenType;
  endpoint: string;
  encryptionSecret: string;
  allowCampaignIdFallback?: boolean;
  todayDateKey?: string;
}): Promise<TokenValidationResult> {
  const { store, expectedType, endpoint, encryptionSecret } = params;
  const clean = String(params.rawToken || '').trim();
  const todayKey = params.todayDateKey || getDhakaDateKey();
  const preview = redactTokenPreview(clean);

  try {
    // 1. Format & explicit prefix mismatch check
    const fmt = classifyTokenFormat(clean);
    if (!fmt.valid) {
      // Optional campaign ID fallback ONLY for merchant route linked from /verify-coupon?campaign=[id]
      if (
        params.allowCampaignIdFallback &&
        clean &&
        clean.length >= 4 &&
        clean.length <= 140 &&
        /^[A-Za-z0-9_-]+$/.test(clean)
      ) {
        const camp = await store.getCampaign(clean);
        if (camp) {
          return {
            ok: true,
            campaignId: clean,
            campaign: camp,
            tokenRecord: null,
            matchedBy: 'campaign_id_fallback',
            isExpired: isCampaignExpiredByDate(camp, todayKey),
            canonicalToken: clean
          };
        }
      }
      await safeRecordFailure(store, {
        tokenPreview: preview,
        expectedType,
        reasonCode: 'INVALID_FORMAT',
        endpoint
      });
      return {
        ok: false,
        status: 404,
        errorCode: 'INVALID_FORMAT',
        message: ERROR_MESSAGES_BN.INVALID_FORMAT
      };
    }

    if (
      (expectedType === 'record' && fmt.prefixType === 'merchant') ||
      (expectedType === 'merchant' && fmt.prefixType === 'record')
    ) {
      await safeRecordFailure(store, {
        tokenPreview: preview,
        expectedType,
        reasonCode: 'WRONG_TYPE',
        endpoint
      });
      return {
        ok: false,
        status: 400,
        errorCode: 'WRONG_TYPE',
        message: buildWrongTypeMessage(expectedType)
      };
    }

    // 2. Lookup in single source of truth: server-only `sponsor_tokens` by SHA-256 hash
    const computedHash = hashToken(clean);
    let record = await store.getTokenByHash(computedHash);

    // 3. Constant-time hash check when found
    if (record) {
      if (!constantTimeEqualHex(record.tokenHash, computedHash)) {
        await safeRecordFailure(store, {
          tokenPreview: preview,
          expectedType,
          reasonCode: 'NOT_FOUND',
          endpoint
        });
        return {
          ok: false,
          status: 404,
          errorCode: 'NOT_FOUND',
          message: ERROR_MESSAGES_BN.NOT_FOUND
        };
      }

      // Check token type (legacy v1 tokens were legitimately shared across record + merchant)
      if (!record.isLegacy && record.tokenVersion >= 2 && record.type !== expectedType) {
        await safeRecordFailure(store, {
          tokenPreview: preview,
          expectedType,
          reasonCode: 'WRONG_TYPE',
          endpoint,
          campaignId: record.campaignId
        });
        return {
          ok: false,
          status: 400,
          errorCode: 'WRONG_TYPE',
          message: buildWrongTypeMessage(expectedType)
        };
      }

      if (!record.active || record.status === 'revoked') {
        await safeRecordFailure(store, {
          tokenPreview: preview,
          expectedType,
          reasonCode: 'REVOKED',
          endpoint,
          campaignId: record.campaignId
        });
        return {
          ok: false,
          status: 410,
          errorCode: 'REVOKED',
          message: ERROR_MESSAGES_BN.REVOKED
        };
      }

      const camp = await store.getCampaign(record.campaignId);
      if (!camp) {
        await safeRecordFailure(store, {
          tokenPreview: preview,
          expectedType,
          reasonCode: 'NOT_FOUND',
          endpoint,
          campaignId: record.campaignId
        });
        return {
          ok: false,
          status: 404,
          errorCode: 'NOT_FOUND',
          message: 'এই ক্যাম্পেইনটি পাওয়া যায়নি।'
        };
      }

      return {
        ok: true,
        campaignId: record.campaignId,
        campaign: camp,
        tokenRecord: record,
        matchedBy: record.isLegacy ? 'legacy_token' : 'v2_token',
        isExpired: isCampaignExpiredByDate(camp, todayKey),
        canonicalToken: clean
      };
    }

    // 4. Backward-compatible migration-on-read for historical `sponsor_record_tokens`
    if (fmt.prefixType === 'legacy') {
      const legacy = await store.getLegacyRecordToken(clean);
      if (legacy && legacy.campaignId) {
        const migrated = buildTokenRecord({
          rawToken: clean,
          type: 'record',
          campaignId: legacy.campaignId,
          encryptionSecret,
          tokenVersion: 1,
          isLegacy: true,
          createdBy: legacy.createdBy || 'legacy_migration',
          active: legacy.active,
          createdAt: legacy.createdAt,
          revokedAt: legacy.revokedAt
        });
        // Read-only guarantee: validate legacy token in memory with zero Firestore writes.
        // Permanent migration into sponsor_tokens happens exclusively via Admin Repair.

        if (!legacy.active) {
          await safeRecordFailure(store, {
            tokenPreview: preview,
            expectedType,
            reasonCode: 'REVOKED',
            endpoint,
            campaignId: legacy.campaignId
          });
          return {
            ok: false,
            status: 410,
            errorCode: 'REVOKED',
            message: ERROR_MESSAGES_BN.REVOKED
          };
        }

        const camp = await store.getCampaign(legacy.campaignId);
        if (!camp) {
          await safeRecordFailure(store, {
            tokenPreview: preview,
            expectedType,
            reasonCode: 'NOT_FOUND',
            endpoint,
            campaignId: legacy.campaignId
          });
          return {
            ok: false,
            status: 404,
            errorCode: 'NOT_FOUND',
            message: 'এই ক্যাম্পেইনটি পাওয়া যায়নি।'
          };
        }

        return {
          ok: true,
          campaignId: legacy.campaignId,
          campaign: camp,
          tokenRecord: migrated,
          matchedBy: 'legacy_token',
          isExpired: isCampaignExpiredByDate(camp, todayKey),
          canonicalToken: clean
        };
      }
    }

    // 5. Optional public campaignId fallback ONLY for /verify-coupon?campaign=[id] -> /merchant/[id]
    // NEVER returns any secret recordToken.
    if (params.allowCampaignIdFallback) {
      const camp = await store.getCampaign(clean);
      if (camp) {
        return {
          ok: true,
          campaignId: clean,
          campaign: camp,
          tokenRecord: null,
          matchedBy: 'campaign_id_fallback',
          isExpired: isCampaignExpiredByDate(camp, todayKey),
          canonicalToken: clean
        };
      }
    }

    await safeRecordFailure(store, {
      tokenPreview: preview,
      expectedType,
      reasonCode: 'NOT_FOUND',
      endpoint
    });
    return {
      ok: false,
      status: 404,
      errorCode: 'NOT_FOUND',
      message: ERROR_MESSAGES_BN.NOT_FOUND
    };
  } catch (err) {
    console.error(`[sponsorTokenService] ${endpoint} server error:`, err);
    await safeRecordFailure(store, {
      tokenPreview: preview,
      expectedType,
      reasonCode: 'SERVER_ERROR',
      endpoint
    });
    return {
      ok: false,
      status: 503,
      errorCode: 'SERVER_ERROR',
      message: ERROR_MESSAGES_BN.SERVER_ERROR
    };
  }
}

export async function ensureTokensForCampaignWithStore(params: {
  store: TokenStoreAdapter;
  campaignId: string;
  encryptionSecret: string;
  createdBy: string;
}): Promise<{
  recordToken: string;
  merchantToken: string;
  recordCreated: boolean;
  merchantCreated: boolean;
}> {
  const { store, campaignId, encryptionSecret, createdBy } = params;
  validateAndResolveTokenEncryptionKey(encryptionSecret);
  const existing = await store.listTokensByCampaign(campaignId);
  const activeTokens = existing.filter((t) => t.active && t.status === 'active');

  let recordToken = '';
  let merchantToken = '';
  let recordCreated = false;
  let merchantCreated = false;

  // Reuse active typed v2 tokens first, or active legacy v1 token without breaking issued URLs
  for (const t of activeTokens) {
    const dec = decryptToken(t.tokenEncrypted, encryptionSecret);
    if (!dec) continue;
    if (t.type === 'record' && !recordToken) {
      recordToken = dec;
      if (t.isLegacy && !merchantToken) merchantToken = dec;
    } else if (t.type === 'merchant' && !merchantToken) {
      merchantToken = dec;
    }
  }

  // Also check historical sponsor_pins.recordToken before generating brand new tokens
  if (!recordToken) {
    const pinDoc = await store.getSponsorPin(campaignId);
    const legacyFromPin = String(pinDoc?.recordToken || '').trim();
    if (legacyFromPin && classifyTokenFormat(legacyFromPin).valid) {
      const migrated = buildTokenRecord({
        rawToken: legacyFromPin,
        type: 'record',
        campaignId,
        encryptionSecret,
        tokenVersion: legacyFromPin.startsWith('rec_') ? 2 : 1,
        isLegacy: !legacyFromPin.startsWith('rec_'),
        createdBy: createdBy || 'legacy_migration',
        active: true,
        createdAt: pinDoc?.createdAt
      });
      await store.saveToken(migrated);
      recordToken = legacyFromPin;
      if (!merchantToken && migrated.isLegacy) {
        merchantToken = legacyFromPin;
      }
      recordCreated = true;
    }
  }

  if (!recordToken) {
    recordToken = generateTypedToken('record');
    await store.saveToken(
      buildTokenRecord({
        rawToken: recordToken,
        type: 'record',
        campaignId,
        encryptionSecret,
        tokenVersion: 2,
        isLegacy: false,
        createdBy
      })
    );
    recordCreated = true;
  }

  if (!merchantToken) {
    merchantToken = generateTypedToken('merchant');
    await store.saveToken(
      buildTokenRecord({
        rawToken: merchantToken,
        type: 'merchant',
        campaignId,
        encryptionSecret,
        tokenVersion: 2,
        isLegacy: false,
        createdBy
      })
    );
    merchantCreated = true;
  }

  await store.updateCampaign(campaignId, {
    linksStatus: 'healthy',
    tokenVersion: 2,
    linksUpdatedAt: new Date().toISOString()
  });

  return { recordToken, merchantToken, recordCreated, merchantCreated };
}

export async function reissueTokensForCampaignWithStore(params: {
  store: TokenStoreAdapter;
  campaignId: string;
  encryptionSecret: string;
  actor: string;
  which?: 'record' | 'merchant' | 'both';
}): Promise<{
  recordToken: string;
  merchantToken: string;
  revokedCount: number;
}> {
  const { store, campaignId, encryptionSecret, actor, which = 'both' } = params;
  const nowIso = new Date().toISOString();
  const existing = await store.listTokensByCampaign(campaignId);

  let revokedCount = 0;
  let keepRecordToken = '';
  let keepMerchantToken = '';

  for (const t of existing) {
    const shouldRevoke =
      which === 'both' ||
      (which === 'record' && (t.type === 'record' || t.isLegacy)) ||
      (which === 'merchant' && (t.type === 'merchant' || t.isLegacy));

    if (t.active && shouldRevoke) {
      await store.updateToken(t.tokenHash, {
        active: false,
        status: 'revoked',
        revokedAt: nowIso,
        revokedBy: actor
      });
      revokedCount++;
    } else if (t.active && !shouldRevoke) {
      const dec = decryptToken(t.tokenEncrypted, encryptionSecret);
      if (dec) {
        if (t.type === 'record' && !keepRecordToken) keepRecordToken = dec;
        if (t.type === 'merchant' && !keepMerchantToken) keepMerchantToken = dec;
      }
    }
  }

  let recordToken = keepRecordToken;
  let merchantToken = keepMerchantToken;

  if (!recordToken || which === 'both' || which === 'record') {
    recordToken = generateTypedToken('record');
    await store.saveToken(
      buildTokenRecord({
        rawToken: recordToken,
        type: 'record',
        campaignId,
        encryptionSecret,
        tokenVersion: 2,
        isLegacy: false,
        createdBy: actor,
        createdAt: nowIso
      })
    );
  }

  if (!merchantToken || which === 'both' || which === 'merchant') {
    merchantToken = generateTypedToken('merchant');
    await store.saveToken(
      buildTokenRecord({
        rawToken: merchantToken,
        type: 'merchant',
        campaignId,
        encryptionSecret,
        tokenVersion: 2,
        isLegacy: false,
        createdBy: actor,
        createdAt: nowIso
      })
    );
  }

  await store.updateCampaign(campaignId, {
    linksStatus: 'healthy',
    tokenVersion: 2,
    linksUpdatedAt: nowIso
  });

  return { recordToken, merchantToken, revokedCount };
}

export async function getActiveCampaignTokensWithStore(params: {
  store: TokenStoreAdapter;
  campaignId: string;
  encryptionSecret: string;
}): Promise<{
  recordToken: string | null;
  merchantToken: string | null;
  recordMeta: SponsorTokenRecord | null;
  merchantMeta: SponsorTokenRecord | null;
  hasUndecryptable: boolean;
}> {
  const { store, campaignId, encryptionSecret } = params;
  validateAndResolveTokenEncryptionKey(encryptionSecret);
  const list = await store.listTokensByCampaign(campaignId);
  const active = list.filter((t) => t.active && t.status === 'active');

  let recordToken: string | null = null;
  let merchantToken: string | null = null;
  let recordMeta: SponsorTokenRecord | null = null;
  let merchantMeta: SponsorTokenRecord | null = null;
  let hasUndecryptable = false;

  // Prefer newest v2 tokens first
  const sorted = [...active].sort((a, b) => {
    if (a.tokenVersion !== b.tokenVersion) return b.tokenVersion - a.tokenVersion;
    return String(b.createdAt).localeCompare(String(a.createdAt));
  });

  for (const t of sorted) {
    const dec = decryptToken(t.tokenEncrypted, encryptionSecret);
    if (!dec) {
      hasUndecryptable = true;
      continue;
    }
    if (t.type === 'record' && !recordToken) {
      recordToken = dec;
      recordMeta = t;
      if (t.isLegacy && !merchantToken) {
        merchantToken = dec;
        merchantMeta = t;
      }
    } else if (t.type === 'merchant' && !merchantToken) {
      merchantToken = dec;
      merchantMeta = t;
    }
  }

  return { recordToken, merchantToken, recordMeta, merchantMeta, hasUndecryptable };
}

/**
 * Tests all 3 links (record, merchant, verify) server-side before Admin copies or shares.
 */
export async function testCampaignLinksWithStore(params: {
  store: TokenStoreAdapter;
  campaignId: string;
  encryptionSecret: string;
  todayDateKey?: string;
}): Promise<CampaignLinksTestReport> {
  const { store, campaignId, encryptionSecret } = params;
  const todayKey = params.todayDateKey || getDhakaDateKey();
  const camp = await store.getCampaign(campaignId);
  if (!camp) {
    const missingEntry: TokenLinkCheckEntry = {
      ok: false,
      status: 404,
      errorCode: 'NOT_FOUND',
      message: 'ক্যাম্পেইনটি পাওয়া যায়নি।',
      url: ''
    };
    return {
      campaignId,
      businessName: '',
      ok: false,
      linksStatus: 'reissue_required',
      links: { record: missingEntry, merchant: missingEntry, verify: missingEntry }
    };
  }

  const active = await getActiveCampaignTokensWithStore({ store, campaignId, encryptionSecret });

  let recordEntry: TokenLinkCheckEntry;
  if (!active.recordToken) {
    recordEntry = {
      ok: false,
      status: 404,
      errorCode: 'NOT_FOUND',
      message: active.hasUndecryptable
        ? 'টোকেন ডিক্রিপ্ট করা যায়নি — পুনরায় ইস্যু প্রয়োজন।'
        : 'রেকর্ড টোকেন পাওয়া যায়নি — লিংক পুনরায় ইস্যু প্রয়োজন।',
      url: ''
    };
  } else {
    const vr = await validateTokenAgainstStore({
      store,
      rawToken: active.recordToken,
      expectedType: 'record',
      endpoint: 'admin-link-test',
      encryptionSecret,
      todayDateKey: todayKey
    });
    if (vr.ok === true) {
      recordEntry = {
        ok: true,
        status: 200,
        message: vr.isExpired ? 'আর্কাইভ মোডে সক্রিয়' : 'সক্রিয়',
        url: `/sponsor-record/${encodeURIComponent(active.recordToken)}`,
        isExpired: vr.isExpired,
        tokenVersion: vr.tokenRecord?.tokenVersion,
        isLegacy: vr.tokenRecord?.isLegacy
      };
    } else {
      recordEntry = {
        ok: false,
        status: vr.status,
        errorCode: vr.errorCode,
        message: vr.message,
        url: ''
      };
    }
  }

  let merchantEntry: TokenLinkCheckEntry;
  if (!active.merchantToken) {
    merchantEntry = {
      ok: false,
      status: 404,
      errorCode: 'NOT_FOUND',
      message: active.hasUndecryptable
        ? 'টোকেন ডিক্রিপ্ট করা যায়নি — পুনরায় ইস্যু প্রয়োজন।'
        : 'Merchant টোকেন পাওয়া যায়নি — লিংক পুনরায় ইস্যু প্রয়োজন।',
      url: ''
    };
  } else {
    const vm = await validateTokenAgainstStore({
      store,
      rawToken: active.merchantToken,
      expectedType: 'merchant',
      endpoint: 'admin-link-test',
      encryptionSecret,
      todayDateKey: todayKey
    });
    if (vm.ok === true) {
      merchantEntry = {
        ok: true,
        status: 200,
        message: vm.isExpired ? 'আর্কাইভ মোডে সক্রিয়' : 'সক্রিয়',
        url: `/merchant/${encodeURIComponent(active.merchantToken)}`,
        isExpired: vm.isExpired,
        tokenVersion: vm.tokenRecord?.tokenVersion,
        isLegacy: vm.tokenRecord?.isLegacy
      };
    } else {
      merchantEntry = {
        ok: false,
        status: vm.status,
        errorCode: vm.errorCode,
        message: vm.message,
        url: ''
      };
    }
  }

  const isExpired = isCampaignExpiredByDate(camp, todayKey);
  const verifyEntry: TokenLinkCheckEntry = {
    ok: true,
    status: 200,
    message: isExpired ? 'মেয়াদ শেষ (কুপন যাচাই বন্ধ)' : 'সক্রিয়',
    url: `/verify-coupon?campaign=${encodeURIComponent(campaignId)}`,
    isExpired
  };

  const allOk = recordEntry.ok && merchantEntry.ok && verifyEntry.ok;
  return {
    campaignId,
    businessName: camp.companyName || '',
    ok: allOk,
    linksStatus: allOk ? 'healthy' : 'reissue_required',
    links: {
      record: recordEntry,
      merchant: merchantEntry,
      verify: verifyEntry
    }
  };
}

/**
 * Audits EVERY campaign in Firestore, migrates legacy tokens from every historical
 * location WITHOUT changing already-issued links, removes plain token fields from
 * campaign documents, and marks truly lost campaigns as `reissue_required`
 * (NEVER silently regenerating lost links).
 */
export async function auditAndRepairWithStore(params: {
  store: TokenStoreAdapter;
  encryptionSecret: string;
  actor: string;
  applyRepairs?: boolean;
}): Promise<SponsorTokenAuditReport> {
  const { store, encryptionSecret, actor, applyRepairs = true } = params;
  validateAndResolveTokenEncryptionKey(encryptionSecret);
  const campaigns = await store.listAllCampaigns();
  const nowIso = new Date().toISOString();

  let alreadyHealthy = 0;
  let repaired = 0;
  let reissueRequired = 0;
  const items: CampaignTokenAuditItem[] = [];

  for (const { id: campaignId, data: camp } of campaigns) {
    const actions: string[] = [];
    let plainTokenRemoved = false;

    // 1. Check current tokens in `sponsor_tokens`
    const current = await getActiveCampaignTokensWithStore({ store, campaignId, encryptionSecret });
    let hasRecord = Boolean(current.recordToken);
    let hasMerchant = Boolean(current.merchantToken);
    let recordVersion = current.recordMeta?.tokenVersion;
    let merchantVersion = current.merchantMeta?.tokenVersion;

    // 2. Scan historical plain token fields on campaign doc itself (and schedule removal)
    const plainFoundOnCampaign: string[] = [];
    const fieldsToStrip: Record<string, any> = {};
    for (const k of LEGACY_PLAIN_TOKEN_KEYS) {
      if (typeof camp[k] === 'string' && camp[k].trim().length > 0) {
        plainFoundOnCampaign.push(camp[k].trim());
        fieldsToStrip[k] = ''; // replaced safely; Firestore callers can use FieldValue.delete()
      }
    }

    // 3. Scan historical `sponsor_pins.recordToken` and `sponsor_record_tokens` collection
    let pinRecordToken = '';
    let legacyCollectionCandidate: { token: string; active: boolean; createdAt?: string } | null = null;
    if (!hasRecord) {
      const [pinDoc, legacyList] = await Promise.all([
        store.getSponsorPin(campaignId),
        store.listLegacyRecordTokensByCampaign(campaignId)
      ]);
      if (pinDoc?.recordToken && classifyTokenFormat(pinDoc.recordToken).valid) {
        pinRecordToken = pinDoc.recordToken.trim();
      }
      const activeLegacy = legacyList
        .filter((item) => item.active && classifyTokenFormat(item.token).valid)
        .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')))[0];
      if (activeLegacy) {
        legacyCollectionCandidate = activeLegacy;
      }
    }

    const legacyCandidate =
      pinRecordToken ||
      legacyCollectionCandidate?.token ||
      plainFoundOnCampaign.find((t) => classifyTokenFormat(t).valid) ||
      '';

    if (!hasRecord && legacyCandidate) {
      const legacyCheck = await store.getLegacyRecordToken(legacyCandidate);
      const activeFlag = legacyCheck ? legacyCheck.active : true;
      if (activeFlag) {
        if (applyRepairs) {
          const isRecV2 = legacyCandidate.startsWith('rec_');
          const migratedRec = buildTokenRecord({
            rawToken: legacyCandidate,
            type: 'record',
            campaignId,
            encryptionSecret,
            tokenVersion: isRecV2 ? 2 : 1,
            isLegacy: !isRecV2,
            createdBy: `audit_repair:${actor}`,
            active: true,
            createdAt: legacyCheck?.createdAt
          });
          await store.saveToken(migratedRec);
          hasRecord = true;
          recordVersion = migratedRec.tokenVersion;
          if (!hasMerchant && migratedRec.isLegacy) {
            hasMerchant = true;
            merchantVersion = migratedRec.tokenVersion;
          }
        } else {
          hasRecord = true;
          recordVersion = legacyCandidate.startsWith('rec_') ? 2 : 1;
          if (!hasMerchant && !legacyCandidate.startsWith('rec_')) {
            hasMerchant = true;
            merchantVersion = 1;
          }
        }
        actions.push('migrated_legacy_token_preserved');
      }
    }

    // 4. If record exists but only merchant is missing, create dedicated mer_ token if requested
    if (hasRecord && !hasMerchant) {
      if (applyRepairs) {
        const newMer = generateTypedToken('merchant');
        await store.saveToken(
          buildTokenRecord({
            rawToken: newMer,
            type: 'merchant',
            campaignId,
            encryptionSecret,
            tokenVersion: 2,
            isLegacy: false,
            createdBy: `audit_repair:${actor}`,
            createdAt: nowIso
          })
        );
        hasMerchant = true;
        merchantVersion = 2;
      }
      actions.push('created_missing_merchant_token');
    }

    // 5. Strip plain tokens from campaign document if found
    if (plainFoundOnCampaign.length > 0 && applyRepairs) {
      plainTokenRemoved = true;
      actions.push('stripped_plain_token_from_campaign');
    }

    // 6. Classify final state (NEVER silently regenerate a truly lost record link!)
    let finalState: 'healthy' | 'repaired' | 'reissue_required';
    let reason: string | undefined;
    if (!hasRecord || !hasMerchant) {
      finalState = 'reissue_required';
      reissueRequired++;
      reason = current.hasUndecryptable
        ? 'টোকেন ডিক্রিপ্ট করা যায়নি — পুনরায় ইস্যু প্রয়োজন'
        : 'লিংক পুনরায় ইস্যু প্রয়োজন';
      if (applyRepairs) {
        await store.updateCampaign(campaignId, {
          ...fieldsToStrip,
          linksStatus: 'reissue_required',
          linksUpdatedAt: nowIso
        });
      }
    } else if (actions.length > 0) {
      finalState = 'repaired';
      repaired++;
      if (applyRepairs) {
        await store.updateCampaign(campaignId, {
          ...fieldsToStrip,
          linksStatus: 'healthy',
          tokenVersion: merchantVersion === 2 && recordVersion === 2 ? 2 : 1,
          linksUpdatedAt: nowIso
        });
      }
    } else {
      finalState = 'healthy';
      alreadyHealthy++;
      if (applyRepairs && camp.linksStatus !== 'healthy') {
        await store.updateCampaign(campaignId, {
          linksStatus: 'healthy',
          linksUpdatedAt: nowIso
        });
      }
    }

    items.push({
      campaignId,
      businessName: camp.companyName || campaignId,
      status: camp.status || 'unknown',
      linksStatus: finalState,
      recordTokenPresent: hasRecord,
      merchantTokenPresent: hasMerchant,
      recordVersion,
      merchantVersion,
      ...(plainTokenRemoved ? { plainTokenRemovedFromCampaign: true } : {}),
      ...(reason ? { reason } : {}),
      repairedActions: actions
    });
  }

  return {
    totalCampaigns: campaigns.length,
    alreadyHealthy,
    repaired,
    reissueRequired,
    auditedAt: nowIso,
    items
  };
}
