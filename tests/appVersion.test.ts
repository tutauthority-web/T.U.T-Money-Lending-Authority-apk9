import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  APP_BUILD,
  APP_VERSION,
  APP_VERSION_DISPLAY,
  MEMBER_VERSION_REPORT_INTERVAL_MS,
  classifyMemberAppBuild,
  compareSemVer,
  evaluateUpdatePolicy,
  formatMemberLastSeen,
  formatVersionDisplay,
  shouldReportMemberVersion,
  summarizeMemberAppVersions,
} from '../src/config/appVersion';

function run() {
  // 1. Single Source of Truth matches /version.json and package.json
  const versionJson = JSON.parse(
    fs.readFileSync(path.resolve('version.json'), 'utf8')
  ) as { version: string; build: number; bumpType: string; minSupportedBuild: number };
  const pkgJson = JSON.parse(
    fs.readFileSync(path.resolve('package.json'), 'utf8')
  ) as { version: string };

  assert.equal(APP_VERSION, versionJson.version, 'APP_VERSION must match /version.json');
  assert.equal(APP_BUILD, versionJson.build, 'APP_BUILD must match /version.json');
  assert.equal(pkgJson.version, versionJson.version, 'package.json version must stay synced with /version.json');
  assert.equal(
    APP_VERSION_DISPLAY,
    `Version ${versionJson.version} (Build ${versionJson.build})`,
    'APP_VERSION_DISPLAY must follow Version X.Y.Z (Build N) format'
  );
  assert.equal(formatVersionDisplay('1.3.0', 7), 'Version 1.3.0 (Build 7)');

  // Verify no stale hardcoded version in AdminMoreMenuModal backup export
  const moreMenu = fs.readFileSync(
    path.resolve('src/components/admin/AdminMoreMenuModal.tsx'),
    'utf8'
  );
  assert.ok(!moreMenu.includes("'4.2.0'"), 'Hardcoded 4.2.0 must be removed from AdminMoreMenuModal');

  // Verify standing rule files exist
  assert.ok(fs.existsSync(path.resolve('AGENTS.md')), 'AGENTS.md must exist');
  assert.ok(fs.existsSync(path.resolve('VERSIONING.md')), 'VERSIONING.md must exist');

  // 2. Member version tracking write throttle
  const now = Date.parse('2026-12-20T12:00:00.000Z');
  assert.equal(shouldReportMemberVersion(null, '1.3.0', 7, now), true, 'Missing profile should report');
  assert.equal(shouldReportMemberVersion({}, '1.3.0', 7, now), true, 'Unreported profile should report');
  assert.equal(
    shouldReportMemberVersion(
      { appVersion: '1.2.1', appBuild: 6, appLastSeenAt: new Date(now - 60_000).toISOString() },
      '1.3.0',
      7,
      now
    ),
    true,
    'Changed version/build must report immediately'
  );
  assert.equal(
    shouldReportMemberVersion(
      { appVersion: '1.3.0', appBuild: 7, appLastSeenAt: new Date(now - 60 * 60_000).toISOString() },
      '1.3.0',
      7,
      now
    ),
    false,
    'Same version/build within 24h must NOT write again'
  );
  assert.equal(
    shouldReportMemberVersion(
      {
        appVersion: '1.3.0',
        appBuild: 7,
        appLastSeenAt: new Date(now - MEMBER_VERSION_REPORT_INTERVAL_MS - 1000).toISOString(),
      },
      '1.3.0',
      7,
      now
    ),
    true,
    'Same version/build older than 24h must refresh appLastSeenAt'
  );

  // 3. Admin badge classification
  const latestBadge = classifyMemberAppBuild(7, '1.3.0', 7);
  assert.equal(latestBadge.status, 'latest');
  assert.equal(latestBadge.label, 'Latest');
  assert.equal(latestBadge.displayText, 'v1.3.0 (Build 7)');

  const aheadBadge = classifyMemberAppBuild(8, '1.3.1', 7);
  assert.equal(aheadBadge.status, 'latest');
  assert.equal(aheadBadge.label, 'Latest');

  const oldBadge = classifyMemberAppBuild(6, '1.2.1', 7);
  assert.equal(oldBadge.status, 'old');
  assert.equal(oldBadge.label, 'Old - Build 6');
  assert.equal(oldBadge.displayText, 'v1.2.1 (Build 6)');

  const unknownBadge = classifyMemberAppBuild(null, null, 7);
  assert.equal(unknownBadge.status, 'unknown');
  assert.equal(unknownBadge.label, 'Unknown');

  const zeroBadge = classifyMemberAppBuild(0, undefined, 7);
  assert.equal(zeroBadge.status, 'unknown');
  assert.equal(zeroBadge.label, 'Unknown');

  // 4. Admin overview summary
  const summary = summarizeMemberAppVersions(
    [
      { appBuild: 7, appVersion: '1.3.0' },
      { appBuild: 7, appVersion: '1.3.0' },
      { appBuild: 6, appVersion: '1.2.1' },
      { appBuild: 4, appVersion: '1.1.1' },
      {},
    ],
    7
  );
  assert.deepEqual(summary, { latestCount: 2, oldCount: 2, unknownCount: 1, total: 5 });

  // 5. Last seen formatting
  assert.equal(formatMemberLastSeen(null, now), 'Never');
  assert.equal(formatMemberLastSeen(new Date(now - 20_000).toISOString(), now), 'Just now');
  assert.equal(formatMemberLastSeen(new Date(now - 15 * 60_000).toISOString(), now), '15m ago');
  assert.equal(formatMemberLastSeen(new Date(now - 3 * 3600_000).toISOString(), now), '3h ago');
  assert.equal(formatMemberLastSeen(new Date(now - 2 * 86_400_000).toISOString(), now), '2d ago');

  // 6. SemVer & update evaluation
  assert.equal(compareSemVer('1.2.1', '1.3.0'), -1);
  assert.equal(compareSemVer('1.3.0', '1.3.0'), 0);
  assert.equal(compareSemVer('2.0.0', '1.9.9'), 1);

  const upToDate = evaluateUpdatePolicy('1.3.0', 7, null, false, {
    version: '1.3.0',
    build: 7,
    bumpType: 'MINOR',
    minSupportedBuild: 0,
  });
  assert.equal(upToDate.level, 'none');

  const patchUpdate = evaluateUpdatePolicy('1.3.0', 7, null, false, {
    version: '1.3.1',
    build: 8,
    bumpType: 'PATCH',
    minSupportedBuild: 0,
  });
  assert.equal(patchUpdate.level, 'silent');
  assert.equal(patchUpdate.targetBuild, 8);

  const minorUpdate = evaluateUpdatePolicy('1.3.0', 7, null, false, {
    version: '1.4.0',
    build: 9,
    bumpType: 'MINOR',
    minSupportedBuild: 0,
  });
  assert.equal(minorUpdate.level, 'recommended');
  assert.equal(minorUpdate.targetBuild, 9);

  const mandatoryUpdate = evaluateUpdatePolicy('1.3.0', 7, null, false, {
    version: '2.0.0',
    build: 10,
    bumpType: 'MAJOR',
    minSupportedBuild: 9,
  });
  assert.equal(mandatoryUpdate.level, 'mandatory');

  // 7. Stale doc guard: old 1.1.0 policy must never override running 1.3.1 app
  const stalePolicyResult = evaluateUpdatePolicy(
    '1.3.1',
    8,
    {
      latestVersion: '1.1.0',
      recommendedVersion: '1.1.0',
      minimumSupportedVersion: '1.0.0',
      minimumSupportedBuild: 0,
      changelog: ['Old note'],
    },
    false,
    { version: '1.3.1', build: 8, bumpType: 'PATCH', minSupportedBuild: 0 }
  );
  assert.equal(stalePolicyResult.level, 'none', 'Stale 1.1.0 policy must not trigger downgrade/update');
  assert.equal(stalePolicyResult.targetVersion, '1.3.1', 'targetVersion must remain running 1.3.1');
  assert.equal(stalePolicyResult.targetBuild, 8, 'targetBuild must remain running 8');

  // 8. Verify firestore.rules allows minimumSupportedBuild in isValidAppUpdatePolicy
  const rulesText = fs.readFileSync(path.resolve('firestore.rules'), 'utf8');
  const policyRuleMatch = rulesText.match(/function isValidAppUpdatePolicy\(data\)[\s\S]*?\n\s*}/);
  assert.ok(policyRuleMatch, 'isValidAppUpdatePolicy must exist in firestore.rules');
  assert.ok(
    policyRuleMatch[0].includes("'minimumSupportedBuild'"),
    'isValidAppUpdatePolicy must allow minimumSupportedBuild in hasOnly whitelist'
  );

  // 9. Verify AdminSettingsView save/read-back/toast/auto-sync wiring
  const settingsText = fs.readFileSync(
    path.resolve('src/components/admin/AdminSettingsView.tsx'),
    'utf8'
  );
  assert.ok(settingsText.includes('getDocFromServer'), 'AdminSettingsView must verify writes with getDocFromServer');
  assert.ok(
    settingsText.includes('আপডেট নীতি সংরক্ষিত হয়েছে'),
    'AdminSettingsView must show Bengali success toast only after confirmed save'
  );
  assert.ok(settingsText.includes('z-[120]'), 'Toast must render above modal overlay');

  // 10. Simulate save/reload/reset flow logic for Min Supported 1.2.0 / Build 6 -> 0
  const savedPolicyRound1 = {
    latestVersion: APP_VERSION,
    recommendedVersion: APP_VERSION,
    minimumSupportedVersion: '1.2.0',
    minimumSupportedBuild: 6,
    changelog: [],
  };
  const evalWithMinBuild6ForOldBuild5 = evaluateUpdatePolicy(
    '1.1.0',
    5,
    savedPolicyRound1,
    false,
    { version: APP_VERSION, build: APP_BUILD, bumpType: 'PATCH', minSupportedBuild: 0 }
  );
  assert.equal(evalWithMinBuild6ForOldBuild5.level, 'mandatory', 'Build 5 < MIN_SUPPORTED_BUILD 6 must be mandatory');

  const evalWithMinBuild6ForRunningBuild8 = evaluateUpdatePolicy(
    APP_VERSION,
    APP_BUILD,
    savedPolicyRound1,
    false,
    { version: APP_VERSION, build: APP_BUILD, bumpType: 'PATCH', minSupportedBuild: 0 }
  );
  assert.equal(evalWithMinBuild6ForRunningBuild8.level, 'none', 'Running build 8 >= 6 must not be mandatory');

  const savedPolicyReset0 = { ...savedPolicyRound1, minimumSupportedBuild: 0 };
  const evalWithReset0 = evaluateUpdatePolicy(
    '1.1.0',
    5,
    savedPolicyReset0,
    false,
    { version: APP_VERSION, build: APP_BUILD, bumpType: 'PATCH', minSupportedBuild: 0 }
  );
  assert.equal(evalWithReset0.level, 'mandatory', '1.1.0 < minimumSupportedVersion 1.2.0 still enforces semver');

  const evalWithReset0SameSemver = evaluateUpdatePolicy(
    '1.2.0',
    5,
    savedPolicyReset0,
    false,
    { version: APP_VERSION, build: APP_BUILD, bumpType: 'PATCH', minSupportedBuild: 0 }
  );
  assert.notEqual(evalWithReset0SameSemver.level, 'mandatory', 'MIN_SUPPORTED_BUILD 0 must disable build-based mandatory lock');

  console.log('ALL_APP_VERSION_TESTS_PASSED', {
    version: APP_VERSION,
    build: APP_BUILD,
    display: APP_VERSION_DISPLAY,
  });
}

run();
