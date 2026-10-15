"use client";

import { useTransition } from "react";
import { setLocaleAction } from "@/i18n/actions";
import { useLocale, useT } from "@/i18n/client";
import { LOCALES } from "@/i18n";

/** Two small buttons, one per language. The current one is marked. */
export function LanguageSwitch({ className = "" }: { className?: string }) {
  const locale = useLocale();
  const t = useT();
  const [pending, start] = useTransition();
  return (
    <div className={`lang ${className}`} role="group" aria-label={t("Language")}>
      {LOCALES.map((l) => (
        <button key={l.code} type="button" lang={l.code} aria-pressed={l.code === locale} disabled={pending} className={l.code === locale ? "on" : ""} onClick={() => start(() => setLocaleAction(l.code))}>{l.label}</button>
      ))}
    </div>
  );
}
