export type NotificationChannel = 'in_app' | 'push' | 'email';
export type NotificationRecipientRole = 'admin' | 'member' | 'system';
export type NotificationAuditStatus =
  | 'sent'
  | 'skipped-duplicate'
  | 'skipped-self'
  | 'skipped-cooldown'
  | 'failed';

export interface NotificationTargetRoute {
  url: string;
  tag: string;
  requireInteraction: boolean;
  adminSection?: 'requests' | 'request_detail' | 'active_debts' | 'notifications' | 'reports' | 'savings';
  requestId?: string;
}

export interface NotificationAuditEntry {
  eventId: string;
  eventType: string;
  recipientRole: NotificationRecipientRole;
  channel: NotificationChannel;
  status: NotificationAuditStatus;
  reason?: string;
  timestamp: number;
}

export interface DueReminderCheckInput {
  memberId: string;
  loanId?: string | null;
  amount?: number | null;
  status?: string | null;
  lastReminderSent?: string | null;
  lastReminderAmount?: number | null;
  lastReminderStatus?: string | null;
  todayStr?: string;
}

export interface DueReminderDecision {
  allowed: boolean;
  reason?: 'same-day-duplicate';
  amountChanged?: boolean;
  statusChanged?: boolean;
}

const IDEMPOTENCY_STORAGE_KEY = 'tut_notif_idempotency_v1';
const DUE_LEDGER_STORAGE_KEY = 'tut_due_reminder_ledger_v1';
const DEFAULT_IDEMPOTENCY_TTL_MS = 24 * 60 * 60 * 1000;
const MAX_IDEMPOTENCY_ENTRIES = 400;
const MAX_AUDIT_ENTRIES = 200;

const SENSITIVE_KEY_PATTERN =
  /(token|password|secret|vapid|endpoint|p256dh|auth|private|credential|apikey|authorization|cookie)/i;

const KNOWN_ADMIN_EMAILS = new Set([
  'tahsinullahtusher999@gmail.com',
  'tahsinullahtusher@gmail.com',
  'admin@tut.org',
]);

export const ADMIN_PRIMARY_UID = 'qLF3AOrlPaX4Jv43zy2uOOKeq952';

export function getTodayDateKey(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function isKnownAdminIdentity(uid?: string | null, email?: string | null): boolean {
  if (uid && uid.trim() === ADMIN_PRIMARY_UID) return true;
  if (uid && uid.trim().toLowerCase() === 'admin') return true;
  const cleanEmail = (email || '').toLowerCase().trim();
  return Boolean(cleanEmail && KNOWN_ADMIN_EMAILS.has(cleanEmail));
}

function stableHash(input: string): string {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(36);
}

export function buildNotificationEventId(
  eventType: string,
  payload?: {
    eventId?: string;
    loanId?: string;
    user?: { uid?: string; email?: string; memberId?: string };
    tx?: {
      id?: string;
      memoId?: string;
      transactionId?: string;
      type?: string;
      amount?: number;
      estimatedRepaymentDate?: string;
    };
    wallet?: { provider?: string; mobileNumber?: string };
    customNotes?: string;
  },
  nowMs: number = Date.now()
): string {
  if (payload?.eventId && payload.eventId.trim()) {
    return payload.eventId.trim().slice(0, 120);
  }

  const cleanType = (eventType || 'notification').trim().toLowerCase();
  const recipientKey = (
    payload?.user?.uid ||
    payload?.user?.email?.toLowerCase().trim() ||
    payload?.user?.memberId ||
    'system'
  ).trim();

  if (
    cleanType === 'debt_warning' ||
    cleanType === 'manual_due_reminder' ||
    cleanType === 'auto_due_reminder' ||
    cleanType === 'savings_installment_due' ||
    cleanType === 'savings_grace_day'
  ) {
    const dayKey = getTodayDateKey(new Date(nowMs));
    const loanKey = (payload?.loanId || payload?.tx?.id || payload?.tx?.memoId || 'acct').trim();
    const amt = Number(payload?.tx?.amount ?? 0);
    const dueStatus = (payload?.customNotes || payload?.tx?.estimatedRepaymentDate || 'due').trim();
    return `${cleanType}:${recipientKey}:${loanKey}:${dayKey}:${amt}:${stableHash(dueStatus)}`;
  }

  const txKey = (
    payload?.tx?.id ||
    payload?.tx?.memoId ||
    payload?.tx?.transactionId ||
    ''
  ).trim();

  if (txKey) {
    return `${cleanType}:tx:${txKey}`;
  }

  if (payload?.wallet?.mobileNumber) {
    return `${cleanType}:wallet:${recipientKey}:${payload.wallet.provider || 'mobile'}:${payload.wallet.mobileNumber}`;
  }

  // Fallback deterministic bucket (15s window prevents double-click / double-render bursts)
  const bucket = Math.floor(nowMs / 15_000);
  const sig = stableHash(
    `${cleanType}|${recipientKey}|${payload?.tx?.type || ''}|${payload?.tx?.amount ?? ''}|${payload?.customNotes || ''}`
  );
  return `${cleanType}:${recipientKey}:${bucket}:${sig}`;
}

export class NotificationIdempotencyRegistry {
  private entries = new Map<string, number>();
  private storageKey: string | null;

  constructor(storageKey: string | null = IDEMPOTENCY_STORAGE_KEY) {
    this.storageKey = storageKey;
    this.hydrate();
  }

  private canUseStorage(): boolean {
    return Boolean(this.storageKey && typeof localStorage !== 'undefined');
  }

  private hydrate(): void {
    if (!this.canUseStorage()) return;
    try {
      const raw = localStorage.getItem(this.storageKey!);
      if (!raw) return;
      const parsed = JSON.parse(raw) as Record<string, number>;
      const now = Date.now();
      for (const [k, exp] of Object.entries(parsed)) {
        if (typeof exp === 'number' && exp > now) {
          this.entries.set(k, exp);
        }
      }
    } catch {
      // ignore corrupted storage
    }
  }

  private persist(): void {
    if (!this.canUseStorage()) return;
    try {
      const now = Date.now();
      const obj: Record<string, number> = {};
      for (const [k, exp] of this.entries.entries()) {
        if (exp > now) obj[k] = exp;
      }
      localStorage.setItem(this.storageKey!, JSON.stringify(obj));
    } catch {
      // ignore quota failures
    }
  }

  private prune(now: number): void {
    for (const [k, exp] of this.entries.entries()) {
      if (exp <= now) {
        this.entries.delete(k);
      }
    }
    while (this.entries.size > MAX_IDEMPOTENCY_ENTRIES) {
      const oldestKey = this.entries.keys().next().value;
      if (!oldestKey) break;
      this.entries.delete(oldestKey);
    }
  }

  public makeKey(eventId: string, recipientId: string, channel: NotificationChannel): string {
    return `${eventId.trim()}::${(recipientId || 'system').toLowerCase().trim()}::${channel}`;
  }

  public has(eventId: string, recipientId: string, channel: NotificationChannel, now = Date.now()): boolean {
    if (!eventId || !recipientId) return false;
    const key = this.makeKey(eventId, recipientId, channel);
    const exp = this.entries.get(key);
    if (typeof exp === 'number' && exp > now) {
      return true;
    }
    if (typeof exp === 'number') {
      this.entries.delete(key);
    }
    return false;
  }

  public tryAcquire(
    eventId: string,
    recipientId: string,
    channel: NotificationChannel,
    ttlMs: number = DEFAULT_IDEMPOTENCY_TTL_MS,
    now: number = Date.now()
  ): boolean {
    if (!eventId || !recipientId) return true;
    this.prune(now);
    const key = this.makeKey(eventId, recipientId, channel);
    const existingExp = this.entries.get(key);
    if (typeof existingExp === 'number' && existingExp > now) {
      return false;
    }
    this.entries.set(key, now + ttlMs);
    this.prune(now);
    this.persist();
    return true;
  }

  public release(eventId: string, recipientId: string, channel: NotificationChannel): void {
    const key = this.makeKey(eventId, recipientId, channel);
    this.entries.delete(key);
    this.persist();
  }

  public clear(): void {
    this.entries.clear();
    if (this.canUseStorage()) {
      try {
        localStorage.removeItem(this.storageKey!);
      } catch {
        // ignore
      }
    }
  }
}

export const notificationIdempotency = new NotificationIdempotencyRegistry(IDEMPOTENCY_STORAGE_KEY);

interface DueReminderRecord {
  date: string;
  amount: number;
  status: string;
  updatedAt: number;
}

const memoryDueLedger = new Map<string, DueReminderRecord>();

function readDueLedger(): Record<string, DueReminderRecord> {
  if (typeof localStorage !== 'undefined') {
    try {
      const raw = localStorage.getItem(DUE_LEDGER_STORAGE_KEY);
      if (raw) {
        return JSON.parse(raw) as Record<string, DueReminderRecord>;
      }
    } catch {
      // ignore
    }
  }
  const out: Record<string, DueReminderRecord> = {};
  for (const [k, v] of memoryDueLedger.entries()) {
    out[k] = v;
  }
  return out;
}

function writeDueLedger(ledger: Record<string, DueReminderRecord>): void {
  const keys = Object.keys(ledger);
  if (keys.length > 250) {
    keys
      .sort((a, b) => (ledger[a]?.updatedAt || 0) - (ledger[b]?.updatedAt || 0))
      .slice(0, keys.length - 250)
      .forEach((k) => {
        delete ledger[k];
      });
  }
  for (const [k, v] of Object.entries(ledger)) {
    memoryDueLedger.set(k, v);
  }
  if (typeof localStorage !== 'undefined') {
    try {
      localStorage.setItem(DUE_LEDGER_STORAGE_KEY, JSON.stringify(ledger));
    } catch {
      // ignore
    }
  }
}

export function clearDueReminderLedger(): void {
  memoryDueLedger.clear();
  if (typeof localStorage !== 'undefined') {
    try {
      localStorage.removeItem(DUE_LEDGER_STORAGE_KEY);
    } catch {
      // ignore
    }
  }
}

export function checkDueReminderCooldown(input: DueReminderCheckInput): DueReminderDecision {
  const todayStr = input.todayStr || getTodayDateKey();
  const memberKey = (input.memberId || '').trim();
  const loanKey = (input.loanId || 'account').trim();
  if (!memberKey) return { allowed: true };

  const currentAmount = Number(input.amount ?? 0);
  const currentStatus = (input.status || 'due').toLowerCase().trim();

  const ledgerKey = `${memberKey}::${loanKey}`;
  const ledger = readDueLedger();
  const localRec = ledger[ledgerKey] || memoryDueLedger.get(ledgerKey);

  const lastDate = (localRec?.date || input.lastReminderSent || '').trim();
  if (lastDate !== todayStr) {
    return { allowed: true };
  }

  const priorAmount =
    localRec !== undefined
      ? localRec.amount
      : typeof input.lastReminderAmount === 'number'
      ? input.lastReminderAmount
      : currentAmount;
  const priorStatus =
    localRec !== undefined
      ? localRec.status
      : (input.lastReminderStatus || currentStatus).toLowerCase().trim();

  const amountChanged = Number(priorAmount) !== currentAmount;
  const statusChanged = priorStatus !== currentStatus;

  if (amountChanged || statusChanged) {
    return { allowed: true, amountChanged, statusChanged };
  }

  return { allowed: false, reason: 'same-day-duplicate' };
}

export function recordDueReminderSent(input: {
  memberId: string;
  loanId?: string | null;
  amount?: number | null;
  status?: string | null;
  todayStr?: string;
}): void {
  const memberKey = (input.memberId || '').trim();
  if (!memberKey) return;
  const loanKey = (input.loanId || 'account').trim();
  const todayStr = input.todayStr || getTodayDateKey();
  const record: DueReminderRecord = {
    date: todayStr,
    amount: Number(input.amount ?? 0),
    status: (input.status || 'due').toLowerCase().trim(),
    updatedAt: Date.now()
  };

  const ledgerKey = `${memberKey}::${loanKey}`;
  memoryDueLedger.set(ledgerKey, record);
  const ledger = readDueLedger();
  ledger[ledgerKey] = record;
  writeDueLedger(ledger);
}

export function shouldSuppressSelfPush(params: {
  actorUid?: string | null;
  actorEmail?: string | null;
  recipientUid?: string | null;
  recipientEmail?: string | null;
  recipientRole?: 'admin' | 'member';
  allowSelfPush?: boolean;
}): boolean {
  if (params.allowSelfPush) return false;

  const actorUid = (params.actorUid || '').trim();
  const recipientUid = (params.recipientUid || '').trim();
  if (actorUid && recipientUid && actorUid === recipientUid) {
    return true;
  }

  const actorEmail = (params.actorEmail || '').toLowerCase().trim();
  const recipientEmail = (params.recipientEmail || '').toLowerCase().trim();
  if (actorEmail && recipientEmail && actorEmail === recipientEmail) {
    return true;
  }

  if (
    params.recipientRole === 'admin' &&
    isKnownAdminIdentity(actorUid, actorEmail)
  ) {
    return true;
  }

  return false;
}

export function resolveNotificationTarget(
  eventType: string,
  recipientRole: 'admin' | 'member',
  meta?: {
    txId?: string;
    memoId?: string;
    memberUid?: string;
    loanId?: string;
    notifId?: string;
  }
): NotificationTargetRoute {
  const cleanType = (eventType || '').toLowerCase().trim();
  const entityId = (meta?.txId || meta?.memoId || meta?.loanId || meta?.memberUid || '').trim();
  const readSuffix = meta?.notifId ? `&readId=${encodeURIComponent(meta.notifId)}` : '';

  if (recipientRole === 'admin') {
    if (cleanType.startsWith('savings_')) {
      return {
        url: `/?admin_section=savings${readSuffix}`,
        tag: `tut-admin-savings-${entityId || cleanType}`,
        requireInteraction: cleanType.includes('emergency') || cleanType.includes('deposit'),
        adminSection: 'savings',
      };
    }

    if (
      cleanType.includes('request') ||
      cleanType === 'new_member_registration'
    ) {
      const reqParam = meta?.txId || meta?.memberUid;
      const reqQuery = reqParam ? `&requestId=${encodeURIComponent(reqParam)}` : '';
      return {
        url: `/?admin_section=requests${reqQuery}${readSuffix}`,
        tag: `tut-admin-req-${reqParam || cleanType}`,
        requireInteraction: true,
        adminSection: reqParam ? 'request_detail' : 'requests',
        requestId: reqParam || undefined,
      };
    }

    if (cleanType === 'daily_summary_report' || cleanType === 'weekly_summary_report') {
      return {
        url: `/?admin_section=reports${readSuffix}`,
        tag: `tut-admin-report-${cleanType}`,
        requireInteraction: false,
        adminSection: 'reports',
      };
    }

    if (cleanType === 'debt_warning' || cleanType.includes('due')) {
      return {
        url: `/?admin_section=active_debts${readSuffix}`,
        tag: `tut-admin-due-${entityId || 'debt'}`,
        requireInteraction: false,
        adminSection: 'active_debts',
      };
    }

    return {
      url: `/?admin_section=notifications${readSuffix}`,
      tag: `tut-admin-${cleanType}-${entityId || 'general'}`,
      requireInteraction: cleanType === 'failed_transaction_alert' || cleanType === 'account_security_alert' || cleanType === 'system_warning',
      adminSection: 'notifications',
    };
  }

  // Member routes
  if (cleanType.startsWith('savings_')) {
    const planParam = meta?.loanId ? `&planId=${encodeURIComponent(meta.loanId)}` : '';
    const viewParam = cleanType.includes('emergency') ? '&view=emergency' : '';
    return {
      url: `/?tab=savings${planParam}${viewParam}${readSuffix}`,
      tag: `tut-mbr-savings-${meta?.loanId || entityId || cleanType}`,
      requireInteraction: cleanType === 'savings_emergency_approved_code' || cleanType === 'savings_grace_day',
    };
  }
  if (cleanType === 'loan_approved' || cleanType === 'loan_disbursed') {
    const query = meta?.notifId ? `?readId=${encodeURIComponent(meta.notifId)}` : '';
    return {
      url: `/memo${query}`,
      tag: `tut-mbr-loan-${entityId || 'approved'}`,
      requireInteraction: false,
    };
  }

  if (
    cleanType === 'deposit_confirmed' ||
    cleanType === 'repayment_received' ||
    cleanType === 'refund_processed' ||
    cleanType === 'subscription_confirmed' ||
    cleanType === 'transaction_confirmed' ||
    cleanType === 'loan_fully_completed' ||
    cleanType === 'p2p_transfer_sent' ||
    cleanType === 'p2p_transfer_received'
  ) {
    const query = meta?.notifId ? `?readId=${encodeURIComponent(meta.notifId)}` : '';
    return {
      url: `/vault${query}`,
      tag: `tut-mbr-tx-${entityId || cleanType}`,
      requireInteraction: false,
    };
  }

  if (cleanType === 'debt_warning' || cleanType === 'manual_due_reminder' || cleanType === 'auto_due_reminder') {
    return {
      url: `/?action=pay_due${readSuffix}`,
      tag: `tut-mbr-due-${meta?.loanId || meta?.memoId || meta?.memberUid || 'acct'}`,
      requireInteraction: true,
    };
  }

  return {
    url: meta?.notifId ? `/notifications?readId=${encodeURIComponent(meta.notifId)}` : '/notifications',
    tag: `tut-mbr-${cleanType}-${entityId || 'general'}`,
    requireInteraction: cleanType.includes('more_info') || cleanType === 'info_requested' || cleanType === 'account_security_alert',
  };
}

const auditLogBuffer: NotificationAuditEntry[] = [];

export function sanitizeAuditReason(raw: unknown): string | undefined {
  if (raw === null || raw === undefined) return undefined;
  let str = String(raw).trim();
  if (!str) return undefined;
  // Redact any accidental tokens / URLs with query tokens / endpoints
  str = str.replace(/https:\/\/[^\s]+/gi, '[redacted-url]');
  str = str.replace(/Bearer\s+[A-Za-z0-9._-]+/gi, 'Bearer [redacted]');
  if (SENSITIVE_KEY_PATTERN.test(str) && str.length > 60) {
    return '[redacted-sensitive-detail]';
  }
  return str.slice(0, 140);
}

export function logNotificationAudit(entry: Omit<NotificationAuditEntry, 'timestamp'>): NotificationAuditEntry {
  const safeEntry: NotificationAuditEntry = {
    eventId: String(entry.eventId || 'unknown').slice(0, 120),
    eventType: String(entry.eventType || 'unknown').slice(0, 80),
    recipientRole: entry.recipientRole,
    channel: entry.channel,
    status: entry.status,
    ...(entry.reason ? { reason: sanitizeAuditReason(entry.reason) } : {}),
    timestamp: Date.now()
  };

  auditLogBuffer.push(safeEntry);
  if (auditLogBuffer.length > MAX_AUDIT_ENTRIES) {
    auditLogBuffer.splice(0, auditLogBuffer.length - MAX_AUDIT_ENTRIES);
  }

  if (typeof console !== 'undefined' && typeof console.info === 'function') {
    console.info('[NotifyAudit]', {
      eventId: safeEntry.eventId,
      recipientRole: safeEntry.recipientRole,
      channel: safeEntry.channel,
      status: safeEntry.status,
      ...(safeEntry.reason ? { reason: safeEntry.reason } : {})
    });
  }

  return safeEntry;
}

export function getNotificationAuditLogs(): NotificationAuditEntry[] {
  return [...auditLogBuffer];
}

export function clearNotificationAuditLogs(): void {
  auditLogBuffer.length = 0;
}
