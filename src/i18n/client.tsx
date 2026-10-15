"use client";

import { createContext, useContext, useMemo } from "react";
import { translate, type Locale, type Translate } from "./index";

const Ctx = createContext<{ locale: Locale; messages: Record<string, string> }>({ locale: "en", messages: {} });

export function I18nProvider({ locale, messages, children }: { locale: Locale; messages: Record<string, string>; children: React.ReactNode }) {
  const value = useMemo(() => ({ locale, messages }), [locale, messages]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export const useLocale = (): Locale => useContext(Ctx).locale;

/** `const t = useT();` then `t("Sign in")`. Same texts and the same fallback to English as the server. */
export function useT(): Translate {
  const { locale, messages } = useContext(Ctx);
  return useMemo<Translate>(() => (text, vars) => {
    if (locale === "en") return translate("en", text, vars);
    const found = messages[text] ?? text;
    return vars ? found.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m)) : found;
  }, [locale, messages]);
}
