import nativine from 'nativine';
import {
  Auth,
  browserLocalPersistence,
  GoogleAuthProvider,
  reauthenticateWithCredential,
  reauthenticateWithPopup,
  setPersistence,
  signInWithCredential,
  signOut,
  User,
  UserCredential,
} from 'firebase/auth';

export type NativineAuthPlatform = 'android' | 'ios' | 'web';

export type NativineAuthOutcome =
  | 'success'
  | 'cancelled'
  | 'expired'
  | 'network'
  | 'misconfigured'
  | 'unavailable'
  | 'failed';

export interface NativineGoogleSignInPayload {
  email?: string;
  displayName?: string;
  idToken?: string;
  id_token?: string;
  photoUrl?: string;
  cancelled?: boolean;
  canceled?: boolean;
  status?: string;
  error?: string;
  message?: string;
  code?: string | number;
}

export interface NativineAuthBridge {
  isNativeApp?: boolean;
  isAndroid?: boolean;
  isIos?: boolean;
  auth?: {
    googleSignIn: () => Promise<NativineGoogleSignInPayload>;
    googleSignOut?: () => Promise<void> | void;
  };
}

export interface NativineNativeSignInSuccess {
  ok: true;
  outcome: 'success';
  userCredential: UserCredential;
  platform: NativineAuthPlatform;
}

export interface NativineNativeSignInFailure {
  ok: false;
  outcome: Exclude<NativineAuthOutcome, 'success'>;
  code: string;
  message: string;
  platform: NativineAuthPlatform;
}

export type NativineNativeSignInResult =
  | NativineNativeSignInSuccess
  | NativineNativeSignInFailure;

export interface NativineAuthDeps {
  bridge?: NativineAuthBridge;
  setPersistenceFn?: typeof setPersistence;
  signInWithCredentialFn?: typeof signInWithCredential;
  reauthenticateWithCredentialFn?: typeof reauthenticateWithCredential;
  reauthenticateWithPopupFn?: typeof reauthenticateWithPopup;
  signOutFn?: typeof signOut;
  buildGoogleCredentialFn?: typeof GoogleAuthProvider.credential;
}

// Keep window.Nativine.notifications / window.nativine.Notification intact if push SDK loaded first
if (typeof window !== 'undefined') {
  const win = window as any;
  if (win.Nativine && !win.Nativine.auth) {
    win.Nativine.auth = nativine.auth;
  }
}

/**
 * Checks specifically for native WebView bridges injected by Nativine's Android/iOS shell.
 * Important: Does NOT treat the `nativine` npm JS wrapper's own `window.Nativine.auth` on
 * ordinary web browsers as a native app environment.
 */
export function detectNativineAuthPlatform(winOverride?: any): NativineAuthPlatform {
  const win = winOverride ?? (typeof window !== 'undefined' ? (window as any) : undefined);
  if (!win) return 'web';

  const hasAndroidBridgeObject = Boolean(
    (win.NativineAndroid && typeof win.NativineAndroid.postMessage === 'function') ||
      (win.NativinePush && typeof win.NativinePush === 'object') ||
      (win.AndroidBridge &&
        (typeof win.AndroidBridge.googleSignIn === 'function' ||
          typeof win.AndroidBridge.vibrate === 'function')) ||
      (win.Android &&
        (typeof win.Android.googleSignIn === 'function' ||
          typeof win.Android.vibrate === 'function' ||
          typeof win.Android.inAppPurchase === 'function' ||
          typeof win.Android.getAppIcon === 'function')) ||
      (win.nativine &&
        (typeof win.nativine.googleSignIn === 'function' ||
          typeof win.nativine.vibrate === 'function' ||
          typeof win.nativine.inAppPurchase === 'function' ||
          typeof win.nativine.getAppIcon === 'function'))
  );

  if (hasAndroidBridgeObject) {
    return 'android';
  }

  const hasIosBridgeObject = Boolean(
    win.webkit &&
      win.webkit.messageHandlers &&
      (win.webkit.messageHandlers.nativine || win.webkit.messageHandlers.nativineInterface)
  );

  if (hasIosBridgeObject) {
    return 'ios';
  }

  // Fallback to Nativine SDK's own detection when running bundled in browser
  if (!winOverride && nativine.isNativeApp) {
    return nativine.isIos ? 'ios' : 'android';
  }

  return 'web';
}

export function shouldUseNativineNativeGoogleSignIn(deps?: Pick<NativineAuthDeps, 'bridge'>): boolean {
  if (deps?.bridge) {
    return Boolean(deps.bridge.isNativeApp && deps.bridge.auth?.googleSignIn);
  }
  const platform = detectNativineAuthPlatform();
  return platform === 'android' || platform === 'ios';
}

function normalizeErrorText(err: unknown): string {
  if (!err) return '';
  if (typeof err === 'string') return err;
  if (err instanceof Error) return err.message || err.name || '';
  if (typeof err === 'object') {
    const obj = err as Record<string, any>;
    return String(obj.message || obj.error || obj.reason || obj.status || '');
  }
  return '';
}

function normalizeErrorCode(err: unknown): string {
  if (!err || typeof err !== 'object') return '';
  const obj = err as Record<string, any>;
  if (obj.code !== undefined && obj.code !== null) {
    return String(obj.code);
  }
  if (typeof obj.name === 'string') {
    return obj.name;
  }
  return '';
}

export function isNativineCancellationError(errOrPayload: unknown): boolean {
  if (!errOrPayload) return false;
  if (typeof errOrPayload === 'object') {
    const obj = errOrPayload as Record<string, any>;
    if (obj.cancelled === true || obj.canceled === true) return true;
    const status = String(obj.status || '').toLowerCase();
    if (status === 'cancelled' || status === 'canceled') return true;
  }

  const code = normalizeErrorCode(errOrPayload).toLowerCase();
  const text = normalizeErrorText(errOrPayload).toLowerCase();
  const combined = `${code} ${text}`;

  return (
    code === '12501' ||
    combined.includes('sign_in_cancelled') ||
    combined.includes('sign_in_canceled') ||
    combined.includes('cancelled') ||
    combined.includes('canceled') ||
    combined.includes('user closed') ||
    combined.includes('dismissed') ||
    combined.includes('popup-closed-by-user')
  );
}

/**
 * Validates JWT structure & expiration locally before handing to Firebase Auth.
 * Note: Cryptographic signature, audience, issuer, and account verification are ALWAYS
 * performed by Firebase Authentication via `signInWithCredential`.
 */
export function validateGoogleIdTokenFormat(token: unknown): {
  valid: boolean;
  idToken?: string;
  reason?: 'missing' | 'malformed' | 'expired';
} {
  if (typeof token !== 'string') {
    return { valid: false, reason: 'missing' };
  }
  const trimmed = token.trim();
  if (!trimmed) {
    return { valid: false, reason: 'missing' };
  }

  const parts = trimmed.split('.');
  if (parts.length !== 3 || parts.some((p) => p.length === 0)) {
    return { valid: false, reason: 'malformed' };
  }

  try {
    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4);
    const jsonStr =
      typeof atob === 'function'
        ? atob(padded)
        : Buffer.from(padded, 'base64').toString('utf8');
    const payload = JSON.parse(jsonStr);

    if (payload && typeof payload.exp === 'number') {
      // Reject only if clearly expired (>30s past exp to tolerate minor clock skew)
      if (payload.exp * 1000 < Date.now() - 30_000) {
        return { valid: false, reason: 'expired' };
      }
    }
  } catch {
    return { valid: false, reason: 'malformed' };
  }

  return { valid: true, idToken: trimmed };
}

/**
 * Direct fallback bridge caller if Android/iOS injected native interfaces after initial bundle eval.
 */
function callRuntimeBridgeGoogleSignIn(timeoutMs = 60_000): Promise<NativineGoogleSignInPayload> {
  return new Promise((resolve, reject) => {
    if (typeof window === 'undefined') {
      reject(new Error('Window unavailable'));
      return;
    }
    const win = window as any;
    const callbackId = `__tut_nativine_google_${Date.now()}_${Math.floor(Math.random() * 10000)}`;
    let settled = false;

    const cleanup = () => {
      delete win[callbackId];
      delete win[`${callbackId}_error`];
      win.clearTimeout(timer);
    };

    const timer = win.setTimeout(() => {
      if (settled) return;
      settled = true;
      cleanup();
      const err = new Error('Native Google Sign-In timed out waiting for a response.');
      (err as any).name = 'NativineTimeoutError';
      reject(err);
    }, timeoutMs);

    win[callbackId] = (result: unknown) => {
      if (settled) return;
      settled = true;
      cleanup();
      try {
        const parsed = typeof result === 'string' ? JSON.parse(result) : result;
        resolve((parsed || {}) as NativineGoogleSignInPayload);
      } catch {
        reject(new Error('Invalid JSON response returned from native Google Sign-In bridge.'));
      }
    };

    win[`${callbackId}_error`] = (errMsg: unknown) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new Error(normalizeErrorText(errMsg) || 'Native Google Sign-In failed.'));
    };

    try {
      const platform = detectNativineAuthPlatform(win);
      if (platform === 'android') {
        const directBridge = win.nativine || win.Android || win.AndroidBridge;
        if (directBridge && typeof directBridge.googleSignIn === 'function') {
          directBridge.googleSignIn('', callbackId);
          return;
        }
        if (win.NativineAndroid && typeof win.NativineAndroid.postMessage === 'function') {
          win.NativineAndroid.postMessage(
            JSON.stringify({
              action: 'googleSignIn',
              payload: {},
              callbackId,
            })
          );
          return;
        }
      } else if (platform === 'ios') {
        const handler =
          win.webkit?.messageHandlers?.nativine ||
          win.webkit?.messageHandlers?.nativineInterface;
        if (handler && typeof handler.postMessage === 'function') {
          handler.postMessage({
            method: 'googleSignIn',
            action: 'googleSignIn',
            args: {},
            payload: {},
            callbackId,
          });
          return;
        }
      }
      settled = true;
      cleanup();
      reject(new Error("Native method 'googleSignIn' not found on bridge"));
    } catch (invokeErr) {
      settled = true;
      cleanup();
      reject(invokeErr);
    }
  });
}

async function invokeNativineGoogleSignInBridge(
  deps?: Pick<NativineAuthDeps, 'bridge'>
): Promise<NativineGoogleSignInPayload> {
  if (deps?.bridge?.auth?.googleSignIn) {
    return deps.bridge.auth.googleSignIn();
  }

  try {
    return await nativine.auth.googleSignIn();
  } catch (err: any) {
    const isNotReadyAtLoad =
      err?.name === 'NativineNotAvailableError' ||
      String(err?.message || '').includes('is only available inside a Nativine app');
    if (isNotReadyAtLoad && detectNativineAuthPlatform() !== 'web') {
      return callRuntimeBridgeGoogleSignIn();
    }
    throw err;
  }
}

export async function clearNativineGoogleSession(
  deps?: Pick<NativineAuthDeps, 'bridge'>
): Promise<void> {
  const bridge = deps?.bridge || nativine;
  const isNative = deps?.bridge
    ? Boolean(deps.bridge.isNativeApp)
    : detectNativineAuthPlatform() !== 'web';
  if (!isNative) return;

  try {
    if (bridge?.auth && typeof bridge.auth.googleSignOut === 'function') {
      await Promise.resolve(bridge.auth.googleSignOut());
    }
  } catch {
    // Non-fatal cleanup
  }
}

function mapNativeOrFirebaseAuthError(
  err: unknown,
  platform: NativineAuthPlatform
): NativineNativeSignInFailure {
  if (isNativineCancellationError(err)) {
    return {
      ok: false,
      outcome: 'cancelled',
      code: 'nativine/cancelled',
      message: 'Google sign-in was cancelled before completion. Tap Continue with Gmail to try again.',
      platform,
    };
  }

  const code = normalizeErrorCode(err);
  const rawMessage = normalizeErrorText(err);
  const lower = `${code} ${rawMessage}`.toLowerCase();

  if (
    code === 'nativine/expired-id-token' ||
    code === 'auth/id-token-expired' ||
    code === 'auth/id-token-revoked' ||
    code === 'auth/user-token-expired' ||
    lower.includes('expired')
  ) {
    return {
      ok: false,
      outcome: 'expired',
      code: code || 'auth/id-token-expired',
      message: 'Your Google sign-in token expired before verification finished. Please tap Continue with Gmail again.',
      platform,
    };
  }

  if (
    code === 'auth/network-request-failed' ||
    code === '7' ||
    lower.includes('network') ||
    lower.includes('offline') ||
    lower.includes('timed out') ||
    code === 'NativineTimeoutError'
  ) {
    return {
      ok: false,
      outcome: 'network',
      code: code || 'auth/network-request-failed',
      message: lower.includes('timed out')
        ? 'Google Sign-In timed out waiting for a response. Please try again.'
        : 'A network error occurred during Google Sign-In. Please check your connection and try again.',
      platform,
    };
  }

  if (
    lower.includes('given string is empty or null') ||
    lower.includes('init failed') ||
    lower.includes('default_web_client_id') ||
    lower.includes('serverclientid') ||
    code === '10' ||
    code === '12500' ||
    lower.includes('developer_error') ||
    lower.includes('not found on bridge') ||
    lower.includes('sign_in_failed') ||
    lower.includes('web client') ||
    lower.includes('audience')
  ) {
    const isEmptyClientId =
      lower.includes('given string is empty or null') ||
      lower.includes('init failed') ||
      lower.includes('default_web_client_id') ||
      lower.includes('serverclientid');
    return {
      ok: false,
      outcome: 'misconfigured',
      code: isEmptyClientId
        ? 'nativine/missing-web-client-id'
        : code || 'nativine/oauth-misconfigured',
      message: isEmptyClientId
        ? 'Android Google Sign-In initialization failed because the Google Web Client ID is empty in this APK build. Add your Firebase Web Client ID in Nativine (Add-ons & Plugins → OAuth & Social Login → Config), use a Custom Keystore, and rebuild the APK — or sign in with your email and password above.'
        : 'Native Google Sign-In is not configured for this build yet. Enable OAuth & Social Login in Nativine, set your Firebase Web Client ID, and register your Custom Keystore SHA-1 in Firebase.',
      platform,
    };
  }

  if (code === 'auth/user-disabled') {
    return {
      ok: false,
      outcome: 'failed',
      code,
      message: 'This Google account has been disabled in T.U.T. Authentication.',
      platform,
    };
  }

  if (code === 'auth/account-exists-with-different-credential') {
    return {
      ok: false,
      outcome: 'failed',
      code,
      message:
        'An account already exists with this email using another sign-in method. Sign in with your email and password first.',
      platform,
    };
  }

  if (code === 'auth/invalid-credential') {
    return {
      ok: false,
      outcome: 'failed',
      code,
      message:
        'Firebase rejected the Google ID token. Verify that Nativine uses the same Web Client ID listed in Firebase Authentication.',
      platform,
    };
  }

  if (code === 'NativineNotAvailableError') {
    return {
      ok: false,
      outcome: 'unavailable',
      code,
      message: 'Native Google Sign-In bridge is unavailable in this environment.',
      platform,
    };
  }

  return {
    ok: false,
    outcome: 'failed',
    code: code || 'nativine/auth-failed',
    message: rawMessage || 'Google Sign-In failed in the mobile app. Please try again.',
    platform,
  };
}

/**
 * Performs native Google Sign-In inside the Nativine app and exchanges the returned
 * Google ID token for an authenticated Firebase session without creating duplicate UIDs
 * or bypassing Firebase verification.
 */
export async function signInWithNativineGoogle(
  auth: Auth,
  deps?: NativineAuthDeps
): Promise<NativineNativeSignInResult> {
  const platform = deps?.bridge
    ? deps.bridge.isIos
      ? 'ios'
      : deps.bridge.isNativeApp
        ? 'android'
        : 'web'
    : detectNativineAuthPlatform();

  if (platform === 'web') {
    return {
      ok: false,
      outcome: 'unavailable',
      code: 'nativine/not-native',
      message: 'Native Google Sign-In is only used inside the Nativine mobile app.',
      platform,
    };
  }

  const doSetPersistence = deps?.setPersistenceFn || setPersistence;
  const doSignInWithCredential = deps?.signInWithCredentialFn || signInWithCredential;
  const buildCredential = deps?.buildGoogleCredentialFn || GoogleAuthProvider.credential;

  try {
    const nativePayload = await invokeNativineGoogleSignInBridge(deps);

    if (isNativineCancellationError(nativePayload)) {
      return {
        ok: false,
        outcome: 'cancelled',
        code: 'nativine/cancelled',
        message: 'Google sign-in was cancelled before completion. Tap Continue with Gmail to try again.',
        platform,
      };
    }

    if (nativePayload && nativePayload.error && !nativePayload.idToken && !nativePayload.id_token) {
      throw new Error(nativePayload.error);
    }

    const tokenCheck = validateGoogleIdTokenFormat(
      nativePayload?.idToken ?? nativePayload?.id_token
    );

    if (!tokenCheck.valid || !tokenCheck.idToken) {
      if (tokenCheck.reason === 'expired') {
        await clearNativineGoogleSession(deps);
        return {
          ok: false,
          outcome: 'expired',
          code: 'nativine/expired-id-token',
          message: 'The Google sign-in token has expired. Please tap Continue with Gmail again.',
          platform,
        };
      }

      // Never trust profile fields without a valid verifiable Google ID token
      return {
        ok: false,
        outcome: 'failed',
        code: tokenCheck.reason === 'malformed' ? 'nativine/malformed-id-token' : 'nativine/missing-id-token',
        message:
          'Google Sign-In did not return a valid ID token. Please verify Web Client ID is configured in Nativine OAuth & Social Login settings.',
        platform,
      };
    }

    // Ensure WebView session persists cleanly across reloads
    await doSetPersistence(auth, browserLocalPersistence).catch(() => {});

    const credential = buildCredential(tokenCheck.idToken);
    const userCredential = await doSignInWithCredential(auth, credential);

    return {
      ok: true,
      outcome: 'success',
      userCredential,
      platform,
    };
  } catch (err) {
    const mapped = mapNativeOrFirebaseAuthError(err, platform);
    if (mapped.outcome === 'expired' || mapped.code === 'auth/invalid-credential') {
      await clearNativineGoogleSession(deps);
    }
    return mapped;
  }
}

/**
 * Re-authenticates the active Google-authenticated user for sensitive actions (e.g. P2P transfer):
 * - Inside Nativine app: obtains a fresh native Google ID token and calls `reauthenticateWithCredential`.
 * - In ordinary web browsers: keeps the existing `reauthenticateWithPopup`.
 */
export async function reauthenticateGoogleUserUnified(
  user: User,
  deps?: NativineAuthDeps
): Promise<UserCredential> {
  if (!shouldUseNativineNativeGoogleSignIn(deps)) {
    const doPopup = deps?.reauthenticateWithPopupFn || reauthenticateWithPopup;
    const provider = new GoogleAuthProvider();
    provider.setCustomParameters({ prompt: 'select_account' });
    return doPopup(user, provider);
  }

  let payload: NativineGoogleSignInPayload;
  try {
    payload = await invokeNativineGoogleSignInBridge(deps);
  } catch (bridgeErr) {
    const mapped = mapNativeOrFirebaseAuthError(
      bridgeErr,
      deps?.bridge?.isIos ? 'ios' : 'android'
    );
    const reauthErr: any = new Error(mapped.message);
    reauthErr.code = mapped.outcome === 'cancelled' ? 'auth/popup-closed-by-user' : mapped.code;
    throw reauthErr;
  }

  if (isNativineCancellationError(payload)) {
    const cancelErr: any = new Error('Google verification was cancelled.');
    cancelErr.code = 'auth/popup-closed-by-user';
    throw cancelErr;
  }

  const tokenCheck = validateGoogleIdTokenFormat(payload?.idToken ?? payload?.id_token);
  if (!tokenCheck.valid || !tokenCheck.idToken) {
    if (tokenCheck.reason === 'expired') {
      await clearNativineGoogleSession(deps);
    }
    const tokenErr: any = new Error('Could not obtain a valid Google verification token. Please try again.');
    tokenErr.code =
      tokenCheck.reason === 'expired' ? 'auth/id-token-expired' : 'auth/invalid-credential';
    throw tokenErr;
  }

  const buildCredential = deps?.buildGoogleCredentialFn || GoogleAuthProvider.credential;
  const doReauthWithCred = deps?.reauthenticateWithCredentialFn || reauthenticateWithCredential;
  const credential = buildCredential(tokenCheck.idToken);
  return doReauthWithCred(user, credential);
}

/**
 * Signs out of Firebase Auth and (when inside Nativine) clears the native Google Sign-In session
 * so users can choose a different Google account next time.
 */
export async function signOutUnified(
  auth: Auth,
  deps?: Pick<NativineAuthDeps, 'bridge' | 'signOutFn'>
): Promise<void> {
  const doSignOut = deps?.signOutFn || signOut;
  await Promise.allSettled([doSignOut(auth), clearNativineGoogleSession(deps)]);
}
