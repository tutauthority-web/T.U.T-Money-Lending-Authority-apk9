import { doc, updateDoc } from 'firebase/firestore';
import { db } from '../firebase';
import {
  APP_BUILD,
  APP_VERSION,
  shouldReportMemberVersion,
} from '../config/appVersion';

interface CachedVersionReport {
  appVersion: string;
  appBuild: number;
  appLastSeenAt: string;
}

const STORAGE_PREFIX = 'tut_member_ver_report_';
const inFlightUids = new Set<string>();

function readCachedReport(uid: string): CachedVersionReport | null {
  try {
    const raw = localStorage.getItem(`${STORAGE_PREFIX}${uid}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<CachedVersionReport>;
    if (
      typeof parsed.appVersion === 'string' &&
      typeof parsed.appBuild === 'number' &&
      typeof parsed.appLastSeenAt === 'string'
    ) {
      return parsed as CachedVersionReport;
    }
    return null;
  } catch {
    return null;
  }
}

function writeCachedReport(uid: string, report: CachedVersionReport): void {
  try {
    localStorage.setItem(`${STORAGE_PREFIX}${uid}`, JSON.stringify(report));
  } catch {
    // ignore storage errors
  }
}

/**
 * Silently saves the member's running app version, build, and last-seen timestamp
 * to Firestore ONLY when the version/build changed or >24 hours have passed.
 * Never shows any UI or blocks app usage on error.
 */
export async function reportMemberAppVersionIfNeeded(
  uid: string,
  existingProfile?: {
    appVersion?: string | null;
    appBuild?: number | null;
    appLastSeenAt?: unknown;
  } | null
): Promise<boolean> {
  if (!uid || typeof window === 'undefined') return false;
  if (typeof navigator !== 'undefined' && !navigator.onLine) return false;
  if (inFlightUids.has(uid)) return false;

  const nowMs = Date.now();
  const cached = readCachedReport(uid);

  const needsWriteByProfile = shouldReportMemberVersion(
    existingProfile,
    APP_VERSION,
    APP_BUILD,
    nowMs
  );
  const needsWriteByCache = shouldReportMemberVersion(
    cached,
    APP_VERSION,
    APP_BUILD,
    nowMs
  );

  // If either the live profile OR our local cache confirms we already reported
  // this exact version/build within the last 24h, skip Firestore write.
  if (!needsWriteByProfile || !needsWriteByCache) {
    return false;
  }

  inFlightUids.add(uid);
  const nowIso = new Date(nowMs).toISOString();

  try {
    await updateDoc(doc(db, 'users', uid), {
      appVersion: APP_VERSION,
      appBuild: APP_BUILD,
      appLastSeenAt: nowIso,
    });
    writeCachedReport(uid, {
      appVersion: APP_VERSION,
      appBuild: APP_BUILD,
      appLastSeenAt: nowIso,
    });
    return true;
  } catch {
    // Silent failure: never bother the member or break navigation
    return false;
  } finally {
    inFlightUids.delete(uid);
  }
}
