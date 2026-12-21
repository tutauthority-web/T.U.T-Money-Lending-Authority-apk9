import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { doc, updateDoc } from 'firebase/firestore';
import { db } from '../firebase';
import {
  AppLanguage,
  AppThemeMode,
  TranslationKey,
  translateKey
} from '../i18n/translations';

export const PREF_STORAGE_KEYS = {
  language: 'tut_app_language',
  theme: 'tut_app_theme',
  autoUpdate: 'tut_auto_update',
  supportLanguage: 'tut_support_language'
} as const;

export function normalizeLanguage(val: unknown): AppLanguage | null {
  return val === 'en' || val === 'bn' ? val : null;
}

export function normalizeTheme(val: unknown): AppThemeMode | null {
  return val === 'navy-gold' || val === 'pure-black' ? val : null;
}

export function readStoredLanguage(): AppLanguage {
  try {
    return normalizeLanguage(localStorage.getItem(PREF_STORAGE_KEYS.language)) || 'en';
  } catch {
    return 'en';
  }
}

export function readStoredTheme(): AppThemeMode {
  try {
    return normalizeTheme(localStorage.getItem(PREF_STORAGE_KEYS.theme)) || 'navy-gold';
  } catch {
    return 'navy-gold';
  }
}

export function readStoredAutoUpdate(): boolean {
  try {
    const raw = localStorage.getItem(PREF_STORAGE_KEYS.autoUpdate);
    if (raw === 'false') return false;
    return true;
  } catch {
    return true;
  }
}

export function applyThemeToDom(theme: AppThemeMode): void {
  if (typeof document === 'undefined') return;
  document.documentElement.dataset.theme = theme;
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) {
    meta.setAttribute('content', theme === 'pure-black' ? '#000000' : '#040814');
  }
}

export function applyLanguageToDom(lang: AppLanguage): void {
  if (typeof document === 'undefined') return;
  document.documentElement.lang = lang;
}

export interface AppPreferencesContextValue {
  language: AppLanguage;
  theme: AppThemeMode;
  autoUpdate: boolean;
  setLanguage: (lang: AppLanguage) => Promise<void>;
  setTheme: (theme: AppThemeMode) => Promise<void>;
  setAutoUpdate: (enabled: boolean) => Promise<void>;
  syncFromProfile: (
    uid: string | undefined,
    prefs: {
      preferredLanguage?: unknown;
      themeMode?: unknown;
      autoUpdateEnabled?: unknown;
    } | null | undefined
  ) => void;
  t: (key: TranslationKey) => string;
}

const AppPreferencesContext = createContext<AppPreferencesContextValue | null>(null);

export const AppPreferencesProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [language, setLanguageState] = useState<AppLanguage>(() => readStoredLanguage());
  const [theme, setThemeState] = useState<AppThemeMode>(() => readStoredTheme());
  const [autoUpdate, setAutoUpdateState] = useState<boolean>(() => readStoredAutoUpdate());

  const activeUidRef = useRef<string | null>(null);
  const lastUserChangeRef = useRef<{ language: number; theme: number; autoUpdate: number }>({
    language: 0,
    theme: 0,
    autoUpdate: 0
  });

  useEffect(() => {
    applyThemeToDom(theme);
  }, [theme]);

  useEffect(() => {
    applyLanguageToDom(language);
    try {
      localStorage.setItem(PREF_STORAGE_KEYS.supportLanguage, language);
    } catch {
      // ignore storage failure
    }
  }, [language]);

  const persistField = useCallback(async (patch: Record<string, string | boolean>) => {
    const uid = activeUidRef.current;
    if (!uid) return;
    try {
      await updateDoc(doc(db, 'users', uid), {
        ...patch,
        updatedAt: new Date().toISOString()
      });
    } catch (err) {
      console.warn('Could not persist user preference:', err);
    }
  }, []);

  const setLanguage = useCallback(
    async (next: AppLanguage) => {
      const safe: AppLanguage = next === 'bn' ? 'bn' : 'en';
      lastUserChangeRef.current.language = Date.now();
      setLanguageState(safe);
      applyLanguageToDom(safe);
      try {
        localStorage.setItem(PREF_STORAGE_KEYS.language, safe);
        localStorage.setItem(PREF_STORAGE_KEYS.supportLanguage, safe);
      } catch {
        // ignore
      }
      window.dispatchEvent(new CustomEvent('tut-language-changed', { detail: safe }));
      await persistField({ preferredLanguage: safe });
    },
    [persistField]
  );

  const setTheme = useCallback(
    async (next: AppThemeMode) => {
      const safe: AppThemeMode = next === 'pure-black' ? 'pure-black' : 'navy-gold';
      lastUserChangeRef.current.theme = Date.now();
      setThemeState(safe);
      applyThemeToDom(safe);
      try {
        localStorage.setItem(PREF_STORAGE_KEYS.theme, safe);
      } catch {
        // ignore
      }
      await persistField({ themeMode: safe });
    },
    [persistField]
  );

  const setAutoUpdate = useCallback(
    async (enabled: boolean) => {
      const safe = Boolean(enabled);
      lastUserChangeRef.current.autoUpdate = Date.now();
      setAutoUpdateState(safe);
      try {
        localStorage.setItem(PREF_STORAGE_KEYS.autoUpdate, String(safe));
      } catch {
        // ignore
      }
      await persistField({ autoUpdateEnabled: safe });
    },
    [persistField]
  );

  const syncFromProfile = useCallback(
    (
      uid: string | undefined,
      prefs:
        | {
            preferredLanguage?: unknown;
            themeMode?: unknown;
            autoUpdateEnabled?: unknown;
          }
        | null
        | undefined
    ) => {
      const prevUid = activeUidRef.current;
      activeUidRef.current = uid || null;
      if (!uid || !prefs) return;

      const isNewSession = prevUid !== uid;
      const now = Date.now();

      const cloudLang = normalizeLanguage(prefs.preferredLanguage);
      if (cloudLang && (isNewSession || now - lastUserChangeRef.current.language > 4000)) {
        setLanguageState((prev) => {
          if (prev !== cloudLang) {
            applyLanguageToDom(cloudLang);
            try {
              localStorage.setItem(PREF_STORAGE_KEYS.language, cloudLang);
              localStorage.setItem(PREF_STORAGE_KEYS.supportLanguage, cloudLang);
            } catch {
              // ignore
            }
          }
          return cloudLang;
        });
      }

      const cloudTheme = normalizeTheme(prefs.themeMode);
      if (cloudTheme && (isNewSession || now - lastUserChangeRef.current.theme > 4000)) {
        setThemeState((prev) => {
          if (prev !== cloudTheme) {
            applyThemeToDom(cloudTheme);
            try {
              localStorage.setItem(PREF_STORAGE_KEYS.theme, cloudTheme);
            } catch {
              // ignore
            }
          }
          return cloudTheme;
        });
      }

      if (
        typeof prefs.autoUpdateEnabled === 'boolean' &&
        (isNewSession || now - lastUserChangeRef.current.autoUpdate > 4000)
      ) {
        const val = prefs.autoUpdateEnabled;
        setAutoUpdateState((prev) => {
          if (prev !== val) {
            try {
              localStorage.setItem(PREF_STORAGE_KEYS.autoUpdate, String(val));
            } catch {
              // ignore
            }
          }
          return val;
        });
      }
    },
    []
  );

  const t = useCallback((key: TranslationKey) => translateKey(language, key), [language]);

  const value = useMemo<AppPreferencesContextValue>(
    () => ({
      language,
      theme,
      autoUpdate,
      setLanguage,
      setTheme,
      setAutoUpdate,
      syncFromProfile,
      t
    }),
    [language, theme, autoUpdate, setLanguage, setTheme, setAutoUpdate, syncFromProfile, t]
  );

  return <AppPreferencesContext.Provider value={value}>{children}</AppPreferencesContext.Provider>;
};

export function useAppPreferences(): AppPreferencesContextValue {
  const ctx = useContext(AppPreferencesContext);
  if (!ctx) {
    // Safe fallback if rendered outside provider (e.g. isolated unit test)
    return {
      language: 'en',
      theme: 'navy-gold',
      autoUpdate: true,
      setLanguage: async () => {},
      setTheme: async () => {},
      setAutoUpdate: async () => {},
      syncFromProfile: () => {},
      t: (key) => translateKey('en', key)
    };
  }
  return ctx;
}
