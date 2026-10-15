import { bn } from "./bn";

export type Locale = "en" | "bn";
export const LOCALES: { code: Locale; label: string }[] = [
  { code: "en", label: "English" },
  { code: "bn", label: "বাংলা" },
];
export const DEFAULT_LOCALE: Locale = "en";
export const LOCALE_COOKIE = "meloo_locale";

const catalogs: Record<Locale, Record<string, string>> = { en: {}, bn };

export const isLocale = (v: unknown): v is Locale => v === "en" || v === "bn";

/**
 * Pick a language: the person's own choice, then the cookie (for pages before sign-in), then what the browser asks for.
 * Anything unsupported falls back to English.
 */
export function resolveLocale(opts: { user?: string | null; cookie?: string | null; acceptLanguage?: string | null }): Locale {
  if (isLocale(opts.user)) return opts.user;
  if (isLocale(opts.cookie)) return opts.cookie;
  for (const part of (opts.acceptLanguage ?? "").split(",")) {
    const tag = part.split(";")[0]!.trim().toLowerCase().slice(0, 2);
    if (isLocale(tag)) return tag;
  }
  return DEFAULT_LOCALE;
}

export type Translate = (text: string, vars?: Record<string, string | number>) => string;

/** The text in the chosen language, with {placeholders} filled in. A text with no translation shows as written (English). */
export function translate(locale: Locale, text: string, vars?: Record<string, string | number>): string {
  const found = catalogs[locale][text] ?? text;
  return vars ? found.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m)) : found;
}

export const translator = (locale: Locale): Translate => (text, vars) => translate(locale, text, vars);

/** The whole catalog for a language, to hand to client components. */
export const catalogFor = (locale: Locale): Record<string, string> => catalogs[locale];

// ---- formatting: numbers, money and dates follow the language

const tag = (l: Locale) => (l === "bn" ? "bn-BD" : "en-GB");

/** Digits stay Western (0-9) in both languages: amounts in a ledger must be unambiguous. */
export const formatNumber = (n: number | string, locale: Locale, opts: Intl.NumberFormatOptions = {}): string =>
  new Intl.NumberFormat(`${tag(locale)}-u-nu-latn`, { maximumFractionDigits: 2, ...opts }).format(Number(n));

export const formatDate = (d: string | Date, locale: Locale, opts: Intl.DateTimeFormatOptions = { day: "numeric", month: "short", year: "numeric" }): string =>
  new Intl.DateTimeFormat(`${tag(locale)}-u-nu-latn`, { timeZone: "UTC", ...opts }).format(new Date(d));

/** "a minute" / "5 minutes", in the person's language. */
export const waitPhrase = (t: Translate, seconds: number): string => {
  const m = Math.max(1, Math.ceil(seconds / 60));
  return m === 1 ? t("a minute") : t("{n} minutes", { n: m });
};
