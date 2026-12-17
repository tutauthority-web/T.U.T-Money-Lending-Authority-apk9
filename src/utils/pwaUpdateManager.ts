import { useCallback, useEffect, useRef, useState } from 'react';
import { doc, getDoc, onSnapshot } from 'firebase/firestore';
import { db } from '../firebase';
import { getRootServiceWorkerRegistration } from '../services/pushNotifications';
import {
  APP_VERSION,
  AppUpdatePolicy,
  UpdateLevel,
  evaluateUpdatePolicy,
} from '../config/appVersion';

const CHECK_INTERVAL_MS = 30 * 60 * 1000; // 30 minutes
const FOCUS_DEBOUNCE_MS = 30 * 1000; // Avoid spamming update checks on rapid tab toggles
const DISMISSED_VERSION_KEY = 'tut_pwa_dismissed_version';
const LAST_RELOAD_TS_KEY = 'tut_pwa_last_reload_ts';

export type UpdateProgressStage = 'idle' | 'downloading' | 'installing';

export interface UsePwaUpdateOptions {
  isAuthenticated: boolean;
  isBusyTransaction: boolean;
  isOffline: boolean;
}

export interface PwaUpdateState {
  runningVersion: string;
  level: UpdateLevel;
  targetVersion: string;
  changelog: string[];
  maintenanceMessage?: string;
  isModalOpen: boolean;
  progressStage: UpdateProgressStage;
  progressPercent: number;
  hasWaitingWorker: boolean;
  applyUpdateNow: () => Promise<void>;
  dismissRecommended: () => void;
  checkForUpdatesNow: () => Promise<void>;
}

/**
 * Checks whether the user is currently typing or has unsaved form entries on screen
 * so updates never interrupt loan, deposit, repayment, or profile inputs.
 */
export function hasActiveFormActivity(): boolean {
  if (typeof document === 'undefined') return false;

  const active = document.activeElement as HTMLElement | null;
  if (active) {
    const tag = active.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || active.isContentEditable) {
      const inputType = (active as HTMLInputElement).type?.toLowerCase() || '';
      const placeholder = (active as HTMLInputElement).placeholder?.toLowerCase() || '';
      // Ignore pure alert search filter bar if unfocused later, but if actively typing, it IS busy
      if (inputType !== 'hidden' && !(placeholder.includes('filter') && !active.matches(':focus'))) {
        return true;
      }
    }
  }

  const formFields = document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>(
    'form input:not([type="hidden"]):not([type="checkbox"]):not([type="radio"]):not([type="submit"]):not([type="button"]):not([disabled]):not([readonly]), form textarea:not([disabled]):not([readonly])'
  );
  for (let i = 0; i < formFields.length; i++) {
    const field = formFields[i];
    if (field.offsetParent === null) continue; // hidden DOM branch
    if (field.value && field.value.trim().length > 0) {
      return true;
    }
  }

  return false;
}

function getDismissedVersion(): string | null {
  try {
    return localStorage.getItem(DISMISSED_VERSION_KEY);
  } catch {
    return null;
  }
}

function setDismissedVersion(version: string): void {
  try {
    localStorage.setItem(DISMISSED_VERSION_KEY, version);
  } catch {
    // ignore storage limits
  }
}

function canTriggerReloadNow(): boolean {
  try {
    const raw = sessionStorage.getItem(LAST_RELOAD_TS_KEY);
    if (raw) {
      const elapsed = Date.now() - Number(raw);
      if (Number.isFinite(elapsed) && elapsed < 15_000) {
        return false;
      }
    }
    sessionStorage.setItem(LAST_RELOAD_TS_KEY, String(Date.now()));
  } catch {
    // proceed if sessionStorage blocked
  }
  return true;
}

export function usePwaUpdate({
  isAuthenticated,
  isBusyTransaction,
  isOffline,
}: UsePwaUpdateOptions): PwaUpdateState {
  const [policy, setPolicy] = useState<AppUpdatePolicy | null>(null);
  const [hasWaitingWorker, setHasWaitingWorker] = useState(false);
  const [dismissedVersion, setDismissedVersionState] = useState<string | null>(() =>
    getDismissedVersion()
  );
  const [progressStage, setProgressStage] = useState<UpdateProgressStage>('idle');
  const [progressPercent, setProgressPercent] = useState(0);
  const [, setFormFocusTick] = useState(0);

  const regRef = useRef<ServiceWorkerRegistration | null>(null);
  const reloadingRef = useRef(false);
  const lastCheckTsRef = useRef(0);
  const bootAutoAppliedRef = useRef(false);
  const mountTsRef = useRef(Date.now());
  const isBusyRef = useRef(isBusyTransaction);

  useEffect(() => {
    isBusyRef.current = isBusyTransaction;
  }, [isBusyTransaction]);

  const performSafeSingleReload = useCallback(() => {
    if (reloadingRef.current) return;
    if (!canTriggerReloadNow()) return;
    reloadingRef.current = true;
    window.location.reload();
  }, []);

  const activateWaitingWorker = useCallback(
    async (reg: ServiceWorkerRegistration | null) => {
      if (!reg?.waiting) return false;
      reg.waiting.postMessage({ type: 'SKIP_WAITING' });
      return true;
    },
    []
  );

  // Subscribe to Firestore appConfig/update policy when authenticated; fail open on any error
  useEffect(() => {
    if (!isAuthenticated || isOffline) {
      return;
    }

    let unsubscribed = false;
    const policyRef = doc(db, 'appConfig', 'update');

    // Initial non-blocking getDoc fetch + live listener
    getDoc(policyRef)
      .then((snap) => {
        if (!unsubscribed && snap.exists()) {
          setPolicy(snap.data() as AppUpdatePolicy);
        }
      })
      .catch(() => {
        // Fail open: keep policy as null/previous and never block the user
      });

    const unsub = onSnapshot(
      policyRef,
      (snap) => {
        if (unsubscribed) return;
        if (snap.exists()) {
          setPolicy(snap.data() as AppUpdatePolicy);
        } else {
          setPolicy(null);
        }
      },
      () => {
        // Fail open cleanly if offline or network interrupted
      }
    );

    return () => {
      unsubscribed = true;
      unsub();
    };
  }, [isAuthenticated, isOffline]);

  const checkForUpdatesNow = useCallback(async () => {
    if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return;
    if (typeof navigator !== 'undefined' && !navigator.onLine) return;

    const now = Date.now();
    lastCheckTsRef.current = now;

    try {
      const reg = regRef.current || (await getRootServiceWorkerRegistration());
      if (!reg) return;
      regRef.current = reg;

      await reg.update().catch(() => {});

      if (reg.waiting) {
        setHasWaitingWorker(true);
      }

      if (isAuthenticated) {
        try {
          const snap = await getDoc(doc(db, 'appConfig', 'update'));
          if (snap.exists()) {
            setPolicy(snap.data() as AppUpdatePolicy);
          }
        } catch {
          // Fail open
        }
      }
    } catch {
      // Fail open cleanly
    }
  }, [isAuthenticated]);

  // Register SW listeners, controllerchange single-reload, boot waiting auto-apply, and 30m polling
  useEffect(() => {
    if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return;

    let disposed = false;
    let awaitingExplicitReload = false;

    const onControllerChange = () => {
      if (disposed || reloadingRef.current) return;
      // Never unexpectedly reload mid-form unless it was a cold-boot apply or explicit confirmation
      const elapsedSinceBoot = Date.now() - mountTsRef.current;
      if (!awaitingExplicitReload && (elapsedSinceBoot > 8000 || isBusyRef.current || hasActiveFormActivity())) {
        return;
      }
      performSafeSingleReload();
    };

    navigator.serviceWorker.addEventListener('controllerchange', onControllerChange);

    const trackInstallingWorker = (worker: ServiceWorker, reg: ServiceWorkerRegistration) => {
      const onState = () => {
        if (disposed) return;
        if (worker.state === 'installed' && navigator.serviceWorker.controller) {
          // New SW downloaded silently and is now waiting in background
          setHasWaitingWorker(Boolean(reg.waiting));
        }
      };
      worker.addEventListener('statechange', onState);
    };

    const init = async () => {
      const reg = await getRootServiceWorkerRegistration();
      if (disposed || !reg) return;
      regRef.current = reg;

      // Listen for future updates downloaded in background
      if (reg.installing) {
        trackInstallingWorker(reg.installing, reg);
      }
      reg.addEventListener('updatefound', () => {
        if (reg.installing) {
          trackInstallingWorker(reg.installing, reg);
        }
      });

      // Next-launch auto-apply: if a waiting SW was already downloaded in a prior session
      // (either a silent update or a recommended update where user tapped "পরে"),
      // apply it automatically right on launch before user fills any forms!
      if (reg.waiting && !bootAutoAppliedRef.current) {
        bootAutoAppliedRef.current = true;
        setHasWaitingWorker(true);

        if (!isBusyRef.current && !hasActiveFormActivity()) {
          awaitingExplicitReload = true;
          await activateWaitingWorker(reg);
          return;
        }
      }

      // Check for new updates right on launch
      await checkForUpdatesNow();
    };

    init();

    // Check every 30 minutes while open
    const intervalId = window.setInterval(() => {
      if (!disposed) {
        checkForUpdatesNow();
      }
    }, CHECK_INTERVAL_MS);

    // Check when returning to foreground (visibilitychange & focus, debounced)
    const handleForegroundCheck = () => {
      if (disposed) return;
      if (document.visibilityState && document.visibilityState !== 'visible') return;
      if (Date.now() - lastCheckTsRef.current < FOCUS_DEBOUNCE_MS) return;
      checkForUpdatesNow();
    };

    document.addEventListener('visibilitychange', handleForegroundCheck);
    window.addEventListener('focus', handleForegroundCheck);

    const handleFocusChange = () => {
      if (!disposed) {
        setFormFocusTick((t) => (t + 1) % 100000);
      }
    };
    document.addEventListener('focusin', handleFocusChange);
    document.addEventListener('focusout', handleFocusChange);

    // Expose controller-change flag helper via ref event
    const handleExplicitUpdateStart = () => {
      awaitingExplicitReload = true;
    };
    window.addEventListener('tut-pwa-explicit-update', handleExplicitUpdateStart);

    return () => {
      disposed = true;
      window.clearInterval(intervalId);
      navigator.serviceWorker.removeEventListener('controllerchange', onControllerChange);
      document.removeEventListener('visibilitychange', handleForegroundCheck);
      window.removeEventListener('focus', handleForegroundCheck);
      document.removeEventListener('focusin', handleFocusChange);
      document.removeEventListener('focusout', handleFocusChange);
      window.removeEventListener('tut-pwa-explicit-update', handleExplicitUpdateStart);
    };
  }, [activateWaitingWorker, checkForUpdatesNow, performSafeSingleReload]);

  const evaluation = evaluateUpdatePolicy(APP_VERSION, policy, hasWaitingWorker);

  const dismissRecommended = useCallback(() => {
    if (evaluation.level !== 'recommended') return;
    const versionToDismiss = evaluation.targetVersion;
    setDismissedVersion(versionToDismiss);
    setDismissedVersionState(versionToDismiss);
  }, [evaluation.level, evaluation.targetVersion]);

  const applyUpdateNow = useCallback(async () => {
    if (progressStage !== 'idle') return;
    window.dispatchEvent(new CustomEvent('tut-pwa-explicit-update'));

    setProgressStage('downloading');
    setProgressPercent(22);

    try {
      const reg = regRef.current || (await getRootServiceWorkerRegistration());
      if (reg) {
        regRef.current = reg;
        await reg.update().catch(() => {});
        setProgressPercent(48);

        // If a new SW is actively downloading right now, wait briefly for it to reach 'installed'
        if (reg.installing) {
          await new Promise<void>((resolve) => {
            const worker = reg.installing!;
            const timer = window.setTimeout(resolve, 6000);
            const onChange = () => {
              if (worker.state === 'installed' || worker.state === 'activated' || worker.state === 'redundant') {
                worker.removeEventListener('statechange', onChange);
                window.clearTimeout(timer);
                resolve();
              }
            };
            worker.addEventListener('statechange', onChange);
          });
        }
      }

      setProgressStage('installing');
      setProgressPercent(78);

      const activeReg = regRef.current || (await navigator.serviceWorker?.getRegistration('/'));
      if (activeReg?.waiting) {
        activeReg.waiting.postMessage({ type: 'SKIP_WAITING' });
        // Give controllerchange listener a short window to fire naturally before fallback reload
        window.setTimeout(() => {
          setProgressPercent(100);
          performSafeSingleReload();
        }, 2200);
        return;
      }

      // If no waiting worker (e.g., server CDN already serving fresh assets / SW already active),
      // gently transition bar and reload once cleanly without clearing auth session.
      window.setTimeout(() => {
        setProgressPercent(100);
        window.setTimeout(() => {
          performSafeSingleReload();
        }, 350);
      }, 650);
    } catch {
      performSafeSingleReload();
    }
  }, [performSafeSingleReload, progressStage]);

  // Determine whether modal should display right now:
  // - Silent: NEVER shows popup/banner.
  // - Recommended: show ONLY if not already dismissed for targetVersion AND user is not actively mid-transaction/form.
  // - Mandatory: always show unless actively typing/processing in-flight checkout (blocks app use once ready).
  // - If update progress is running ('downloading' | 'installing'), keep modal open cleanly.
  const isActivelyUpdating = progressStage !== 'idle';
  const formBlocked = isBusyTransaction || hasActiveFormActivity();

  let isModalOpen = false;
  if (isActivelyUpdating) {
    isModalOpen = true;
  } else if (!isOffline && evaluation.level === 'mandatory' && !formBlocked) {
    isModalOpen = true;
  } else if (
    !isOffline &&
    evaluation.level === 'recommended' &&
    dismissedVersion !== evaluation.targetVersion &&
    !formBlocked
  ) {
    isModalOpen = true;
  }

  return {
    runningVersion: APP_VERSION,
    level: evaluation.level,
    targetVersion: evaluation.targetVersion,
    changelog: evaluation.changelog,
    maintenanceMessage: evaluation.maintenanceMessage,
    isModalOpen,
    progressStage,
    progressPercent,
    hasWaitingWorker,
    applyUpdateNow,
    dismissRecommended,
    checkForUpdatesNow,
  };
}
