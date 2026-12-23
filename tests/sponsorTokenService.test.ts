import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  auditAndRepairWithStore,
  decryptToken,
  encryptToken,
  ensureTokensForCampaignWithStore,
  generateTypedToken,
  getInMemoryRecentTokenFailures,
  hashToken,
  reissueTokensForCampaignWithStore,
  testCampaignLinksWithStore,
  validateAndResolveTokenEncryptionKey,
  validateTokenAgainstStore,
  type SponsorTokenFailureLog,
  type SponsorTokenRecord,
  type TokenStoreAdapter
} from '../server/sponsorTokenService';
import type { LiveSponsoredCampaign, SponsorPinDoc } from '../src/types/sponsorship';

const TEST_SECRET = 'tut-unit-test-encryption-secret-32bytes-min-ok';

function createMemoryStore(options?: {
  campaigns?: Array<{ id: string; data: LiveSponsoredCampaign & Record<string, any> }>;
  legacyTokens?: Array<{ token: string; campaignId: string; active: boolean; createdAt?: string; createdBy?: string }>;
  pins?: Array<SponsorPinDoc>;
  throwOnRead?: boolean;
}) {
  const tokens = new Map<string, SponsorTokenRecord>();
  const campaigns = new Map<string, LiveSponsoredCampaign & Record<string, any>>();
  const legacyRecordTokens = new Map<
    string,
    { token: string; campaignId: string; active: boolean; createdAt?: string; createdBy?: string; revokedAt?: string }
  >();
  const pins = new Map<string, SponsorPinDoc>();
  const failures: SponsorTokenFailureLog[] = [];

  for (const c of options?.campaigns || []) {
    campaigns.set(c.id, { ...c.data });
  }
  for (const lt of options?.legacyTokens || []) {
    legacyRecordTokens.set(lt.token, { ...lt });
  }
  for (const p of options?.pins || []) {
    pins.set(p.campaignId, { ...p });
  }

  let throwOnRead = Boolean(options?.throwOnRead);

  const store: TokenStoreAdapter = {
    async getTokenByHash(h) {
      if (throwOnRead) throw new Error('Simulated Firestore read outage');
      return tokens.get(h) || null;
    },
    async listTokensByCampaign(campaignId) {
      if (throwOnRead) throw new Error('Simulated Firestore read outage');
      return [...tokens.values()].filter((t) => t.campaignId === campaignId);
    },
    async saveToken(record) {
      tokens.set(record.tokenHash, { ...record });
    },
    async updateToken(h, patch) {
      const existing = tokens.get(h);
      if (existing) tokens.set(h, { ...existing, ...patch });
    },
    async getLegacyRecordToken(rawToken) {
      if (throwOnRead) throw new Error('Simulated Firestore read outage');
      return legacyRecordTokens.get(rawToken) || null;
    },
    async listLegacyRecordTokensByCampaign(campaignId) {
      if (throwOnRead) throw new Error('Simulated Firestore read outage');
      return [...legacyRecordTokens.values()].filter((t) => t.campaignId === campaignId);
    },
    async getSponsorPin(campaignId) {
      if (throwOnRead) throw new Error('Simulated Firestore read outage');
      return pins.get(campaignId) || null;
    },
    async getCampaign(campaignId) {
      if (throwOnRead) throw new Error('Simulated Firestore read outage');
      return campaigns.get(campaignId) || null;
    },
    async listAllCampaigns() {
      if (throwOnRead) throw new Error('Simulated Firestore read outage');
      return [...campaigns.entries()].map(([id, data]) => ({ id, data: { ...data } }));
    },
    async updateCampaign(campaignId, patch) {
      const existing = campaigns.get(campaignId) || ({} as any);
      campaigns.set(campaignId, { ...existing, ...patch });
    },
    async logFailure(entry) {
      failures.push({ ...entry });
    },
    async listRecentFailures(limitCount = 50) {
      return [...failures].slice(-limitCount).reverse();
    }
  };

  return {
    store,
    tokens,
    campaigns,
    legacyRecordTokens,
    pins,
    failures,
    setThrowOnRead(val: boolean) {
      throwOnRead = val;
    }
  };
}

function makeCampaign(id: string, overrides?: Partial<LiveSponsoredCampaign> & Record<string, any>) {
  return {
    id,
    data: {
      id,
      companyName: `Test Biz ${id}`,
      dealValue: 29,
      campaignType: 'Community Sponsor' as const,
      promotionText: '15% OFF on Halal Meals',
      status: 'active' as const,
      impressions: 0,
      clicks: 0,
      startDate: '2026-12-01',
      endDate: '2027-01-31',
      isSponsored: true,
      ...overrides
    } as LiveSponsoredCampaign & Record<string, any>
  };
}

async function runTests() {
  let passed = 0;
  const check = async (name: string, fn: () => Promise<void> | void) => {
    await fn();
    passed++;
    console.log(`PASS: ${name}`);
  };

  // 1. Token format, entropy, encryption at rest, no plain tokens on campaign doc
  await check('Synthetic new campaign creates typed 32-byte URL-safe encrypted v2 tokens & passes all 3 logged-out link checks', async () => {
    const camp = makeCampaign('sp-new-1');
    const mem = createMemoryStore({ campaigns: [camp] });

    const ensured = await ensureTokensForCampaignWithStore({
      store: mem.store,
      campaignId: 'sp-new-1',
      encryptionSecret: TEST_SECRET,
      createdBy: 'admin@test'
    });

    assert.ok(ensured.recordToken.startsWith('rec_'), 'recordToken must have rec_ prefix');
    assert.ok(ensured.merchantToken.startsWith('mer_'), 'merchantToken must have mer_ prefix');
    assert.ok(ensured.recordToken.length >= 47, 'recordToken must carry >= 32 random bytes base64url');
    assert.ok(ensured.merchantToken.length >= 47, 'merchantToken must carry >= 32 random bytes base64url');
    assert.match(ensured.recordToken, /^[A-Za-z0-9_-]+$/);
    assert.match(ensured.merchantToken, /^[A-Za-z0-9_-]+$/);

    // Storage guarantees: hashed doc key, encrypted payload (not plaintext), tokenVersion = 2, createdAt present
    const recHash = hashToken(ensured.recordToken);
    const storedRec = mem.tokens.get(recHash);
    assert.ok(storedRec, 'record token must be stored under its SHA-256 hash');
    assert.equal(storedRec.tokenVersion, 2);
    assert.equal(storedRec.isLegacy, false);
    assert.ok(storedRec.createdAt);
    assert.notEqual(storedRec.tokenEncrypted, ensured.recordToken, 'token must be encrypted at rest');
    assert.equal(decryptToken(storedRec.tokenEncrypted, TEST_SECRET), ensured.recordToken);

    // Campaign doc must NOT contain plain tokens
    const savedCamp = mem.campaigns.get('sp-new-1')!;
    assert.equal(savedCamp.recordToken, undefined);
    assert.equal(savedCamp.merchantToken, undefined);
    assert.equal(savedCamp.linksStatus, 'healthy');

    // All 3 links pass validation logged-out
    const report = await testCampaignLinksWithStore({
      store: mem.store,
      campaignId: 'sp-new-1',
      encryptionSecret: TEST_SECRET,
      todayDateKey: '2026-12-22'
    });
    assert.equal(report.ok, true);
    assert.equal(report.links.record.ok, true);
    assert.equal(report.links.merchant.ok, true);
    assert.equal(report.links.verify.ok, true);
  });

  // 2. Legacy pre-update campaign migration preserves already-issued links and strips plain token fields
  await check('Legacy campaign migrates without breaking issued link and strips plain token fields from campaign doc', async () => {
    const legacyTok = 'legacyOldIssuedToken1234567890abcdEF';
    const camp = makeCampaign('sp-legacy-1', { recordToken: legacyTok });
    const mem = createMemoryStore({
      campaigns: [camp],
      legacyTokens: [
        { token: legacyTok, campaignId: 'sp-legacy-1', active: true, createdAt: '2026-11-01T00:00:00Z' }
      ],
      pins: [
        {
          campaignId: 'sp-legacy-1',
          businessName: 'Old Sponsor',
          pin: '1234',
          pinHash: 'dummyhash',
          recordToken: legacyTok,
          createdAt: '2026-11-01T00:00:00Z'
        }
      ]
    });

    const audit = await auditAndRepairWithStore({
      store: mem.store,
      encryptionSecret: TEST_SECRET,
      actor: 'admin@test',
      applyRepairs: true
    });
    assert.equal(audit.totalCampaigns, 1);
    assert.equal(audit.repaired, 1);
    assert.equal(audit.reissueRequired, 0);
    assert.equal(audit.items[0].plainTokenRemovedFromCampaign, true);

    // Plain token stripped from campaign doc
    assert.equal(mem.campaigns.get('sp-legacy-1')!.recordToken, '');

    // Original issued link STILL opens BOTH record and merchant logged-out
    const recVal = await validateTokenAgainstStore({
      store: mem.store,
      rawToken: legacyTok,
      expectedType: 'record',
      endpoint: '/api/sponsorship/record/:token',
      encryptionSecret: TEST_SECRET,
      todayDateKey: '2026-12-22'
    });
    assert.equal(recVal.ok, true);
    if (recVal.ok) assert.equal(recVal.matchedBy, 'legacy_token');

    const merVal = await validateTokenAgainstStore({
      store: mem.store,
      rawToken: legacyTok,
      expectedType: 'merchant',
      endpoint: '/api/merchant/context/:token',
      encryptionSecret: TEST_SECRET,
      todayDateKey: '2026-12-22'
    });
    assert.equal(merVal.ok, true);
    if (merVal.ok) assert.equal(merVal.matchedBy, 'legacy_token');
  });

  // 3. Truly lost campaign is flagged reissue_required (never silently regenerated)
  await check('Campaign with no recoverable token is flagged reissue_required and never silently regenerated', async () => {
    const camp = makeCampaign('sp-lost-1');
    const mem = createMemoryStore({ campaigns: [camp] });

    const audit = await auditAndRepairWithStore({
      store: mem.store,
      encryptionSecret: TEST_SECRET,
      actor: 'admin@test',
      applyRepairs: true
    });
    assert.equal(audit.reissueRequired, 1);
    assert.equal(mem.tokens.size, 0, 'Audit must NEVER silently create new tokens for a lost record link');
    assert.equal(mem.campaigns.get('sp-lost-1')!.linksStatus, 'reissue_required');

    // Explicit Admin reissue creates working tokens
    const reissued = await reissueTokensForCampaignWithStore({
      store: mem.store,
      campaignId: 'sp-lost-1',
      encryptionSecret: TEST_SECRET,
      actor: 'admin@test',
      which: 'both'
    });
    assert.ok(reissued.recordToken.startsWith('rec_'));
    assert.ok(reissued.merchantToken.startsWith('mer_'));
    assert.equal(mem.campaigns.get('sp-lost-1')!.linksStatus, 'healthy');
  });

  // 4. Distinct error codes: INVALID_FORMAT, NOT_FOUND, WRONG_TYPE, EXPIRED (archive), REVOKED, SERVER_ERROR
  await check('Distinct error responses for invalid format, not found, wrong type, expired archive, revoked, and server outage', async () => {
    const camp = makeCampaign('sp-err-1', { startDate: '2026-01-01', endDate: '2026-01-07' });
    const mem = createMemoryStore({ campaigns: [camp] });
    const ensured = await ensureTokensForCampaignWithStore({
      store: mem.store,
      campaignId: 'sp-err-1',
      encryptionSecret: TEST_SECRET,
      createdBy: 'admin@test'
    });

    // INVALID_FORMAT
    const badFmt = await validateTokenAgainstStore({
      store: mem.store,
      rawToken: 'bad!$',
      expectedType: 'record',
      endpoint: 'test',
      encryptionSecret: TEST_SECRET
    });
    assert.equal(badFmt.ok, false);
    if (!badFmt.ok) assert.equal(badFmt.errorCode, 'INVALID_FORMAT');

    // NOT_FOUND
    const fakeRec = generateTypedToken('record');
    const missing = await validateTokenAgainstStore({
      store: mem.store,
      rawToken: fakeRec,
      expectedType: 'record',
      endpoint: 'test',
      encryptionSecret: TEST_SECRET
    });
    assert.equal(missing.ok, false);
    if (!missing.ok) {
      assert.equal(missing.status, 404);
      assert.equal(missing.errorCode, 'NOT_FOUND');
    }

    // WRONG_TYPE (merchant token on record endpoint & vice versa)
    const wrong1 = await validateTokenAgainstStore({
      store: mem.store,
      rawToken: ensured.merchantToken,
      expectedType: 'record',
      endpoint: 'test',
      encryptionSecret: TEST_SECRET
    });
    assert.equal(wrong1.ok, false);
    if (!wrong1.ok) {
      assert.equal(wrong1.status, 400);
      assert.equal(wrong1.errorCode, 'WRONG_TYPE');
    }

    const wrong2 = await validateTokenAgainstStore({
      store: mem.store,
      rawToken: ensured.recordToken,
      expectedType: 'merchant',
      endpoint: 'test',
      encryptionSecret: TEST_SECRET
    });
    assert.equal(wrong2.ok, false);
    if (!wrong2.ok) {
      assert.equal(wrong2.status, 400);
      assert.equal(wrong2.errorCode, 'WRONG_TYPE');
    }

    // EXPIRED campaign still opens record in archive mode
    const expiredRec = await validateTokenAgainstStore({
      store: mem.store,
      rawToken: ensured.recordToken,
      expectedType: 'record',
      endpoint: 'test',
      encryptionSecret: TEST_SECRET,
      todayDateKey: '2026-12-22'
    });
    assert.equal(expiredRec.ok, true);
    if (expiredRec.ok) assert.equal(expiredRec.isExpired, true);

    // REVOKED after reissue
    const rotated = await reissueTokensForCampaignWithStore({
      store: mem.store,
      campaignId: 'sp-err-1',
      encryptionSecret: TEST_SECRET,
      actor: 'admin@test',
      which: 'record'
    });
    assert.equal(rotated.revokedCount, 1);

    const revoked = await validateTokenAgainstStore({
      store: mem.store,
      rawToken: ensured.recordToken,
      expectedType: 'record',
      endpoint: 'test',
      encryptionSecret: TEST_SECRET
    });
    assert.equal(revoked.ok, false);
    if (!revoked.ok) {
      assert.equal(revoked.status, 410);
      assert.equal(revoked.errorCode, 'REVOKED');
    }

    // SERVER_ERROR must NEVER masquerade as NOT_FOUND / invalid link
    mem.setThrowOnRead(true);
    const outage = await validateTokenAgainstStore({
      store: mem.store,
      rawToken: rotated.recordToken,
      expectedType: 'record',
      endpoint: 'test',
      encryptionSecret: TEST_SECRET
    });
    assert.equal(outage.ok, false);
    if (!outage.ok) {
      assert.equal(outage.status, 503);
      assert.equal(outage.errorCode, 'SERVER_ERROR');
    }

    // Zero Firestore writes during token validation (read-only guarantee)
    assert.equal(mem.failures.length, 0, 'Token validation must perform ZERO Firestore failure-log writes');

    // In-memory failure ring buffer records redacted previews only (NEVER contains any full raw token)
    const memFailures = getInMemoryRecentTokenFailures(50);
    assert.ok(memFailures.length >= 5, 'Failures must be recorded in memory');
    for (const f of memFailures) {
      assert.ok(f.tokenPreview.length <= 12, 'tokenPreview must be truncated');
      assert.ok(!f.tokenPreview.includes(ensured.recordToken));
      assert.ok(!f.tokenPreview.includes(ensured.merchantToken));
      assert.ok(!f.tokenPreview.includes(fakeRec));
      assert.ok(!f.tokenPreview.includes(rotated.recordToken));
    }
  });

  // 5. Read-only validation for historical sponsor_record_tokens before audit runs (migration happens only in Admin Repair)
  await check('Historical sponsor_record_tokens link works immediately logged-out with ZERO Firestore writes before batch repair', async () => {
    const histTok = 'historicalPreAuditToken9876543210xyZ';
    const camp = makeCampaign('sp-hist-1');
    const mem = createMemoryStore({
      campaigns: [camp],
      legacyTokens: [{ token: histTok, campaignId: 'sp-hist-1', active: true }]
    });

    const res = await validateTokenAgainstStore({
      store: mem.store,
      rawToken: histTok,
      expectedType: 'record',
      endpoint: '/api/sponsorship/record/:token',
      encryptionSecret: TEST_SECRET,
      todayDateKey: '2026-12-22'
    });
    assert.equal(res.ok, true);
    if (res.ok) assert.equal(res.matchedBy, 'legacy_token');
    assert.equal(mem.tokens.size, 0, 'Read-time validation must NOT write to sponsor_tokens');

    // Explicit Admin Repair migrates it permanently
    const audit = await auditAndRepairWithStore({
      store: mem.store,
      encryptionSecret: TEST_SECRET,
      actor: 'admin@test',
      applyRepairs: true
    });
    assert.equal(audit.repaired, 1);
    assert.ok(mem.tokens.has(hashToken(histTok)), 'Admin Repair must migrate legacy token into sponsor_tokens');
  });

  // 6. Encryption key format flexibility (SHA-256) & loud failure on missing/short key
  await check('Accepts hex, base64, and passphrase keys of 32+ chars via SHA-256 and fails loudly when missing or too short', () => {
    const sampleToken = generateTypedToken('record');
    const validKeys = [
      '0123456789abcdef0123456789abcdef', // 32-char hex
      'YWJjZGVmZ2hpamtsbW5vcHFyc3R1dnd4eXoxMjM0NTY=', // base64
      'my super secret passphrase with spaces & বাংলা!' // UTF-8 passphrase 32+ chars
    ];
    for (const k of validKeys) {
      assert.equal(validateAndResolveTokenEncryptionKey(k), k.trim());
      const enc = encryptToken(sampleToken, k);
      assert.equal(decryptToken(enc, k), sampleToken);
    }

    assert.throws(() => validateAndResolveTokenEncryptionKey(''), /TUT_TOKEN_ENCRYPTION_KEY is missing/);
    assert.throws(() => validateAndResolveTokenEncryptionKey('   '), /TUT_TOKEN_ENCRYPTION_KEY is missing/);
    assert.throws(() => validateAndResolveTokenEncryptionKey(undefined), /TUT_TOKEN_ENCRYPTION_KEY is missing/);
    assert.throws(() => validateAndResolveTokenEncryptionKey('short-key-123'), /at least 32 characters/);
    assert.throws(() => encryptToken(sampleToken, 'short-key'), /at least 32 characters/);

    // Verify sponsorshipRoutes has NO silent temporary randomBytes fallback for token encryption key
    const routesSrc = fs.readFileSync(path.join(process.cwd(), 'server/sponsorshipRoutes.ts'), 'utf8');
    assert.ok(!routesSrc.includes('crypto.randomBytes'), 'sponsorshipRoutes must never silently generate a temporary encryption key');
    assert.ok(routesSrc.includes('FATAL STARTUP ERROR'), 'Production startup must fail loudly when TUT_TOKEN_ENCRYPTION_KEY is missing');
  });

  console.log(`\nALL ${passed} SPONSOR TOKEN SERVICE REGRESSION TESTS PASSED.`);
}

runTests().catch((err) => {
  console.error('SPONSOR TOKEN SERVICE TEST FAILED:', err);
  process.exit(1);
});
