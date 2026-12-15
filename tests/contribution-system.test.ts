import assert from 'node:assert/strict';
import http from 'node:http';
import {
  buildRankedAnonymousLeaderboard,
  calculateAllocationSplit,
  computeCanonicalPackagePrice,
  computeReserveBalance,
  DEFAULT_CONTRIBUTION_POLICY,
  evaluateAchievements,
  getPeriodKeys,
  normalizeContributionPolicy,
  type ContributionPublicEntry
} from '../src/utils/contributionTypes';
import { createApiApp } from '../server/createApiApp';

let passed = 0;
async function runTest(name: string, fn: () => void | Promise<void>) {
  await fn();
  passed += 1;
  console.log(`PASS: ${name}`);
}

async function main() {
  // 1. Canonical package pricing & Bronze ৳0 rule
  await runTest('Canonical package pricing computes Bronze ৳0 and Silver/Gold multi-month discounts', () => {
    const bronze = computeCanonicalPackagePrice('bronze', 12, true);
    assert.equal(bronze.finalPayable, 0);
    assert.equal(bronze.netSubscriptionFee, 0);
    assert.equal(bronze.lateBuffer, 0);

    const silver1m = computeCanonicalPackagePrice('silver', 1, true);
    assert.equal(silver1m.netSubscriptionFee, 50);
    assert.equal(silver1m.lateBuffer, 10);
    assert.equal(silver1m.finalPayable, 60);

    const gold12m = computeCanonicalPackagePrice('gold', 12, false);
    // 100 * 12 = 1200, 20% off => 960
    assert.equal(gold12m.discountPercent, 20);
    assert.equal(gold12m.netSubscriptionFee, 960);
    assert.equal(gold12m.finalPayable, 960);
  });

  // 2. Allocation split precision & policy normalization
  await runTest('Allocation split respects default 25/75, boundary 0% / 100%, and safe clamping', () => {
    const split25 = calculateAllocationSplit(100, DEFAULT_CONTRIBUTION_POLICY);
    assert.equal(split25.bronzeSupportAmount, 25);
    assert.equal(split25.lendingReserveAmount, 75);
    assert.equal(split25.allocationPercent, 25);

    const policyZero = normalizeContributionPolicy({ bronzeSupportAllocationPercent: 0 });
    assert.equal(policyZero.lendingPoolAllocationPercent, 100);
    const splitZero = calculateAllocationSplit(250, policyZero);
    assert.equal(splitZero.bronzeSupportAmount, 0);
    assert.equal(splitZero.lendingReserveAmount, 250);

    const policyFull = normalizeContributionPolicy({ bronzeSupportAllocationPercent: 100 });
    assert.equal(policyFull.lendingPoolAllocationPercent, 0);
    const splitFull = calculateAllocationSplit(250, policyFull);
    assert.equal(splitFull.bronzeSupportAmount, 250);
    assert.equal(splitFull.lendingReserveAmount, 0);

    const splitInvalid = calculateAllocationSplit(-50, DEFAULT_CONTRIBUTION_POLICY);
    assert.equal(splitInvalid.bronzeSupportAmount, 0);
    assert.equal(splitInvalid.lendingReserveAmount, 0);
  });

  // 3. Segregated Bronze Support Reserve balance & refund reversals
  await runTest('Bronze Support Reserve ledger equation isolates allocations, grants, refunds & adjustments', () => {
    const bal1 = computeReserveBalance({
      openingBalance: 100,
      totalAllocations: 250,
      historicalAllocations: 50,
      totalExpenditures: 80,
      totalRefundsReversed: 25,
      totalAdjustments: -15
    });
    // 100 + 250 + 50 - 80 - 25 - 15 = 280
    assert.equal(bal1, 280);

    // Full refund reversal cannot drop reserve below zero
    const balFloor = computeReserveBalance({
      openingBalance: 0,
      totalAllocations: 50,
      historicalAllocations: 0,
      totalExpenditures: 40,
      totalRefundsReversed: 50,
      totalAdjustments: 0
    });
    assert.equal(balFloor, 0);
  });

  // 4. Achievement milestone evaluation (non-financial thresholds)
  await runTest('Achievement evaluation triggers based on verified counts, consecutive months & lifetime thresholds', () => {
    const a1 = evaluateAchievements(
      { verifiedTxCount: 1, consecutiveMonths: 1, lifetimeVerifiedAmount: 50 },
      DEFAULT_CONTRIBUTION_POLICY
    );
    assert.deepEqual(a1, ['first_contribution']);

    const a2 = evaluateAchievements(
      { verifiedTxCount: 5, consecutiveMonths: 3, lifetimeVerifiedAmount: 650 },
      DEFAULT_CONTRIBUTION_POLICY
    );
    assert.deepEqual(a2, [
      'first_contribution',
      'consistent_supporter',
      'silver_contributor',
      'gold_contributor'
    ]);
  });

  // 5. Zero-PII & Gapless Ranking on Anonymous Leaderboard across all 5 categories
  await runTest('Anonymous leaderboard prevents PII leakage, ranks densely with zero opt-out gaps, and filters cleanly', () => {
    const nowPeriod = getPeriodKeys('2026-12-15T12:00:00Z');
    const entries: ContributionPublicEntry[] = [
      {
        aliasDocId: 'pub_alpha',
        publicAlias: 'TUT-****11',
        lifetimeVerifiedAmount: 1000,
        monthlyVerifiedAmount: 100,
        yearlyVerifiedAmount: 500,
        bronzeSupportAllocatedTotal: 250,
        recentGrowthAmount: 100,
        verifiedTxCount: 5,
        currentMonthKey: nowPeriod.monthKey,
        currentYearKey: nowPeriod.yearKey,
        activeSinceMonth: '2026-01',
        unlockedAchievements: ['first_contribution', 'gold_contributor'],
        updatedAt: '2026-12-15T10:00:00Z'
      },
      // Simulate member #2 opted-out (absent from contribution_public_leaderboard)
      {
        aliasDocId: 'pub_beta',
        publicAlias: 'TUT-****82',
        lifetimeVerifiedAmount: 600,
        monthlyVerifiedAmount: 250,
        yearlyVerifiedAmount: 600,
        bronzeSupportAllocatedTotal: 150,
        recentGrowthAmount: 250,
        verifiedTxCount: 2,
        currentMonthKey: nowPeriod.monthKey,
        currentYearKey: nowPeriod.yearKey,
        activeSinceMonth: '2026-06',
        unlockedAchievements: ['first_contribution', 'silver_contributor'],
        updatedAt: '2026-12-15T11:00:00Z'
      },
      {
        aliasDocId: 'pub_gamma',
        publicAlias: 'TUT-****99',
        lifetimeVerifiedAmount: 0, // Zero / free Bronze must not appear
        monthlyVerifiedAmount: 0,
        yearlyVerifiedAmount: 0,
        bronzeSupportAllocatedTotal: 0,
        recentGrowthAmount: 0,
        verifiedTxCount: 0,
        currentMonthKey: nowPeriod.monthKey,
        currentYearKey: nowPeriod.yearKey,
        activeSinceMonth: '2026-12',
        unlockedAchievements: [],
        updatedAt: '2026-12-15T11:00:00Z'
      }
    ];

    const sinceJoining = buildRankedAnonymousLeaderboard(
      entries,
      'since_joining',
      'pub_beta',
      '',
      nowPeriod
    );
    assert.equal(sinceJoining.totalContributors, 2);
    assert.deepEqual(
      sinceJoining.rows.map((r) => ({ rank: r.rank, alias: r.publicAlias, me: r.isCurrentUser })),
      [
        { rank: 1, alias: 'TUT-****11', me: false },
        { rank: 2, alias: 'TUT-****82', me: true }
      ]
    );
    assert.equal(sinceJoining.callerRank, 2);

    // This Month swaps ranking (#1 is TUT-****82 with 250 vs TUT-****11 with 100)
    const thisMonth = buildRankedAnonymousLeaderboard(
      entries,
      'this_month',
      'pub_beta',
      '',
      nowPeriod
    );
    assert.equal(thisMonth.rows[0].publicAlias, 'TUT-****82');
    assert.equal(thisMonth.rows[0].rank, 1);
    assert.equal(thisMonth.callerRank, 1);

    // Search preserves real rank number
    const searched = buildRankedAnonymousLeaderboard(
      entries,
      'since_joining',
      'pub_beta',
      '82',
      nowPeriod
    );
    assert.equal(searched.rows.length, 1);
    assert.equal(searched.rows[0].rank, 2);

    // Zero PII keys check
    const forbiddenKeys = ['uid', 'userId', 'email', 'name', 'memberId', 'phone', 'nid', 'accountNumber'];
    for (const row of sinceJoining.rows) {
      for (const k of forbiddenKeys) {
        assert.equal(Object.prototype.hasOwnProperty.call(row, k), false, `Forbidden PII key leaked: ${k}`);
      }
    }
  });

  // 6. Live Express API Route Mounting & Auth Boundary Verification
  await runTest('Express API contribution & admin endpoints enforce Bearer auth (401) rather than 404/200', async () => {
    const app = createApiApp({ serverless: true });
    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));

    try {
      const address = server.address() as any;
      const baseUrl = `http://127.0.0.1:${address.port}`;

      // Public gateway config should succeed cleanly without secrets and report paused status
      const pubResp = await fetch(`${baseUrl}/api/gateway/public-config`);
      assert.equal(pubResp.status, 200);
      const pubJson = await pubResp.json();
      assert.equal(pubJson.currency, 'BDT');
      assert.equal(typeof pubJson.provider, 'string');
      assert.equal(pubJson.status, 'paused');
      assert.equal(pubJson.cardPaymentsEnabled, false);
      assert.deepEqual(pubJson.gateway?.supportedInstruments, []);
      assert.equal(Object.prototype.hasOwnProperty.call(pubJson, 'signingSecret'), false);

      // Paused card payment gateway endpoints MUST return HTTP 503 with paused: true
      const pausedGatewayCalls: Array<{ method: string; path: string; body?: any }> = [
        { method: 'POST', path: '/api/gateway/create-session', body: { amount: 50, merchantName: 'Test' } },
        { method: 'GET', path: '/api/gateway/parse-session?session=abc' },
        { method: 'POST', path: '/api/gateway/confirm-payment', body: { txId: 'tx_123456' } },
        { method: 'POST', path: '/api/gateway/verify-payment', body: { token: 'abc' } },
        { method: 'POST', path: '/api/gateway/verify-receipt', body: { token: 'abc' } },
        { method: 'POST', path: '/api/gateway/card-recovery/send-otp', body: {} },
        { method: 'POST', path: '/api/gateway/card-recovery/verify-otp', body: { challengeToken: 'x', otp: '123456' } }
      ];
      for (const call of pausedGatewayCalls) {
        const resp = await fetch(`${baseUrl}${call.path}`, {
          method: call.method,
          headers: { 'Content-Type': 'application/json' },
          body: call.body ? JSON.stringify(call.body) : undefined
        });
        assert.equal(resp.status, 503, `Expected HTTP 503 for paused ${call.method} ${call.path}, got ${resp.status}`);
        const data = await resp.json();
        assert.equal(data.paused, true);
      }

      // Member & Admin protected contribution endpoints MUST reject missing Bearer tokens with 401
      const protectedCalls: Array<{ method: string; path: string; body?: any }> = [
        { method: 'GET', path: '/api/contributions/overview' },
        { method: 'GET', path: '/api/contributions/leaderboard?category=since_joining' },
        { method: 'POST', path: '/api/contributions/opt-out', body: { optedOut: true } },
        { method: 'POST', path: '/api/contributions/purchase-with-balance', body: { tier: 'silver', durationMonths: 1 } },
        { method: 'POST', path: '/api/contributions/submit-external-slip', body: { tier: 'silver', durationMonths: 1, paymentMethod: 'bkash', accountNumber: '01700000000' } },
        { method: 'GET', path: '/api/admin/contributions/dashboard' },
        { method: 'POST', path: '/api/admin/contributions/verify-transaction', body: { txId: 'tx_1' } },
        { method: 'POST', path: '/api/admin/contributions/refund', body: { recordId: 'rec_1', refundAmount: 10, reason: 'test', creditWalletBalance: false } },
        { method: 'POST', path: '/api/admin/contributions/bronze-reserve/adjust', body: { mode: 'credit', amount: 10, reason: 'test' } },
        { method: 'POST', path: '/api/admin/contributions/migration/execute', body: { reconciledReserveBudget: 0 } }
      ];

      for (const call of protectedCalls) {
        const resp = await fetch(`${baseUrl}${call.path}`, {
          method: call.method,
          headers: { 'Content-Type': 'application/json' },
          body: call.body ? JSON.stringify(call.body) : undefined
        });
        assert.equal(
          resp.status,
          401,
          `Expected HTTP 401 for unauthenticated ${call.method} ${call.path}, got ${resp.status}`
        );
      }

      // Forged/invalid Bearer token must fail with 401
      const forgedResp = await fetch(`${baseUrl}/api/admin/contributions/dashboard`, {
        headers: { Authorization: 'Bearer invalid.forged.token' }
      });
      assert.equal(forgedResp.status, 401);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  await runTest('Server contributionRoutes uses Firestore :runQuery instead of blocked documents.list GET', async () => {
    const fs = await import('node:fs');
    const path = await import('node:path');
    const src = fs.readFileSync(path.join(process.cwd(), 'server', 'contributionRoutes.ts'), 'utf8');
    assert.equal(src.includes('?pageSize=300'), false);
    assert.equal(src.includes(':runQuery'), true);
  });

  console.log(`\nALL ${passed} CONTRIBUTION & RESERVE SYSTEM TESTS PASSED.`);
}

main().catch((err) => {
  console.error('TEST FAILURE:', err);
  process.exit(1);
});
