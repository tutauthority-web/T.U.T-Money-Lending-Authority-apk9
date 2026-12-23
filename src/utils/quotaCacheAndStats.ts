import {
  collection,
  doc,
  getDoc,
  getDocs,
  increment,
  limit,
  query,
  setDoc,
  type Firestore
} from 'firebase/firestore';

export const SPARK_DAILY_READ_LIMIT = 50_000;
export const QUOTA_WARNING_RATIO = 0.7;
export const QUOTA_WARNING_READS = Math.floor(SPARK_DAILY_READ_LIMIT * QUOTA_WARNING_RATIO); // 35,000

const CONFIG_CACHE_PREFIX = 'tut_cfg_cache_v1_';
const LOCAL_READS_STORAGE_KEY = 'tut_approx_reads_v1';
const LAST_FLUSH_STORAGE_KEY = 'tut_approx_reads_flushed_at_v1';
const FLUSH_MIN_INTERVAL_MS = 15 * 60 * 1000;

export interface DashboardStatsDoc {
  totalUsers: number;
  totalDeposit: number;
  reserveFund: number;
  totalLoanOutstanding: number;
  pendingUsersCount: number;
  pendingTransactionsCount: number;
  activeCampaignsCount: number;
  pendingSponsorAppsCount: number;
  approxDailyReads: number;
  approxDailyReadsDate: string;
  configVersion: number;
  updatedAt: string;
  lastRebuiltAt?: string;
  lastRebuiltBy?: string;
}

export const EMPTY_DASHBOARD_STATS: DashboardStatsDoc = {
  totalUsers: 0,
  totalDeposit: 0,
  reserveFund: 0,
  totalLoanOutstanding: 0,
  pendingUsersCount: 0,
  pendingTransactionsCount: 0,
  activeCampaignsCount: 0,
  pendingSponsorAppsCount: 0,
  approxDailyReads: 0,
  approxDailyReadsDate: '',
  configVersion: 1,
  updatedAt: ''
};

// --- Quota Exhausted Circuit Breaker (prevents retry loops) ---
let quotaExceeded = false;
const quotaListeners = new Set<(exceeded: boolean) => void>();

export function isQuotaExceededError(err: unknown): boolean {
  if (!err) return false;
  const code = String((err as any)?.code || '').toLowerCase();
  const msg = String((err as any)?.message || err || '').toLowerCase();
  return (
    code === 'resource-exhausted' ||
    code.includes('resource_exhausted') ||
    msg.includes('resource_exhausted') ||
    msg.includes('resource-exhausted') ||
    msg.includes('quota exceeded')
  );
}

export function isQuotaCurrentlyExceeded(): boolean {
  return quotaExceeded;
}

export function triggerQuotaExceeded(err?: unknown): void {
  if (quotaExceeded) return;
  quotaExceeded = true;
  if (err) {
    console.warn('[QuotaGuard] RESOURCE_EXHAUSTED detected; halting retries and showing maintenance screen.');
  }
  quotaListeners.forEach((cb) => {
    try {
      cb(true);
    } catch {
      // ignore listener errors
    }
  });
}

export function subscribeQuotaExceeded(cb: (exceeded: boolean) => void): () => void {
  quotaListeners.add(cb);
  if (quotaExceeded) cb(true);
  return () => {
    quotaListeners.delete(cb);
  };
}

// --- Static Config localStorage Cache (version + TTL checked) ---
interface CachedEntry<T> {
  version: string | number;
  savedAt: number;
  data: T;
}

export function getCachedConfig<T>(
  key: string,
  expectedVersion?: string | number | null,
  maxAgeMs = 30 * 60 * 1000
): T | null {
  try {
    const raw = localStorage.getItem(`${CONFIG_CACHE_PREFIX}${key}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CachedEntry<T>;
    if (!parsed || typeof parsed.savedAt !== 'number') return null;
    if (Date.now() - parsed.savedAt > maxAgeMs) return null;
    if (
      expectedVersion !== undefined &&
      expectedVersion !== null &&
      String(parsed.version) !== String(expectedVersion)
    ) {
      return null;
    }
    return parsed.data;
  } catch {
    return null;
  }
}

export function setCachedConfig<T>(
  key: string,
  version: string | number,
  data: T
): void {
  try {
    const entry: CachedEntry<T> = {
      version,
      savedAt: Date.now(),
      data
    };
    localStorage.setItem(`${CONFIG_CACHE_PREFIX}${key}`, JSON.stringify(entry));
  } catch {
    // ignore quota errors
  }
}

export function clearCachedConfig(key: string): void {
  try {
    localStorage.removeItem(`${CONFIG_CACHE_PREFIX}${key}`);
  } catch {
    // ignore
  }
}

// --- Approximate Daily Read Counter (Spark resets midnight Pacific) ---
export function getPacificDateKey(now = new Date()): string {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Los_Angeles',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit'
    }).format(now);
  } catch {
    return now.toISOString().slice(0, 10);
  }
}

interface LocalReadState {
  date: string;
  pendingFlush: number;
  sessionTotal: number;
}

function loadLocalReadState(): LocalReadState {
  const today = getPacificDateKey();
  try {
    const raw = localStorage.getItem(LOCAL_READS_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as LocalReadState;
      if (parsed && parsed.date === today) {
        return {
          date: today,
          pendingFlush: Math.max(0, Number(parsed.pendingFlush) || 0),
          sessionTotal: Math.max(0, Number(parsed.sessionTotal) || 0)
        };
      }
    }
  } catch {
    // ignore
  }
  return { date: today, pendingFlush: 0, sessionTotal: 0 };
}

function saveLocalReadState(state: LocalReadState): void {
  try {
    localStorage.setItem(LOCAL_READS_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // ignore
  }
}

export function recordApproxReads(count: number): void {
  if (!Number.isFinite(count) || count <= 0) return;
  const st = loadLocalReadState();
  st.pendingFlush += Math.round(count);
  st.sessionTotal += Math.round(count);
  saveLocalReadState(st);
}

export function getLocalApproxDailyReads(): number {
  return loadLocalReadState().sessionTotal;
}

/**
 * Flushes local approximate read count into system_stats/dashboard at most once every 15 minutes
 * (or immediately when force === true during manual Admin refresh).
 * Only call from an authenticated Admin session so security rules allow the write.
 */
export async function flushApproxReadsToStatsDoc(
  db: Firestore,
  force = false
): Promise<void> {
  if (quotaExceeded) return;
  const st = loadLocalReadState();
  if (st.pendingFlush <= 0) return;

  try {
    const lastFlush = Number(localStorage.getItem(LAST_FLUSH_STORAGE_KEY) || '0');
    if (!force && Date.now() - lastFlush < FLUSH_MIN_INTERVAL_MS) return;

    const toFlush = st.pendingFlush;
    const statsRef = doc(db, 'system_stats', 'dashboard');
    const snap = await getDoc(statsRef);
    const sameDay = snap.exists() && snap.data()?.approxDailyReadsDate === st.date;

    await setDoc(
      statsRef,
      {
        approxDailyReads: sameDay ? increment(toFlush) : toFlush,
        approxDailyReadsDate: st.date,
        updatedAt: new Date().toISOString()
      },
      { merge: true }
    );

    st.pendingFlush = 0;
    saveLocalReadState(st);
    localStorage.setItem(LAST_FLUSH_STORAGE_KEY, String(Date.now()));
  } catch (err) {
    if (isQuotaExceededError(err)) triggerQuotaExceeded(err);
  }
}

// --- Aggregate Stats Document Helpers ---
export function getDashboardStatsRef(db: Firestore) {
  return doc(db, 'system_stats', 'dashboard');
}

export async function loadDashboardStatsDoc(db: Firestore): Promise<DashboardStatsDoc> {
  if (quotaExceeded) return { ...EMPTY_DASHBOARD_STATS };
  try {
    const snap = await getDoc(getDashboardStatsRef(db));
    recordApproxReads(1);
    if (!snap.exists()) {
      return {
        ...EMPTY_DASHBOARD_STATS,
        approxDailyReads: getLocalApproxDailyReads(),
        approxDailyReadsDate: getPacificDateKey()
      };
    }
    const d = snap.data() as Partial<DashboardStatsDoc>;
    const today = getPacificDateKey();
    const serverDate = String(d.approxDailyReadsDate || '');
    const serverReads = serverDate === today ? Number(d.approxDailyReads || 0) : 0;
    return {
      totalUsers: Number(d.totalUsers || 0),
      totalDeposit: Number(d.totalDeposit || 0),
      reserveFund: Number(d.reserveFund || 0),
      totalLoanOutstanding: Number(d.totalLoanOutstanding || 0),
      pendingUsersCount: Number(d.pendingUsersCount || 0),
      pendingTransactionsCount: Number(d.pendingTransactionsCount || 0),
      activeCampaignsCount: Number(d.activeCampaignsCount || 0),
      pendingSponsorAppsCount: Number(d.pendingSponsorAppsCount || 0),
      approxDailyReads: Math.max(serverReads, getLocalApproxDailyReads()),
      approxDailyReadsDate: today,
      configVersion: Number(d.configVersion || 1),
      updatedAt: String(d.updatedAt || ''),
      lastRebuiltAt: typeof d.lastRebuiltAt === 'string' ? d.lastRebuiltAt : undefined,
      lastRebuiltBy: typeof d.lastRebuiltBy === 'string' ? d.lastRebuiltBy : undefined
    };
  } catch (err) {
    if (isQuotaExceededError(err)) triggerQuotaExceeded(err);
    return { ...EMPTY_DASHBOARD_STATS };
  }
}

export interface DashboardStatsDelta {
  totalUsers?: number;
  totalDeposit?: number;
  reserveFund?: number;
  totalLoanOutstanding?: number;
  pendingUsersCount?: number;
  pendingTransactionsCount?: number;
  activeCampaignsCount?: number;
  pendingSponsorAppsCount?: number;
  bumpConfigVersion?: boolean;
}

/**
 * Updates system_stats/dashboard using atomic Firestore increment() deltas.
 * Use strictly inside/alongside real money or admin approval actions — never on read.
 */
export async function applyDashboardStatsDelta(
  db: Firestore,
  delta: DashboardStatsDelta
): Promise<void> {
  if (quotaExceeded) return;
  const patch: Record<string, any> = {
    updatedAt: new Date().toISOString()
  };
  if (delta.totalUsers) patch.totalUsers = increment(delta.totalUsers);
  if (delta.totalDeposit) patch.totalDeposit = increment(delta.totalDeposit);
  if (delta.reserveFund) patch.reserveFund = increment(delta.reserveFund);
  if (delta.totalLoanOutstanding) patch.totalLoanOutstanding = increment(delta.totalLoanOutstanding);
  if (delta.pendingUsersCount) patch.pendingUsersCount = increment(delta.pendingUsersCount);
  if (delta.pendingTransactionsCount) patch.pendingTransactionsCount = increment(delta.pendingTransactionsCount);
  if (delta.activeCampaignsCount) patch.activeCampaignsCount = increment(delta.activeCampaignsCount);
  if (delta.pendingSponsorAppsCount) patch.pendingSponsorAppsCount = increment(delta.pendingSponsorAppsCount);
  if (delta.bumpConfigVersion) patch.configVersion = increment(1);

  try {
    await setDoc(getDashboardStatsRef(db), patch, { merge: true });
  } catch (err) {
    if (isQuotaExceededError(err)) triggerQuotaExceeded(err);
  }
}

/**
 * Manual-only Admin action to recompute system_stats/dashboard from Firestore collections.
 * Never called automatically on mount or page load.
 */
export async function rebuildDashboardStats(
  db: Firestore,
  actorEmail: string
): Promise<DashboardStatsDoc> {
  if (quotaExceeded) {
    throw new Error('Quota exceeded — rebuild paused.');
  }

  const [usersSnap, pendingTxSnap, campaignsSnap, sponsorAppsSnap, fundsSnap] = await Promise.all([
    getDocs(query(collection(db, 'users'), limit(500))),
    getDocs(query(collection(db, 'transactions'), limit(500))),
    getDocs(query(collection(db, 'sponsorships'), limit(100))),
    getDocs(query(collection(db, 'sponsorship_applications'), limit(200))),
    getDoc(doc(db, 'system_controls', 'funds'))
  ]);

  const readCost =
    usersSnap.size + pendingTxSnap.size + campaignsSnap.size + sponsorAppsSnap.size + 1;
  recordApproxReads(readCost);

  let totalUsers = 0;
  let totalDeposit = 0;
  let totalLoanOutstanding = 0;
  let pendingUsersCount = 0;

  usersSnap.forEach((d) => {
    const u = d.data() as Record<string, any>;
    totalUsers += 1;
    totalDeposit += Math.max(0, Number(u.totalDeposit) || 0);
    totalLoanOutstanding += Math.max(0, Number(u.remainingDebt) || 0);
    if (String(u.status || '').toLowerCase() === 'pending') {
      pendingUsersCount += 1;
    }
  });

  let pendingTransactionsCount = 0;
  pendingTxSnap.forEach((d) => {
    const tx = d.data() as Record<string, any>;
    if (String(tx.status || '').toLowerCase() === 'pending') {
      pendingTransactionsCount += 1;
    }
  });

  const legacyIds = new Set(['sp-apex', 'sp-tusher', 'sp-bicon', 'config_seeded']);
  let activeCampaignsCount = 0;
  campaignsSnap.forEach((d) => {
    if (legacyIds.has(d.id)) return;
    const c = d.data() as Record<string, any>;
    if (String(c.status || '').toLowerCase() === 'active') {
      activeCampaignsCount += 1;
    }
  });

  let pendingSponsorAppsCount = 0;
  sponsorAppsSnap.forEach((d) => {
    const a = d.data() as Record<string, any>;
    if (String(a.status || '').toLowerCase() === 'pending') {
      pendingSponsorAppsCount += 1;
    }
  });

  const reserveFund = fundsSnap.exists() ? Number(fundsSnap.data()?.personalFund || 0) : 0;
  const nowIso = new Date().toISOString();
  const today = getPacificDateKey();

  const rebuilt: DashboardStatsDoc = {
    totalUsers,
    totalDeposit: Math.round(totalDeposit * 100) / 100,
    reserveFund: Math.round(reserveFund * 100) / 100,
    totalLoanOutstanding: Math.round(totalLoanOutstanding * 100) / 100,
    pendingUsersCount,
    pendingTransactionsCount,
    activeCampaignsCount,
    pendingSponsorAppsCount,
    approxDailyReads: getLocalApproxDailyReads(),
    approxDailyReadsDate: today,
    configVersion: Date.now(),
    updatedAt: nowIso,
    lastRebuiltAt: nowIso,
    lastRebuiltBy: actorEmail
  };

  await setDoc(getDashboardStatsRef(db), rebuilt, { merge: true });
  return rebuilt;
}
