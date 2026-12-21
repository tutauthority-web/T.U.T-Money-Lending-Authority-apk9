import versionMeta from '../../version.json';

export type BumpType = 'PATCH' | 'MINOR' | 'MAJOR';
export type UpdateLevel = 'none' | 'silent' | 'recommended' | 'mandatory';

export interface SingleSourceVersionMeta {
  version: string;
  build: number;
  bumpType: BumpType;
  minSupportedBuild: number;
  whatsNew?: string;
}

export const SEMVER_REGEX = /^\d+\.\d+\.\d+$/;

export function isValidSemVer(version: unknown): version is string {
  return typeof version === 'string' && SEMVER_REGEX.test(version.trim());
}

export function normalizeBumpType(value: unknown, fallback: BumpType = 'PATCH'): BumpType {
  const upper = typeof value === 'string' ? value.trim().toUpperCase() : '';
  if (upper === 'MAJOR' || upper === 'MINOR' || upper === 'PATCH') {
    return upper;
  }
  return fallback;
}

const rawMeta = versionMeta as Partial<SingleSourceVersionMeta>;

export const APP_VERSION: string = isValidSemVer(rawMeta.version)
  ? rawMeta.version.trim()
  : '1.0.0';

export const APP_BUILD: number =
  typeof rawMeta.build === 'number' && Number.isInteger(rawMeta.build) && rawMeta.build >= 0
    ? rawMeta.build
    : 1;

export const APP_BUMP_TYPE: BumpType = normalizeBumpType(rawMeta.bumpType, 'PATCH');

export const MIN_SUPPORTED_BUILD: number =
  typeof rawMeta.minSupportedBuild === 'number' &&
  Number.isInteger(rawMeta.minSupportedBuild) &&
  rawMeta.minSupportedBuild >= 0
    ? rawMeta.minSupportedBuild
    : 0;

export const APP_WHATS_NEW: string =
  typeof rawMeta.whatsNew === 'string' ? rawMeta.whatsNew.trim() : '';

export function formatVersionDisplay(
  version: string = APP_VERSION,
  build: number = APP_BUILD
): string {
  const safeVersion = isValidSemVer(version) ? version.trim() : APP_VERSION;
  const safeBuild =
    typeof build === 'number' && Number.isFinite(build) && build >= 0
      ? Math.trunc(build)
      : APP_BUILD;
  return `Version ${safeVersion} (Build ${safeBuild})`;
}

export const APP_VERSION_DISPLAY: string = formatVersionDisplay(APP_VERSION, APP_BUILD);

export interface AppUpdatePolicy {
  latestVersion: string;
  recommendedVersion: string;
  minimumSupportedVersion: string;
  minimumSupportedBuild?: number;
  changelog: string[];
  maintenanceMessage?: string;
  updatedAt?: string;
  updatedBy?: string;
}

export interface RemoteReleaseMeta {
  version: string;
  build: number;
  bumpType?: BumpType;
  minSupportedBuild?: number;
  whatsNew?: string;
}

/**
 * Compares two SemVer strings (e.g. "1.0.0" vs "1.2.0").
 * Returns -1 if a < b, 0 if a === b, 1 if a > b.
 */
export function compareSemVer(a: string, b: string): -1 | 0 | 1 {
  const pa = (isValidSemVer(a) ? a.trim() : '0.0.0').split('.').map(Number);
  const pb = (isValidSemVer(b) ? b.trim() : '0.0.0').split('.').map(Number);

  for (let i = 0; i < 3; i++) {
    const da = pa[i] || 0;
    const db = pb[i] || 0;
    if (da < db) return -1;
    if (da > db) return 1;
  }
  return 0;
}

export function inferBumpType(fromVersion: string, toVersion: string): BumpType {
  const a = (isValidSemVer(fromVersion) ? fromVersion.trim() : '0.0.0').split('.').map(Number);
  const b = (isValidSemVer(toVersion) ? toVersion.trim() : '0.0.0').split('.').map(Number);
  if ((b[0] || 0) > (a[0] || 0)) return 'MAJOR';
  if ((b[1] || 0) > (a[1] || 0)) return 'MINOR';
  return 'PATCH';
}

export interface UpdateEvaluationResult {
  level: UpdateLevel;
  bumpType: BumpType;
  targetVersion: string;
  targetBuild: number;
  whatsNew?: string;
  changelog: string[];
  maintenanceMessage?: string;
}

export function evaluateUpdatePolicy(
  runningVersion: string,
  runningBuild: number,
  policy: AppUpdatePolicy | null,
  hasWaitingWorker: boolean,
  remoteRelease: RemoteReleaseMeta | null = null
): UpdateEvaluationResult {
  const rawPolicyLatest =
    policy && isValidSemVer(policy.latestVersion) ? policy.latestVersion.trim() : runningVersion;
  // Stale doc guard: never let an older policy (e.g. 1.1.0) override a newer running app (e.g. 1.3.1)
  const latestPolicyVersion =
    compareSemVer(rawPolicyLatest, runningVersion) > 0 ? rawPolicyLatest : runningVersion;
  const rawPolicyRecommended =
    policy && isValidSemVer(policy.recommendedVersion) ? policy.recommendedVersion.trim() : '0.0.0';
  const recommendedPolicyVersion =
    compareSemVer(rawPolicyRecommended, runningVersion) > 0 ? rawPolicyRecommended : '0.0.0';
  const minimumPolicyVersion =
    policy && isValidSemVer(policy.minimumSupportedVersion)
      ? policy.minimumSupportedVersion.trim()
      : '0.0.0';

  const policyChangelog =
    policy && Array.isArray(policy.changelog)
      ? policy.changelog
          .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
          .map((item) => item.trim())
      : [];

  const maintenanceMessage =
    policy && typeof policy.maintenanceMessage === 'string' && policy.maintenanceMessage.trim()
      ? policy.maintenanceMessage.trim()
      : undefined;

  const remoteVersion =
    remoteRelease && isValidSemVer(remoteRelease.version)
      ? remoteRelease.version.trim()
      : runningVersion;
  const remoteBuild =
    remoteRelease && typeof remoteRelease.build === 'number' && Number.isFinite(remoteRelease.build)
      ? Math.trunc(remoteRelease.build)
      : runningBuild;
  const remoteWhatsNew =
    remoteRelease && typeof remoteRelease.whatsNew === 'string' && remoteRelease.whatsNew.trim()
      ? remoteRelease.whatsNew.trim()
      : undefined;

  const hasNewerRemoteBuild = Boolean(remoteRelease && remoteBuild > runningBuild);
  const remoteBump: BumpType = remoteRelease
    ? normalizeBumpType(
        remoteRelease.bumpType,
        hasNewerRemoteBuild ? inferBumpType(runningVersion, remoteVersion) : 'PATCH'
      )
    : 'PATCH';

  const bestTargetVersion =
    hasNewerRemoteBuild && compareSemVer(remoteVersion, latestPolicyVersion) >= 0
      ? remoteVersion
      : compareSemVer(latestPolicyVersion, runningVersion) > 0
      ? latestPolicyVersion
      : compareSemVer(remoteVersion, runningVersion) >= 0
      ? remoteVersion
      : runningVersion;
  const bestTargetBuild = Math.max(runningBuild, remoteBuild);

  const combinedChangelog =
    remoteWhatsNew && !policyChangelog.includes(remoteWhatsNew)
      ? [remoteWhatsNew, ...policyChangelog]
      : policyChangelog;

  // 1. Mandatory update: ONLY if installed build < MIN_SUPPORTED_BUILD (or explicit admin minimumSupportedVersion)
  const effectiveMinBuild = Math.max(
    Number(remoteRelease?.minSupportedBuild || 0),
    Number(policy?.minimumSupportedBuild || 0)
  );
  const belowMinBuild = effectiveMinBuild > 0 && runningBuild < effectiveMinBuild;
  const belowMinSemVer =
    Boolean(policy) &&
    isValidSemVer(minimumPolicyVersion) &&
    compareSemVer(minimumPolicyVersion, '0.0.0') > 0 &&
    compareSemVer(runningVersion, minimumPolicyVersion) < 0;

  if (belowMinBuild || belowMinSemVer) {
    return {
      level: 'mandatory',
      bumpType: 'MAJOR',
      targetVersion:
        compareSemVer(bestTargetVersion, minimumPolicyVersion) >= 0
          ? bestTargetVersion
          : minimumPolicyVersion,
      targetBuild: Math.max(bestTargetBuild, effectiveMinBuild),
      whatsNew: remoteWhatsNew,
      changelog: combinedChangelog,
      maintenanceMessage,
    };
  }

  // 2. Release-linked update behavior via /version.json
  if (hasNewerRemoteBuild) {
    if (remoteBump === 'PATCH') {
      return {
        level: 'silent',
        bumpType: 'PATCH',
        targetVersion: remoteVersion,
        targetBuild: remoteBuild,
        whatsNew: remoteWhatsNew,
        changelog: combinedChangelog,
        maintenanceMessage,
      };
    }

    // MINOR and MAJOR both show a dismissible update prompt once with "what's new"
    return {
      level: 'recommended',
      bumpType: remoteBump,
      targetVersion: remoteVersion,
      targetBuild: remoteBuild,
      whatsNew: remoteWhatsNew,
      changelog: combinedChangelog,
      maintenanceMessage,
    };
  }

  // 3. Optional Firestore recommendedVersion override
  if (
    policy &&
    isValidSemVer(recommendedPolicyVersion) &&
    compareSemVer(runningVersion, recommendedPolicyVersion) < 0
  ) {
    const targetVersion =
      compareSemVer(latestPolicyVersion, recommendedPolicyVersion) >= 0
        ? latestPolicyVersion
        : recommendedPolicyVersion;
    return {
      level: 'recommended',
      bumpType: inferBumpType(runningVersion, targetVersion),
      targetVersion,
      targetBuild: bestTargetBuild,
      whatsNew: remoteWhatsNew,
      changelog: combinedChangelog,
      maintenanceMessage,
    };
  }

  // 4. Waiting Service Worker (PATCH / asset refresh): silent, apply on next launch
  if (hasWaitingWorker || compareSemVer(runningVersion, latestPolicyVersion) < 0) {
    return {
      level: 'silent',
      bumpType: 'PATCH',
      targetVersion:
        compareSemVer(latestPolicyVersion, runningVersion) > 0
          ? latestPolicyVersion
          : runningVersion,
      targetBuild: bestTargetBuild,
      whatsNew: remoteWhatsNew,
      changelog: combinedChangelog,
      maintenanceMessage,
    };
  }

  return {
    level: 'none',
    bumpType: APP_BUMP_TYPE,
    targetVersion: runningVersion,
    targetBuild: runningBuild,
    changelog: [],
  };
}

export const MEMBER_VERSION_REPORT_INTERVAL_MS = 24 * 60 * 60 * 1000; // 24 hours

export type MemberBuildStatus = 'latest' | 'old' | 'unknown';

export interface MemberVersionBadgeInfo {
  status: MemberBuildStatus;
  label: string;
  version: string | null;
  build: number | null;
  displayText: string;
}

export interface MemberVersionSummary {
  latestCount: number;
  oldCount: number;
  unknownCount: number;
  total: number;
}

export function parseSafeTimestampMs(val: unknown): number | null {
  if (val === null || val === undefined || val === '') return null;
  if (typeof val === 'number') {
    return Number.isFinite(val) && val > 0 ? val : null;
  }
  if (typeof val === 'string') {
    const ms = Date.parse(val);
    return Number.isFinite(ms) ? ms : null;
  }
  if (typeof val === 'object') {
    const obj = val as { toMillis?: () => number; toDate?: () => Date; seconds?: number };
    if (typeof obj.toMillis === 'function') {
      const ms = obj.toMillis();
      return Number.isFinite(ms) ? ms : null;
    }
    if (typeof obj.toDate === 'function') {
      const ms = obj.toDate().getTime();
      return Number.isFinite(ms) ? ms : null;
    }
    if (typeof obj.seconds === 'number' && Number.isFinite(obj.seconds)) {
      return obj.seconds * 1000;
    }
  }
  return null;
}

/**
 * Determines whether a member's Firestore record needs an app version update.
 * Updates only when version/build changed or last-seen is missing / older than 24h.
 */
export function shouldReportMemberVersion(
  existing: {
    appVersion?: string | null;
    appBuild?: number | null;
    appLastSeenAt?: unknown;
  } | null | undefined,
  currentVersion: string = APP_VERSION,
  currentBuild: number = APP_BUILD,
  nowMs: number = Date.now(),
  minIntervalMs: number = MEMBER_VERSION_REPORT_INTERVAL_MS
): boolean {
  if (!existing) return true;
  const savedVersion = typeof existing.appVersion === 'string' ? existing.appVersion.trim() : '';
  const savedBuild =
    typeof existing.appBuild === 'number' && Number.isFinite(existing.appBuild)
      ? Math.trunc(existing.appBuild)
      : null;

  if (savedVersion !== currentVersion || savedBuild !== currentBuild) {
    return true;
  }

  const lastSeenMs = parseSafeTimestampMs(existing.appLastSeenAt);
  if (lastSeenMs === null) {
    return true;
  }

  return nowMs - lastSeenMs >= minIntervalMs;
}

/**
 * Classifies a member's reported build against the latest published build.
 */
export function classifyMemberAppBuild(
  memberBuild: unknown,
  memberVersion?: unknown,
  latestBuild: number = APP_BUILD
): MemberVersionBadgeInfo {
  const safeVersion =
    typeof memberVersion === 'string' && isValidSemVer(memberVersion.trim())
      ? memberVersion.trim()
      : null;
  const numericBuild =
    typeof memberBuild === 'number' && Number.isFinite(memberBuild) && memberBuild > 0
      ? Math.trunc(memberBuild)
      : null;

  if (numericBuild === null) {
    return {
      status: 'unknown',
      label: 'Unknown',
      version: safeVersion,
      build: null,
      displayText: safeVersion ? `v${safeVersion}` : 'Not reported',
    };
  }

  const displayText = safeVersion
    ? `v${safeVersion} (Build ${numericBuild})`
    : `Build ${numericBuild}`;

  if (numericBuild >= latestBuild) {
    return {
      status: 'latest',
      label: 'Latest',
      version: safeVersion,
      build: numericBuild,
      displayText,
    };
  }

  return {
    status: 'old',
    label: `Old - Build ${numericBuild}`,
    version: safeVersion,
    build: numericBuild,
    displayText,
  };
}

/**
 * Summarizes member adoption of the latest published build for Admin Overview.
 */
export function summarizeMemberAppVersions(
  members: Array<{ appBuild?: unknown; appVersion?: unknown }>,
  latestBuild: number = APP_BUILD
): MemberVersionSummary {
  let latestCount = 0;
  let oldCount = 0;
  let unknownCount = 0;

  for (const m of members) {
    const info = classifyMemberAppBuild(m?.appBuild, m?.appVersion, latestBuild);
    if (info.status === 'latest') latestCount += 1;
    else if (info.status === 'old') oldCount += 1;
    else unknownCount += 1;
  }

  return {
    latestCount,
    oldCount,
    unknownCount,
    total: members.length,
  };
}

/**
 * Formats a member's last-seen timestamp for compact admin display.
 */
export function formatMemberLastSeen(val: unknown, nowMs: number = Date.now()): string {
  const ms = parseSafeTimestampMs(val);
  if (ms === null) return 'Never';

  const diffMs = Math.max(0, nowMs - ms);
  const diffMin = Math.floor(diffMs / 60_000);
  if (diffMin < 1) return 'Just now';
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHrs = Math.floor(diffMin / 60);
  if (diffHrs < 24) return `${diffHrs}h ago`;
  const diffDays = Math.floor(diffHrs / 24);
  if (diffDays < 7) return `${diffDays}d ago`;

  const date = new Date(ms);
  return date.toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

