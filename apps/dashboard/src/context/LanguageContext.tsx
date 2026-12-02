import React, { createContext, useContext, useState, useEffect } from 'react';
import en from '../locales/en.json';
import ar from '../locales/ar.json';

type Locale = 'en' | 'ar';

interface LanguageContextType {
  locale: Locale;
  isRtl: boolean;
  setLocale: (locale: Locale) => void;
  toggleLocale: () => void;
  t: (path: string, fallback?: string) => string;
  formatCurrency: (amount: number, currency?: string) => string;
  formatDateTime: (dateString: string | Date) => string;
  getLocalizedText: (obj?: { en?: string; ar?: string }) => string;
}

const translations: Record<Locale, any> = { en, ar };

const LanguageContext = createContext<LanguageContextType | undefined>(undefined);

export const LanguageProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [locale, setLocaleState] = useState<Locale>(() => {
    const saved = localStorage.getItem('dashboard_locale') as Locale;
    return saved === 'ar' ? 'ar' : 'en';
  });

  const isRtl = locale === 'ar';

  useEffect(() => {
    localStorage.setItem('dashboard_locale', locale);
    document.documentElement.dir = isRtl ? 'rtl' : 'ltr';
    document.documentElement.lang = locale;
  }, [locale, isRtl]);

  const setLocale = (newLocale: Locale) => {
    setLocaleState(newLocale);
  };

  const toggleLocale = () => {
    setLocaleState((prev) => (prev === 'en' ? 'ar' : 'en'));
  };

  const t = (path: string, fallback: string = ''): string => {
    const parts = path.split('.');
    let current = translations[locale];
    for (const part of parts) {
      if (current && typeof current === 'object' && part in current) {
        current = current[part];
      } else {
        // Fallback to English translation
        let enCurrent = translations.en;
        for (const p of parts) {
          if (enCurrent && typeof enCurrent === 'object' && p in enCurrent) {
            enCurrent = enCurrent[p];
          } else {
            return fallback || path;
          }
        }
        return typeof enCurrent === 'string' ? enCurrent : (fallback || path);
      }
    }
    return typeof current === 'string' ? current : (fallback || path);
  };

  const formatCurrency = (amount: number, currency: string = 'KWD'): string => {
    const safe = typeof amount === 'number' && !isNaN(amount) ? amount : 0;
    const code = (currency || 'KWD').trim().toUpperCase();
    if (code === 'KWD') {
      const rounded = Math.round(Number((safe * 1000).toFixed(6))) / 1000;
      return `${rounded.toFixed(3)} KD`;
    }
    if (code === 'EGP') {
      return `${safe.toFixed(2)} ${locale === 'ar' ? 'ج.م' : 'EGP'}`;
    }
    return `${safe.toFixed(2)} ${code}`;
  };

  const formatDateTime = (dateString: string | Date): string => {
    const date = new Date(dateString);
    return new Intl.DateTimeFormat(locale === 'ar' ? 'ar-PS' : 'en-US', {
      dateStyle: 'medium',
      timeStyle: 'short'
    }).format(date);
  };

  const getLocalizedText = (obj?: { en?: string; ar?: string }): string => {
    if (!obj) return '';
    if (locale === 'ar' && obj.ar && obj.ar.trim()) {
      return obj.ar;
    }
    return obj.en || obj.ar || '';
  };

  return (
    <LanguageContext.Provider
      value={{
        locale,
        isRtl,
        setLocale,
        toggleLocale,
        t,
        formatCurrency,
        formatDateTime,
        getLocalizedText
      }}
    >
      {children}
    </LanguageContext.Provider>
  );
};

export const useLanguage = () => {
  const context = useContext(LanguageContext);
  if (!context) {
    throw new Error('useLanguage must be used within a LanguageProvider');
  }
  return context;
};
