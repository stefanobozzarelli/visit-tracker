import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { apiService } from '../services/api';
import { it, en, zh, Dict } from './texts';

/**
 * Languages of the app. Every user picks one in the Profile (saved on the user, so it follows
 * them on every device). Texts are looked up by key; a key missing in a language falls back to
 * Italian, then to the key itself, so pages can be translated a little at a time.
 */
export type Lang = 'it' | 'en' | 'zh';
export const LANGUAGES: { value: Lang; label: string }[] = [
  { value: 'it', label: 'Italiano' },
  { value: 'en', label: 'English' },
  { value: 'zh', label: '中文' },
];

const DICTS: Record<Lang, Dict> = { it, en, zh };
const isLang = (v: any): v is Lang => v === 'it' || v === 'en' || v === 'zh';

type I18n = { lang: Lang; setLang: (l: Lang) => Promise<void>; t: (key: string, vars?: Record<string, string | number>) => string };
const I18nContext = createContext<I18n | null>(null);

const readStored = (): Lang | null => {
  try { const v = localStorage.getItem('lang'); return isLang(v) ? v : null; } catch { return null; }
};

export const I18nProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user } = useAuth();
  const [lang, setLangState] = useState<Lang>(() => readStored() || 'it');

  // The language saved on the user wins (it follows them on every device)
  useEffect(() => {
    const l = (user as any)?.language;
    if (isLang(l)) { setLangState(l); try { localStorage.setItem('lang', l); } catch { /* ignore */ } }
  }, [user]);

  useEffect(() => { document.documentElement.lang = lang === 'zh' ? 'zh-CN' : lang; }, [lang]);

  const setLang = useCallback(async (l: Lang) => {
    setLangState(l);
    try {
      localStorage.setItem('lang', l);
      const stored = localStorage.getItem('user');
      if (stored) localStorage.setItem('user', JSON.stringify({ ...JSON.parse(stored), language: l }));
    } catch { /* ignore */ }
    await apiService.updateProfile({ language: l });
  }, []);

  const t = useCallback((key: string, vars?: Record<string, string | number>) => {
    let s = DICTS[lang][key] ?? it[key] ?? key;
    if (vars) for (const [k, v] of Object.entries(vars)) s = s.split(`{${k}}`).join(String(v));
    return s;
  }, [lang]);

  const value = useMemo(() => ({ lang, setLang, t }), [lang, setLang, t]);
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
};

/** Texts of the current language: t('menu.offers'), t('page.dashboard.welcome', { name }) */
export function useT() {
  const ctx = useContext(I18nContext);
  if (!ctx) return { lang: 'it' as Lang, setLang: async (_l: Lang) => {}, t: (k: string, _v?: Record<string, string | number>) => it[k] ?? k };
  return ctx;
}
