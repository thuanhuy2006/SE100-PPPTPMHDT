'use client';
import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { en } from './en';
import { vi, type Dictionary } from './vi';

export type Lang = 'vi' | 'en';

const DICTIONARIES: Record<Lang, Dictionary> = { vi, en };
const STORAGE_KEY = 'lang';

/** Ngôn ngữ hiện tại cho code ngoài React (vd: formatter trong src/lib). Cập nhật bởi LanguageProvider. */
let currentLang: Lang = 'vi';
export const getCurrentLang = (): Lang => currentLang;
export const getDictionary = (lang: Lang = currentLang): Dictionary => DICTIONARIES[lang];

interface LanguageContextType {
  lang: Lang;
  setLang: (lang: Lang) => void;
  t: Dictionary;
}

const LanguageContext = createContext<LanguageContextType | undefined>(undefined);

export function LanguageProvider({ children }: { children: React.ReactNode }) {
  const [lang, setLangState] = useState<Lang>('vi');

  useEffect(() => {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved === 'en' || saved === 'vi') setLangState(saved);
  }, []);

  useEffect(() => {
    currentLang = lang;
    document.documentElement.lang = lang;
  }, [lang]);

  const setLang = useCallback((next: Lang) => {
    currentLang = next;
    setLangState(next);
    localStorage.setItem(STORAGE_KEY, next);
  }, []);

  return (
    <LanguageContext.Provider value={{ lang, setLang, t: DICTIONARIES[lang] }}>
      {children}
    </LanguageContext.Provider>
  );
}

export function useLanguage(): LanguageContextType {
  const ctx = useContext(LanguageContext);
  if (!ctx) throw new Error('useLanguage must be used within a LanguageProvider');
  return ctx;
}
