import React, {
  createContext,
  useContext,
  useState,
  useEffect,
  useMemo,
  useCallback,
} from 'react';
import { SupportedLanguage, TranslationSchema } from './types';
import { translations } from './translations';
import { useAuth } from '../contexts/AuthContext';
import {
  getUserLanguagePreference,
  getCurrentBusiness,
  saveUserLanguagePreference,
} from '../lib/api';

interface LanguageContextType {
  language: SupportedLanguage;
  setLanguage: (lang: SupportedLanguage) => void;
  languageReady: boolean;
  refreshLanguagePreference: () => Promise<void>;
  t: TranslationSchema;
}

const STORAGE_KEY = 'dhaanyaos_language';

const LanguageContext = createContext<LanguageContextType | undefined>(undefined);

function isSupportedLanguage(val: unknown): val is SupportedLanguage {
  return val === 'en' || val === 'hi' || val === 'mr';
}

export const LanguageProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user, loading: authLoading } = useAuth();

  const [language, setLanguageState] = useState<SupportedLanguage>(() => {
    try {
      const stored = localStorage.getItem(STORAGE_KEY);
      if (isSupportedLanguage(stored)) {
        return stored;
      }
    } catch {
      // Ignore localStorage errors (e.g., privacy mode)
    }
    return 'en';
  });

  const [languageReady, setLanguageReady] = useState<boolean>(false);

  const resolveAuthenticatedLanguage = useCallback(async () => {
    if (authLoading) return;

    if (!user) {
      // Unauthenticated: use pre-login localStorage or 'en'
      try {
        const stored = localStorage.getItem(STORAGE_KEY);
        if (isSupportedLanguage(stored)) {
          setLanguageState(stored);
        } else {
          setLanguageState('en');
        }
      } catch {
        setLanguageState('en');
      }
      setLanguageReady(true);
      return;
    }

    // Authenticated priority:
    // 1. Authenticated user's explicit user_profiles.preferred_language
    // 2. Current business's default_language
    // 3. English ('en') fallback
    try {
      const [profileLang, businessStatus] = await Promise.all([
        getUserLanguagePreference().catch(() => null),
        getCurrentBusiness().catch(() => null),
      ]);

      let resolved: SupportedLanguage = 'en';
      if (isSupportedLanguage(profileLang)) {
        resolved = profileLang;
      } else if (isSupportedLanguage(businessStatus?.business?.defaultLanguage)) {
        resolved = businessStatus!.business!.defaultLanguage;
      }

      setLanguageState(resolved);
      try {
        localStorage.setItem(STORAGE_KEY, resolved);
      } catch {
        // Ignore localStorage errors
      }
    } catch {
      // Fallback safely to English on unexpected failure
      setLanguageState('en');
    } finally {
      setLanguageReady(true);
    }
  }, [user, authLoading]);

  useEffect(() => {
    setLanguageReady(false);
    resolveAuthenticatedLanguage();
  }, [resolveAuthenticatedLanguage]);

  const setLanguage = useCallback(
    (lang: SupportedLanguage) => {
      setLanguageState(lang);
      try {
        localStorage.setItem(STORAGE_KEY, lang);
      } catch {
        // Ignore localStorage errors
      }

      if (user) {
        saveUserLanguagePreference(lang).catch((err) => {
          console.warn('[LanguageContext] Failed to persist language preference:', err);
        });
      }
    },
    [user]
  );

  useEffect(() => {
    document.documentElement.lang = language;
  }, [language]);

  const t = useMemo(() => translations[language], [language]);

  const value = useMemo(
    () => ({
      language,
      setLanguage,
      languageReady,
      refreshLanguagePreference: resolveAuthenticatedLanguage,
      t,
    }),
    [language, setLanguage, languageReady, resolveAuthenticatedLanguage, t]
  );

  return <LanguageContext.Provider value={value}>{children}</LanguageContext.Provider>;
};

export const useTranslation = (): LanguageContextType => {
  const context = useContext(LanguageContext);
  if (!context) {
    throw new Error('useTranslation must be used within a LanguageProvider');
  }
  return context;
};
