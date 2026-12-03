import { useMemo } from "react";
import { create } from "zustand";
import { zhCN } from "./locales/zh-CN";

export type Language = "en" | "zh-CN";

export const LANGUAGES: { value: Language; label: string; nativeLabel: string }[] = [
  { value: "zh-CN", label: "Chinese (Simplified)", nativeLabel: "简体中文" },
  { value: "en", label: "English", nativeLabel: "English" },
];

interface I18nState {
  language: Language;
  setLanguage: (lang: Language) => void;
}

export const useI18nStore = create<I18nState>((set) => ({
  language: "zh-CN",
  setLanguage: (lang) => set({ language: lang }),
}));

type Params = Record<string, string | number>;

const DICTS: Record<Language, Record<string, string> | undefined> = {
  en: undefined, // English is the source language: keys are English text
  "zh-CN": zhCN,
};

function interpolate(text: string, params?: Params): string {
  if (!params) return text;
  let result = text;
  for (const [key, value] of Object.entries(params)) {
    result = result.split(`{${key}}`).join(String(value));
  }
  return result;
}

/**
 * Translate a UI string. The key is the English source text (with optional
 * `{placeholder}` tokens). Falls back to the key itself when the current
 * language is English or when no translation exists yet.
 */
export function t(key: string, params?: Params): string {
  const lang = useI18nStore.getState().language;
  const dict = DICTS[lang];
  const text = dict?.[key] ?? key;
  return interpolate(text, params);
}

export type TFunction = (key: string, params?: Params) => string;

function makeT(lang: Language): TFunction {
  const dict = DICTS[lang];
  return (key, params) => interpolate(dict?.[key] ?? key, params);
}

/**
 * React hook: returns a `t` function that re-renders the component when the
 * language changes. Use in components; use plain `t()` in non-React code.
 */
export function useT(): TFunction {
  const language = useI18nStore((s) => s.language);
  return useMemo(() => makeT(language), [language]);
}

/** Change the app language and persist it to the settings database. */
export async function changeLanguage(lang: Language): Promise<void> {
  useI18nStore.getState().setLanguage(lang);
  try {
    const { setSetting } = await import("@/services/db/settings");
    await setSetting("language", lang);
  } catch {
    // Settings DB may be unavailable (tests) — keep in-memory change only
  }
}

export function getLanguage(): Language {
  return useI18nStore.getState().language;
}
