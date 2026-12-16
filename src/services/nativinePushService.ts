/**
 * Nativine Native Push Notifications Service
 * Integrates https://nativine.com/sdk/nativine-push.js with T.U.T. Private Lending Authority.
 *
 * Security & UX guarantees:
 * - Never embeds or transmits Firebase service-account keys or private secrets.
 * - Never triggers OS permission prompts automatically on load; permission is requested
 *   only when the user explicitly clicks "Enable Notifications".
 * - Persists user choice (granted / denied / dismissed) so prompts are never repeated.
 * - Handles SDK load failures, native bridge absence, timeouts, and denials gracefully.
 */

export const NATIVINE_PUSH_SDK_URL = 'https://nativine.com/sdk/nativine-push.js';

export type PushChoice = 'default' | 'granted' | 'denied';
export type PushPlatform = 'nativine-android' | 'nativine-ios' | 'web' | 'unsupported';
export type NativineSdkStatus = 'idle' | 'loading' | 'ready' | 'error';

export interface NativinePushUserContext {
  uid?: string | null;
  role?: string | null;
  status?: string | null;
  subscriptionTier?: 'bronze' | 'silver' | 'gold' | string | null;
  subscriptionStatus?: string | null;
}

export interface NativinePushActionResult {
  status: PushChoice | 'error';
  platform: PushPlatform;
  alreadyDecided?: boolean;
  sdkFailed?: boolean;
  message: string;
  planTag?: string;
  tags?: Record<string, string>;
  externalUserId?: string;
  raw?: unknown;
}

export interface NativineSilentStatus {
  status: PushChoice;
  platform: PushPlatform;
  sdkStatus: NativineSdkStatus;
  bannerDismissed: boolean;
  planTag: string;
  error?: string | null;
}

export interface NativineNotificationApi {
  subscribe: () => Promise<any>;
  unsubscribe: () => Promise<any>;
  isSubscribed: () => Promise<any>;
  setTag: (data: Record<string, string | number | boolean>) => Promise<any>;
  removeTag: (data: string | string[]) => Promise<any>;
  getTags: () => Promise<any>;
  setExternalUserId: (id: string) => Promise<any>;
}

declare global {
  interface Window {
    Nativine?: {
      notifications?: NativineNotificationApi;
    };
    nativine?: {
      Notification?: NativineNotificationApi;
    };
    NativinePush?: {
      subscribe?: (callbackId: string) => void;
      unsubscribe?: (callbackId: string) => void;
      isSubscribed?: (callbackId: string) => void;
      setTag?: (tagsJson: string, callbackId: string) => void;
      removeTag?: (keysJson: string, callbackId: string) => void;
      getTags?: (callbackId: string) => void;
      setExternalUserId?: (id: string, callbackId: string) => void;
    };
    webkit?: {
      messageHandlers?: {
        nativine?: {
          postMessage?: (message: unknown) => void;
        };
      };
    };
  }
}

const CHOICE_STORAGE_PREFIX = 'tut_push_choice';
const BANNER_DISMISS_PREFIX = 'tut_push_banner_dismissed';

let sdkLoadPromise: Promise<{ ready: boolean; error?: string }> | null = null;

function getStorageKey(prefix: string, uid?: string | null): string {
  return uid ? `${prefix}_${uid}` : `${prefix}_device`;
}

export function getStoredPushChoice(uid?: string | null): PushChoice | null {
  if (typeof window === 'undefined') return null;
  try {
    const userVal = uid ? window.localStorage.getItem(getStorageKey(CHOICE_STORAGE_PREFIX, uid)) : null;
    const deviceVal = window.localStorage.getItem(getStorageKey(CHOICE_STORAGE_PREFIX, null));
    const val = userVal || deviceVal;
    if (val === 'granted' || val === 'denied' || val === 'default') {
      return val;
    }
  } catch {
    // Ignore storage restriction errors in strict privacy modes
  }
  return null;
}

export function savePushChoice(choice: PushChoice, uid?: string | null): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(getStorageKey(CHOICE_STORAGE_PREFIX, null), choice);
    if (uid) {
      window.localStorage.setItem(getStorageKey(CHOICE_STORAGE_PREFIX, uid), choice);
    }
  } catch {
    // Ignore storage errors
  }
}

export function isPushBannerDismissed(uid?: string | null): boolean {
  if (typeof window === 'undefined') return false;
  try {
    if (uid && window.localStorage.getItem(getStorageKey(BANNER_DISMISS_PREFIX, uid)) === 'true') {
      return true;
    }
    return window.localStorage.getItem(getStorageKey(BANNER_DISMISS_PREFIX, null)) === 'true';
  } catch {
    return false;
  }
}

export function savePushBannerDismissed(dismissed: boolean, uid?: string | null): void {
  if (typeof window === 'undefined') return;
  try {
    const val = dismissed ? 'true' : 'false';
    window.localStorage.setItem(getStorageKey(BANNER_DISMISS_PREFIX, null), val);
    if (uid) {
      window.localStorage.setItem(getStorageKey(BANNER_DISMISS_PREFIX, uid), val);
    }
  } catch {
    // Ignore storage errors
  }
}

export function detectPushPlatform(): PushPlatform {
  if (typeof window === 'undefined') return 'unsupported';
  if (typeof window.NativinePush !== 'undefined' && window.NativinePush !== null) {
    return 'nativine-android';
  }
  if (
    window.webkit &&
    window.webkit.messageHandlers &&
    window.webkit.messageHandlers.nativine &&
    typeof window.webkit.messageHandlers.nativine.postMessage === 'function'
  ) {
    return 'nativine-ios';
  }
  if (typeof Notification !== 'undefined') {
    return 'web';
  }
  return 'unsupported';
}

export function isNativineNativeApp(): boolean {
  const platform = detectPushPlatform();
  return platform === 'nativine-android' || platform === 'nativine-ios';
}

export function getNativineApi(): NativineNotificationApi | null {
  if (typeof window === 'undefined') return null;
  if (window.Nativine?.notifications && typeof window.Nativine.notifications.subscribe === 'function') {
    return window.Nativine.notifications;
  }
  if (window.nativine?.Notification && typeof window.nativine.Notification.subscribe === 'function') {
    return window.nativine.Notification;
  }
  return null;
}

export function resolvePlanTag(userCtx?: NativinePushUserContext | null): string {
  if (!userCtx) return 'free';
  if (userCtx.role === 'admin') return 'admin';
  const tier = (userCtx.subscriptionTier || '').toLowerCase();
  const isActive = userCtx.subscriptionStatus === 'active';
  if (isActive && (tier === 'silver' || tier === 'gold' || tier === 'pro')) {
    return 'pro';
  }
  if (isActive && tier === 'bronze') {
    return 'bronze';
  }
  return 'free';
}

export function computeNativineUserTags(userCtx?: NativinePushUserContext | null): Record<string, string> {
  const plan = resolvePlanTag(userCtx);
  const tier = (userCtx?.subscriptionTier || 'none').toLowerCase();
  const role = (userCtx?.role || 'member').toLowerCase();
  const memberStatus = (userCtx?.status || 'pending').toLowerCase();

  return {
    plan,
    tier,
    role,
    member_status: memberStatus,
  };
}

/**
 * Loads https://nativine.com/sdk/nativine-push.js if not already available.
 * Never throws; returns a structured readiness status.
 */
export async function ensureNativineSdkLoaded(timeoutMs: number = 7000): Promise<{ ready: boolean; error?: string }> {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return { ready: false, error: 'Window environment unavailable' };
  }

  if (getNativineApi()) {
    return { ready: true };
  }

  if (sdkLoadPromise) {
    return sdkLoadPromise;
  }

  sdkLoadPromise = new Promise<{ ready: boolean; error?: string }>((resolve) => {
    let settled = false;
    const finish = (res: { ready: boolean; error?: string }) => {
      if (settled) return;
      settled = true;
      if (!res.ready) {
        // Allow future manual retries if SDK failed to load
        sdkLoadPromise = null;
      }
      resolve(res);
    };

    const timer = window.setTimeout(() => {
      if (getNativineApi()) {
        finish({ ready: true });
      } else {
        finish({ ready: false, error: 'Nativine Push SDK timed out while loading.' });
      }
    }, timeoutMs);

    const handleReadyCheck = () => {
      window.clearTimeout(timer);
      if (getNativineApi()) {
        finish({ ready: true });
      } else {
        finish({ ready: false, error: 'Nativine Push SDK loaded without notifications bridge.' });
      }
    };

    const handleFailure = () => {
      window.clearTimeout(timer);
      finish({ ready: false, error: 'Unable to load Nativine Push SDK. Please check network connectivity.' });
    };

    const existingScript = document.querySelector<HTMLScriptElement>(
      `script[src="${NATIVINE_PUSH_SDK_URL}"], script[data-nativine-push-sdk="true"]`
    );

    if (existingScript) {
      if (existingScript.dataset.loadState === 'loaded') {
        handleReadyCheck();
        return;
      }
      if (existingScript.dataset.loadState === 'error') {
        existingScript.remove();
      } else {
        existingScript.addEventListener('load', () => {
          existingScript.dataset.loadState = 'loaded';
          handleReadyCheck();
        }, { once: true });
        existingScript.addEventListener('error', () => {
          existingScript.dataset.loadState = 'error';
          handleFailure();
        }, { once: true });
        return;
      }
    }

    const script = document.createElement('script');
    script.src = NATIVINE_PUSH_SDK_URL;
    script.async = true;
    script.dataset.nativinePushSdk = 'true';
    script.addEventListener('load', () => {
      script.dataset.loadState = 'loaded';
      handleReadyCheck();
    }, { once: true });
    script.addEventListener('error', () => {
      script.dataset.loadState = 'error';
      handleFailure();
    }, { once: true });
    document.head.appendChild(script);
  });

  return sdkLoadPromise;
}

function isResultDenied(res: unknown): boolean {
  if (!res) return false;
  if (typeof res === 'string') {
    const lower = res.toLowerCase();
    return lower.includes('denied') || lower.includes('declined') || lower.includes('blocked') || lower.includes('not granted');
  }
  if (typeof res === 'object') {
    const obj = res as Record<string, any>;
    if (obj.denied === true || obj.permission === 'denied' || obj.status === 'denied') return true;
    if (obj.granted === false && obj.success === false) return true;
    const msg = String(obj.error || obj.message || obj.reason || '').toLowerCase();
    if (msg.includes('denied') || msg.includes('declined') || msg.includes('blocked')) return true;
  }
  return false;
}

function isResultGranted(res: unknown): boolean {
  if (res === true) return true;
  if (!res || typeof res !== 'object') return false;
  const obj = res as Record<string, any>;
  if (obj.success === false || obj.denied === true || obj.permission === 'denied') return false;
  if (
    obj.subscribed === true ||
    obj.isSubscribed === true ||
    obj.granted === true ||
    obj.permission === 'granted' ||
    obj.status === 'subscribed' ||
    obj.success === true ||
    typeof obj.token === 'string' && obj.token.length > 0
  ) {
    return true;
  }
  return false;
}

function extractErrorMessage(err: unknown, fallback: string): string {
  if (!err) return fallback;
  if (typeof err === 'string') return err;
  if (err instanceof Error && err.message) return err.message;
  if (typeof err === 'object') {
    const obj = err as Record<string, any>;
    if (typeof obj.error === 'string' && obj.error) return obj.error;
    if (typeof obj.message === 'string' && obj.message) return obj.message;
  }
  return fallback;
}

/**
 * Associates the native push device with the authenticated Firebase user and plan tags.
 * Safe no-op when not running inside the Nativine native app or if SDK isn't ready.
 */
export async function associateAuthenticatedDevice(
  uid?: string | null,
  userCtx?: NativinePushUserContext | null
): Promise<{ externalUserSynced: boolean; tagsSynced: boolean; planTag: string }> {
  const planTag = resolvePlanTag(userCtx);
  const api = getNativineApi();
  if (!api || !isNativineNativeApp()) {
    return { externalUserSynced: false, tagsSynced: false, planTag };
  }

  let externalUserSynced = false;
  let tagsSynced = false;

  if (uid && uid.trim() && typeof api.setExternalUserId === 'function') {
    try {
      await api.setExternalUserId(uid.trim());
      externalUserSynced = true;
    } catch (err) {
      console.warn('[Nativine Push] setExternalUserId skipped:', extractErrorMessage(err, 'Unavailable'));
    }
  }

  if (typeof api.setTag === 'function') {
    try {
      const tags = computeNativineUserTags(userCtx);
      await api.setTag(tags);
      tagsSynced = true;
    } catch (err) {
      console.warn('[Nativine Push] setTag skipped:', extractErrorMessage(err, 'Unavailable'));
    }
  }

  return { externalUserSynced, tagsSynced, planTag };
}

/**
 * Checks current notification subscription status silently without prompting the user.
 */
export async function silentCheckPushStatus(
  userCtx?: NativinePushUserContext | null
): Promise<NativineSilentStatus> {
  const uid = userCtx?.uid || null;
  const platform = detectPushPlatform();
  const bannerDismissed = isPushBannerDismissed(uid);
  const planTag = resolvePlanTag(userCtx);
  const stored = getStoredPushChoice(uid);

  const sdkCheck = await ensureNativineSdkLoaded(5500);
  const sdkStatus: NativineSdkStatus = sdkCheck.ready ? 'ready' : 'error';

  if (isNativineNativeApp() && sdkCheck.ready) {
    const api = getNativineApi();
    if (api && typeof api.isSubscribed === 'function') {
      try {
        const res = await api.isSubscribed();
        if (isResultGranted(res)) {
          savePushChoice('granted', uid);
          return {
            status: 'granted',
            platform,
            sdkStatus,
            bannerDismissed,
            planTag,
            error: null,
          };
        }
      } catch (err) {
        // Non-fatal check failure; fall back to stored choice below
        console.warn('[Nativine Push] Silent isSubscribed check:', extractErrorMessage(err, 'Skipped'));
      }
    }

    return {
      status: stored === 'denied' ? 'denied' : stored === 'granted' ? 'granted' : 'default',
      platform,
      sdkStatus,
      bannerDismissed,
      planTag,
      error: sdkCheck.error || null,
    };
  }

  if (typeof Notification !== 'undefined') {
    const browserPerm = Notification.permission;
    const status: PushChoice =
      browserPerm === 'granted'
        ? 'granted'
        : browserPerm === 'denied' || stored === 'denied'
          ? 'denied'
          : 'default';

    return {
      status,
      platform,
      sdkStatus,
      bannerDismissed,
      planTag,
      error: sdkCheck.ready ? null : sdkCheck.error || null,
    };
  }

  return {
    status: stored === 'denied' ? 'denied' : 'default',
    platform,
    sdkStatus,
    bannerDismissed,
    planTag,
    error: sdkCheck.ready ? null : sdkCheck.error || null,
  };
}

/**
 * Requests notification permission and subscribes the device.
 * MUST only be called directly in response to an explicit user click.
 */
export async function enablePushNotificationsExplicitly(
  userCtx?: NativinePushUserContext | null,
  options?: { isRetryCheck?: boolean }
): Promise<NativinePushActionResult> {
  const uid = userCtx?.uid || null;
  const platform = detectPushPlatform();
  const planTag = resolvePlanTag(userCtx);
  const tags = computeNativineUserTags(userCtx);
  const existingChoice = getStoredPushChoice(uid);

  // Requirement 7: Never repeatedly ask OS permission if the user already denied it.
  if (
    !options?.isRetryCheck &&
    (existingChoice === 'denied' || (!isNativineNativeApp() && typeof Notification !== 'undefined' && Notification.permission === 'denied'))
  ) {
    return {
      status: 'denied',
      platform,
      alreadyDecided: true,
      planTag,
      message: isNativineNativeApp()
        ? 'Notification permission was previously declined. Enable it in Android App Settings -> Apps -> T.U.T. -> Notifications.'
        : 'Browser notifications were declined. Enable them from your browser site settings if you change your mind.',
    };
  }

  // Native Nativine App Flow (Android / iOS WebView Wrapper)
  if (isNativineNativeApp()) {
    const sdk = await ensureNativineSdkLoaded(7000);
    const api = getNativineApi();

    if (!sdk.ready || !api) {
      return {
        status: 'error',
        platform,
        sdkFailed: true,
        planTag,
        message: sdk.error || 'Nativine Push SDK could not be loaded. Please try again.',
      };
    }

    try {
      const subResult = await api.subscribe();

      if (isResultDenied(subResult)) {
        savePushChoice('denied', uid);
        return {
          status: 'denied',
          platform,
          planTag,
          raw: subResult,
          message: 'Push permission was denied on this device. You can enable it later in Android App Settings.',
        };
      }

      if (!isResultGranted(subResult)) {
        const errText = extractErrorMessage(subResult, 'Could not complete push subscription.');
        return {
          status: 'error',
          platform,
          planTag,
          raw: subResult,
          message: errText,
        };
      }

      savePushChoice('granted', uid);
      savePushBannerDismissed(true, uid);

      // Associate device with authenticated Firebase UID + subscription plan tags
      await associateAuthenticatedDevice(uid, userCtx);

      return {
        status: 'granted',
        platform,
        planTag,
        tags,
        externalUserId: uid || undefined,
        raw: subResult,
        message: 'Native push notifications enabled and linked to your T.U.T. account.',
      };
    } catch (err) {
      const errMsg = extractErrorMessage(err, 'Subscription request failed.');
      if (isResultDenied(errMsg)) {
        savePushChoice('denied', uid);
        return {
          status: 'denied',
          platform,
          planTag,
          message: 'Push permission was declined. Enable notifications in Android App Settings when ready.',
        };
      }
      return {
        status: 'error',
        platform,
        planTag,
        message: errMsg,
      };
    }
  }

  // Standard Web Browser Fallback (when running outside Nativine APK/IPA)
  if (typeof Notification === 'undefined') {
    return {
      status: 'error',
      platform: 'unsupported',
      planTag,
      message: 'Device push alerts activate automatically inside the Nativine Android app.',
    };
  }

  if (Notification.permission === 'denied') {
    savePushChoice('denied', uid);
    return {
      status: 'denied',
      platform: 'web',
      alreadyDecided: true,
      planTag,
      message: 'Notifications are blocked in your browser site settings.',
    };
  }

  if (Notification.permission === 'granted') {
    savePushChoice('granted', uid);
    savePushBannerDismissed(true, uid);
    return {
      status: 'granted',
      platform: 'web',
      planTag,
      tags,
      externalUserId: uid || undefined,
      message: 'Browser push alerts are active on this device.',
    };
  }

  try {
    const permission = await Notification.requestPermission();
    if (permission === 'granted') {
      savePushChoice('granted', uid);
      savePushBannerDismissed(true, uid);
      return {
        status: 'granted',
        platform: 'web',
        planTag,
        tags,
        externalUserId: uid || undefined,
        message: 'Notifications enabled! Real-time alerts are now active.',
      };
    }

    if (permission === 'denied') {
      savePushChoice('denied', uid);
      return {
        status: 'denied',
        platform: 'web',
        planTag,
        message: 'Permission was declined. You will not be prompted again.',
      };
    }

    return {
      status: 'default',
      platform: 'web',
      planTag,
      message: 'Permission prompt was dismissed.',
    };
  } catch (err) {
    return {
      status: 'error',
      platform: 'web',
      planTag,
      message: extractErrorMessage(err, 'Unable to request notification permission in this browser context.'),
    };
  }
}

/**
 * Unsubscribes the device cleanly inside Nativine native app.
 */
export async function disablePushNotifications(
  uid?: string | null
): Promise<{ success: boolean; message: string }> {
  const api = getNativineApi();
  if (isNativineNativeApp() && api && typeof api.unsubscribe === 'function') {
    try {
      await api.unsubscribe();
      savePushChoice('default', uid);
      return {
        success: true,
        message: 'Native push notifications paused for this device.',
      };
    } catch (err) {
      return {
        success: false,
        message: extractErrorMessage(err, 'Failed to unsubscribe device from push alerts.'),
      };
    }
  }

  savePushChoice('default', uid);
  return {
    success: true,
    message: 'Notification preference updated.',
  };
}
