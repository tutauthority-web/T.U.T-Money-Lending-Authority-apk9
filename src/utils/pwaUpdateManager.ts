import { useCallback, useEffect, useRef, useState } from 'react';
import { doc, getDoc, onSnapshot } from 'firebase/firestore';
import { db } from '../firebase';
import { getRootServiceWorkerRegistration } from '../services/pushNotifications';
import {
  APP_BUILD,
  APP_VERSION,
  APP_VERSION_DISPLAY,
  AppUpdatePolicy,
  BumpType,
  RemoteReleaseMeta,
  UpdateLevel,
  evaluateUpdatePolicy,
  isValidSemVer,
} from '../config/appVersion';

const CHECK_INTERVAL_MS = 30 * 60 * 1000; // 30 minutes
const FOCUS_DEBOUNCE_MS = 30 * 1000; // Avoid spamming update checks on rapid tab toggles
const DISMISSED_RELEASE_KEY = 'tut_pwa_dismissed_release';
const LAST_RELOAD_TS_KEY = 'tut_pwa_last_reload_ts';

export type UpdateProgressStage = 'idle' | 'downloading' | 'installing';

export interface UsePwaUpdateOptions {
  isAuthenticated: boolean;
  isBusyTransaction: boolean;
  isOffline: boolean;
}

export interface PwaUpdateState {
  runningVersion: string;
  runningBuild: number;
  runningDisplay: string;
  level: UpdateLevel;
  bumpType: BumpType;
  targetVersion: string;
  targetBuild: number;
  whatsNew?: string;
  changelog: string[];
  maintenanceMessage?: string;
  isModalOpen: boolean;
  progressStage: UpdateProgressStage;
  progressPercent: number;
  hasWaitingWorker: boolean;
  isBannerVisible: boolean;
  dismissBanner: () => void;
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
    if (field.offsetParent === null) continue;
    if (field.value && field.value.trim().length > 0) {
      return true;
    }
  }

  return false;
}

function getDismissedRelease(): string | null {
  try {
    return (
      localStorage.getItem(DISMISSED_RELEASE_KEY) ||
      localStorage.getItem('tut_pwa_dismissed_version')
    );
  } catch {
    return null;
  }
}

function setDismissedRelease(releaseKey: string): void {
  try {
    localStorage.setItem(DISMISSED_RELEASE_KEY, releaseKey);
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

async function fetchRemoteReleaseMeta(): Promise<RemoteReleaseMeta | null> {
  if (typeof fetch !== 'function') return null;
  try {
    const res = await fetch(`/version.json?t=${Date.now()}`, { cache: 'no-store' });
    if (!res.ok) return null;
    const data = (await res.json()) as Partial<RemoteReleaseMeta>;
    if (!data || !isValidSemVer(data.version) || typeof data.build !== 'number') {
      return null;
    }
    return {
      version: data.version.trim(),
      build: Math.trunc(data.build),
      bumpType: data.bumpType,
      minSupportedBuild: typeof data.minSupportedBuild === 'number' ? Math.trunc(data.minSupportedBuild) : 0,
      whatsNew: typeof data.whatsNew === 'string' ? data.whatsNew.trim() : undefined,
    };
  } catch {
    return null;
  }
}

export function usePwaUpdate({
  isAuthenticated,
  isBusyTransaction,
  isOffline,
}: UsePwaUpdateOptions): PwaUpdateState {
  const [policy, setPolicy] = useState<AppUpdatePolicy | null>(null);
  const [remoteRelease, setRemoteRelease] = useState<RemoteReleaseMeta | null>(null);
  const [hasWaitingWorker, setHasWaitingWorker] = useState(false);
  const [dismissedRelease, setDismissedReleaseState] = useState<string | null>(() =>
    getDismissedRelease()
  );
  const [dismissedBannerKey, setDismissedBannerKey] = useState<string | null>(null);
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
    if (typeof window === 'undefined') return;
    if (typeof navigator !== 'undefined' && !navigator.onLine) return;

    const now = Date.now();
    lastCheckTsRef.current = now;

    try {
      const latestRemote = await fetchRemoteReleaseMeta();
      if (latestRemote) {
        setRemoteRelease(latestRemote);
      }

      if ('serviceWorker' in navigator) {
        const reg = regRef.current || (await getRootServiceWorkerRegistration());
        if (reg) {
          regRef.current = reg;
          await reg.update().catch(() => {});
          if (reg.waiting) {
            setHasWaitingWorker(true);
          }
        }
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

  // Register SW listeners, controllerchange single-reload, boot waiting auto-apply, and foreground polling
  useEffect(() => {
    if (typeof window === 'undefined') return;

    let disposed = false;
    let awaitingExplicitReload = false;

    const onControllerChange = () => {
      if (disposed || reloadingRef.current) return;
      const elapsedSinceBoot = Date.now() - mountTsRef.current;
      if (!awaitingExplicitReload && (elapsedSinceBoot > 8000 || isBusyRef.current || hasActiveFormActivity())) {
        return;
      }
      performSafeSingleReload();
    };

    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.addEventListener('controllerchange', onControllerChange);
    }

    const trackInstallingWorker = (worker: ServiceWorker, reg: ServiceWorkerRegistration) => {
      const onState = () => {
        if (disposed) return;
        if (worker.state === 'installed' && navigator.serviceWorker.controller) {
          setHasWaitingWorker(Boolean(reg.waiting));
        }
      };
      worker.addEventListener('statechange', onState);
    };

    const init = async () => {
      if ('serviceWorker' in navigator) {
        const reg = await getRootServiceWorkerRegistration();
        if (disposed) return;
        if (reg) {
          regRef.current = reg;

          if (reg.installing) {
            trackInstallingWorker(reg.installing, reg);
          }
          reg.addEventListener('updatefound', () => {
            if (reg.installing) {
              trackInstallingWorker(reg.installing, reg);
            }
          });

          // Apply any silently downloaded waiting SW immediately on cold app open before any user form
          if (reg.waiting && !bootAutoAppliedRef.current) {
            bootAutoAppliedRef.current = true;
            setHasWaitingWorker(true);

            if (!isBusyRef.current && !hasActiveFormActivity()) {
              awaitingExplicitReload = true;
              await activateWaitingWorker(reg);
              return;
            }
          }
        }
      }

      await checkForUpdatesNow();
    };

    init();

    const intervalId = window.setInterval(() => {
      if (!disposed) {
        checkForUpdatesNow();
      }
    }, CHECK_INTERVAL_MS);

    const handleForegroundCheck = () => {
      if (disposed) return;
      if (document.visibilityState && document.visibilityState !== 'visible') return;
      if (Date.now() - lastCheckTsRef.current < FOCUS_DEBOUNCE_MS) return;
      checkForUpdatesNow();
    };

    document.addEventListener('visibilitychange', handleForegroundCheck);
    window.addEventListener('focus', handleForegroundCheck);
    window.addEventListener('online', handleForegroundCheck);

    const handleFocusChange = () => {
      if (!disposed) {
        setFormFocusTick((t) => (t + 1) % 100000);
      }
    };
    document.addEventListener('focusin', handleFocusChange);
    document.addEventListener('focusout', handleFocusChange);

    const handleExplicitUpdateStart = () => {
      awaitingExplicitReload = true;
    };
    window.addEventListener('tut-pwa-explicit-update', handleExplicitUpdateStart);

    return () => {
      disposed = true;
      window.clearInterval(intervalId);
      if ('serviceWorker' in navigator) {
        navigator.serviceWorker.removeEventListener('controllerchange', onControllerChange);
      }
      document.removeEventListener('visibilitychange', handleForegroundCheck);
      window.removeEventListener('focus', handleForegroundCheck);
      window.removeEventListener('online', handleForegroundCheck);
      document.removeEventListener('focusin', handleFocusChange);
      document.removeEventListener('focusout', handleFocusChange);
      window.removeEventListener('tut-pwa-explicit-update', handleExplicitUpdateStart);
    };
  }, [activateWaitingWorker, checkForUpdatesNow, performSafeSingleReload]);

  const evaluation = evaluateUpdatePolicy(
    APP_VERSION,
    APP_BUILD,
    policy,
    hasWaitingWorker,
    remoteRelease
  );

  const releaseKey = `${evaluation.targetVersion}-b${evaluation.targetBuild}`;

  const dismissRecommended = useCallback(() => {
    if (evaluation.level !== 'recommended') return;
    setDismissedRelease(releaseKey);
    setDismissedReleaseState(releaseKey);
  }, [evaluation.level, releaseKey]);

  const dismissBanner = useCallback(() => {
    setDismissedBannerKey(releaseKey);
  }, [releaseKey]);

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
        window.setTimeout(() => {
          setProgressPercent(100);
          performSafeSingleReload();
        }, 2200);
        return;
      }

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

  const isActivelyUpdating = progressStage !== 'idle';
  const formBlocked = isBusyTransaction || hasActiveFormActivity();

  let isModalOpen = false;
  if (isActivelyUpdating) {
    isModalOpen = true;
  } else if (!isOffline && evaluation.level === 'mandatory' && !formBlocked) {
    isModalOpen = true;
  }

  const hasAvailableUpdate =
    evaluation.level === 'silent' ||
    evaluation.level === 'recommended' ||
    evaluation.targetBuild > APP_BUILD ||
    hasWaitingWorker;

  const isBannerVisible =
    !isOffline &&
    !isModalOpen &&
    !formBlocked &&
    hasAvailableUpdate &&
    dismissedBannerKey !== releaseKey;

  return {
    runningVersion: APP_VERSION,
    runningBuild: APP_BUILD,
    runningDisplay: APP_VERSION_DISPLAY,
    level: evaluation.level,
    bumpType: evaluation.bumpType,
    targetVersion: evaluation.targetVersion,
    targetBuild: evaluation.targetBuild,
    whatsNew: evaluation.whatsNew,
    changelog: evaluation.changelog,
    maintenanceMessage: evaluation.maintenanceMessage,
    isModalOpen,
    isBannerVisible,
    dismissBanner,
    progressStage,
    progressPercent,
    hasWaitingWorker,
    applyUpdateNow,
    dismissRecommended,
    checkForUpdatesNow,
  };
}
