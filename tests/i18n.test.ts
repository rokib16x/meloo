import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { bn } from "../src/i18n/bn";
import { catalogFor, formatDate, formatNumber, LOCALES, resolveLocale, translate, translator, waitPhrase } from "../src/i18n";
import { APP_NAV } from "../src/app/ui/nav";
import { catalogue } from "./helpers";

const placeholders = (s: string): string[] => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]!).sort();

function walk(dir: string, out: string[] = []): string[] {
  for (const f of readdirSync(dir)) {
    const p = path.join(dir, f);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.(tsx|ts)$/.test(f)) out.push(p);
  }
  return out;
}

describe("choosing a language", () => {
  it("the person's own choice wins, then the cookie, then the browser", () => {
    expect(resolveLocale({ user: "bn", cookie: "en", acceptLanguage: "en-US" })).toBe("bn");
    expect(resolveLocale({ user: null, cookie: "bn", acceptLanguage: "en" })).toBe("bn");
    expect(resolveLocale({ acceptLanguage: "bn-BD,bn;q=0.9,en;q=0.8" })).toBe("bn");
    expect(resolveLocale({ acceptLanguage: "fr-FR,fr;q=0.9,bn;q=0.5" })).toBe("bn");
  });
  it("falls back to English for anything unsupported or missing", () => {
    expect(resolveLocale({ user: "xx", cookie: "yy", acceptLanguage: "fr,de" })).toBe("en");
    expect(resolveLocale({})).toBe("en");
  });
  it("offers each language under its own name", () => {
    expect(LOCALES.map((l) => l.label)).toEqual(["English", "বাংলা"]);
  });
});

describe("translating", () => {
  it("returns the translation, and the English text when there isn't one", () => {
    expect(translate("bn", "Sign in")).toBe("সাইন ইন");
    expect(translate("bn", "A sentence nobody translated")).toBe("A sentence nobody translated");
    expect(translate("en", "Sign in")).toBe("Sign in");
  });
  it("fills in placeholders, in either language, leaving unknown ones visible", () => {
    expect(translate("en", "Hello, {name}.", { name: "Rina" })).toBe("Hello, Rina.");
    expect(translate("bn", "Hello, {name}.", { name: "রিনা" })).toBe("নমস্কার, রিনা।");
    expect(translate("en", "Hello, {name}.", {})).toBe("Hello, {name}.");
    expect(translator("bn")("{n} items", { n: 3 })).toBe("3টি আইটেম");
  });
  it("describes a wait in minutes", () => {
    const en = translator("en"), bnT = translator("bn");
    expect(waitPhrase(en, 20)).toBe("a minute");
    expect(waitPhrase(en, 301)).toBe("6 minutes");
    expect(waitPhrase(bnT, 301)).toBe("6 মিনিট");
  });
});

describe("the Bangla catalogue", () => {
  it("has no empty or padded entries", () => {
    for (const [k, v] of Object.entries(bn)) {
      expect(v.trim(), `"${k}" is empty`).not.toBe("");
      expect(k, `key "${k}" has stray spaces`).toBe(k.trim());
    }
  });
  it("keeps every {placeholder} of the English text", () => {
    for (const [k, v] of Object.entries(bn)) expect(placeholders(v), `placeholders differ in "${k}"`).toEqual(placeholders(k));
  });
  it("is what client components receive", () => {
    expect(catalogFor("bn")).toBe(bn);
    expect(catalogFor("en")).toEqual({});
  });
});

describe("coverage of the screens that are translated", () => {
  it("every section and app name in the top bar has a Bangla translation", () => {
    const missing: string[] = [];
    for (const nav of Object.values(APP_NAV)) for (const s of nav.sections) if (!bn[s.label]) missing.push(s.label);
    for (const nav of Object.values(APP_NAV)) for (const m of nav.menus ?? []) {
      if (!bn[m.label]) missing.push(m.label);
      for (const g of m.groups ?? []) if (g.heading && !bn[g.heading]) missing.push(g.heading);
    }
    for (const m of catalogue.modules.values()) for (const menu of m.menus ?? []) if (menu.route && APP_NAV[menu.route] && !bn[menu.label]) missing.push(menu.label);
    expect([...new Set(missing)]).toEqual([]);
  });

  it("every text passed to t(\"…\") anywhere in the app has a Bangla translation", () => {
    const missing = new Set<string>();
    for (const file of [...walk("src/app"), ...walk("src/i18n")]) {
      const src = readFileSync(file, "utf8");
      for (const m of src.matchAll(/\bt\(\s*"((?:[^"\\]|\\.)*)"/g)) {
        const text = m[1]!.replace(/\\'/g, "'").replace(/\\"/g, '"');
        if (!bn[text]) missing.add(`${file}: ${text}`);
      }
    }
    expect([...missing]).toEqual([]);
  });
});

describe("numbers and dates", () => {
  it("group digits the local way but keep Western digits for money", () => {
    expect(formatNumber(1234567.5, "en")).toBe("1,234,567.5");
    expect(formatNumber(1234567.5, "bn")).toBe("12,34,567.5");
    expect(formatNumber("0.1", "bn", { minimumFractionDigits: 2 })).toBe("0.10");
  });
  it("write dates in the language", () => {
    expect(formatDate("2026-10-15", "en")).toBe("15 Oct 2026");
    expect(formatDate("2026-10-15", "bn")).toContain("অক্টো");
    expect(formatDate("2026-10-15", "bn")).toContain("2026");
  });
});
