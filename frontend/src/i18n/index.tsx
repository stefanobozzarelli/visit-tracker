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

const isLang = (v: any): v is Lang => v === 'it' || v === 'en' || v === 'zh';

/**
 * Page texts: one file per page in ./pages/<Page>.ts exporting `en` and `zh`. Their keys are the
 * Italian text itself, so `tr('Nuovo cliente')` shows the Italian text when a translation is missing.
 */
const pageDicts = import.meta.glob<{ en?: Dict; zh?: Dict }>('./pages/*.ts', { eager: true });
const merged = (l: 'en' | 'zh', base: Dict): Dict =>
  Object.values(pageDicts).reduce<Dict>((acc, m) => Object.assign(acc, m[l] || {}), { ...base });

const DICTS: Record<Lang, Dict> = { it, en: merged('en', en), zh: merged('zh', zh) };

const fill = (s: string, vars?: Record<string, string | number>) => {
  if (vars) for (const [k, v] of Object.entries(vars)) s = s.split(`{${k}}`).join(String(v));
  return s;
};

// Current language for tr(), usable anywhere (also outside components)
let currentLang: Lang = (() => {
  try { const v = localStorage.getItem('lang'); return isLang(v) ? v : 'it'; } catch { return 'it'; }
})();

/**
 * Text in the current language. `key` is the Italian text (or a dotted key of texts.ts):
 * tr('Nuovo cliente'), tr('{n} clienti', { n: 3 }).
 */
export const tr = (key: string, vars?: Record<string, string | number>): string =>
  fill(DICTS[currentLang][key] ?? it[key] ?? key, vars);

type I18n = { lang: Lang; setLang: (l: Lang) => Promise<void>; t: (key: string, vars?: Record<string, string | number>) => string };
const I18nContext = createContext<I18n | null>(null);

const readStored = (): Lang | null => {
  try { const v = localStorage.getItem('lang'); return isLang(v) ? v : null; } catch { return null; }
};

export const I18nProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user } = useAuth();
  const [lang, setLangState] = useState<Lang>(() => readStored() || 'it');
  currentLang = lang;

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

  const t = useCallback((key: string, vars?: Record<string, string | number>) =>
    fill(DICTS[lang][key] ?? it[key] ?? key, vars), [lang]);

  const value = useMemo(() => ({ lang, setLang, t }), [lang, setLang, t]);
  // Keyed by language: changing it redraws every page, also the ones that use tr()
  return <I18nContext.Provider value={value}><React.Fragment key={lang}>{children}</React.Fragment></I18nContext.Provider>;
};

/** Texts of the current language: t('menu.offers'), t('page.dashboard.welcome', { name }) */
export function useT() {
  const ctx = useContext(I18nContext);
  if (!ctx) return { lang: 'it' as Lang, setLang: async (_l: Lang) => {}, t: (k: string, _v?: Record<string, string | number>) => it[k] ?? k };
  return ctx;
}
