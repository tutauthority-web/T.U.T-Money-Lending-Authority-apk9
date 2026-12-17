declare const __APP_VERSION__: string | undefined;

export const APP_VERSION: string =
  typeof __APP_VERSION__ === 'string' && /^\d+\.\d+\.\d+$/.test(__APP_VERSION__.trim())
    ? __APP_VERSION__.trim()
    : '1.0.0';

export type UpdateLevel = 'none' | 'silent' | 'recommended' | 'mandatory';

export interface AppUpdatePolicy {
  latestVersion: string;
  recommendedVersion: string;
  minimumSupportedVersion: string;
  changelog: string[];
  maintenanceMessage?: string;
  updatedAt?: string;
  updatedBy?: string;
}

export const SEMVER_REGEX = /^\d+\.\d+\.\d+$/;

export function isValidSemVer(version: unknown): version is string {
  return typeof version === 'string' && SEMVER_REGEX.test(version.trim());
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

export interface UpdateEvaluationResult {
  level: UpdateLevel;
  targetVersion: string;
  changelog: string[];
  maintenanceMessage?: string;
}

export function evaluateUpdatePolicy(
  runningVersion: string,
  policy: AppUpdatePolicy | null,
  hasWaitingWorker: boolean
): UpdateEvaluationResult {
  // Fail open if policy is unavailable or malformed:
  // only perform silent background update when a new service worker is waiting.
  if (!policy) {
    return {
      level: hasWaitingWorker ? 'silent' : 'none',
      targetVersion: runningVersion,
      changelog: [],
    };
  }

  const latest = isValidSemVer(policy.latestVersion) ? policy.latestVersion.trim() : runningVersion;
  const recommended = isValidSemVer(policy.recommendedVersion)
    ? policy.recommendedVersion.trim()
    : '0.0.0';
  const minimum = isValidSemVer(policy.minimumSupportedVersion)
    ? policy.minimumSupportedVersion.trim()
    : '0.0.0';

  const changelog = Array.isArray(policy.changelog)
    ? policy.changelog
        .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
        .map((item) => item.trim())
    : [];

  const maintenanceMessage =
    typeof policy.maintenanceMessage === 'string' && policy.maintenanceMessage.trim()
      ? policy.maintenanceMessage.trim()
      : undefined;

  if (isValidSemVer(minimum) && compareSemVer(runningVersion, minimum) < 0) {
    const targetVersion =
      compareSemVer(latest, minimum) >= 0 ? latest : minimum;
    return {
      level: 'mandatory',
      targetVersion,
      changelog,
      maintenanceMessage,
    };
  }

  if (isValidSemVer(recommended) && compareSemVer(runningVersion, recommended) < 0) {
    const targetVersion =
      compareSemVer(latest, recommended) >= 0 ? latest : recommended;
    return {
      level: 'recommended',
      targetVersion,
      changelog,
      maintenanceMessage,
    };
  }

  if (hasWaitingWorker || (isValidSemVer(latest) && compareSemVer(runningVersion, latest) < 0)) {
    return {
      level: 'silent',
      targetVersion: compareSemVer(latest, runningVersion) > 0 ? latest : runningVersion,
      changelog,
      maintenanceMessage,
    };
  }

  return {
    level: 'none',
    targetVersion: runningVersion,
    changelog: [],
  };
}
