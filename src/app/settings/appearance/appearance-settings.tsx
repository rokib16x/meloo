"use client";

import { useEffect, useState } from "react";
import { useT } from "@/i18n/client";
import { FONT_KEY, FONTS, SIZE_KEY, SIZES, type FontKey, type SizeKey } from "../../ui/appearance";

const STACKS: Record<FontKey, string> = {
  satoshi: "var(--font-satoshi, Satoshi), 'Hind Siliguri', system-ui, sans-serif",
  system: "system-ui, -apple-system, 'Segoe UI', Roboto, 'Hind Siliguri', sans-serif",
  inter: "Inter, 'Hind Siliguri', system-ui, sans-serif",
  atkinson: "'Atkinson Hyperlegible', 'Hind Siliguri', system-ui, sans-serif",
  serif: "'Source Serif 4', Georgia, 'Hind Siliguri', serif",
};

/** Pick a font and a text size. Both apply at once and are remembered on this device. */
export function AppearanceSettings() {
  const t = useT();
  const [font, setFont] = useState<FontKey>("system");
  const [size, setSize] = useState<SizeKey>("normal");
  useEffect(() => {
    try {
      const f = localStorage.getItem(FONT_KEY) as FontKey | null;
      const z = localStorage.getItem(SIZE_KEY) as SizeKey | null;
      if (f && FONTS.some((x) => x.key === f)) setFont(f);
      if (z && SIZES.some((x) => x.key === z)) setSize(z);
    } catch { /* storage blocked: defaults */ }
    // Load every optional font so each card can show itself.
    for (const f of FONTS) {
      if (f.href && !document.querySelector(`link[href="${f.href}"]`)) {
        const l = document.createElement("link");
        l.rel = "stylesheet"; l.href = f.href; document.head.appendChild(l);
      }
    }
  }, []);
  const save = (key: string, v: string, normal: string) => { try { if (v === normal) localStorage.removeItem(key); else localStorage.setItem(key, v); } catch { /* applied now, not remembered */ } };
  const pickFont = (k: FontKey) => {
    setFont(k); save(FONT_KEY, k, "system");
    if (k === "system") delete document.documentElement.dataset.font; else document.documentElement.dataset.font = k;
  };
  const pickSize = (k: SizeKey) => {
    setSize(k); save(SIZE_KEY, k, "normal");
    if (k === "normal") delete document.documentElement.dataset.size; else document.documentElement.dataset.size = k;
  };
  const names: Record<string, string> = { Satoshi: "Satoshi", "System font": t("System font"), Inter: "Inter", "Atkinson Hyperlegible": "Atkinson Hyperlegible", Serif: t("Serif") };
  const notes: Record<string, string> = { "The default": t("The default"), "Meloo's own typeface": t("Meloo's own typeface"), "Whatever your device uses": t("Whatever your device uses"), "Neutral and very clear on screens": t("Neutral and very clear on screens"), "Made to be easy to tell letters apart": t("Made to be easy to tell letters apart"), "A classic reading face": t("A classic reading face") };
  return (
    <>
      <h2>{t("Font")}</h2>
      <div className="fontgrid" role="radiogroup" aria-label={t("Font")}>
        {FONTS.map((f) => (
          <button key={f.key} type="button" role="radio" aria-checked={font === f.key} className={`fontcard${font === f.key ? " on" : ""}`} onClick={() => pickFont(f.key)}>
            <b style={{ fontFamily: STACKS[f.key] }}>{names[f.label]}</b>
            <span className="muted">{notes[f.note]}</span>
            <span className="fontcard-sample" style={{ fontFamily: STACKS[f.key] }}>{t("Invoices, stock and people, all in one place.")} 0123456789 · আমার ব্যবসা</span>
          </button>
        ))}
      </div>
      <h2>{t("Text size")}</h2>
      <div className="lang" role="group" aria-label={t("Text size")}>
        {SIZES.map((z) => <button key={z.key} type="button" aria-pressed={size === z.key} className={size === z.key ? "on" : ""} onClick={() => pickSize(z.key)}>{t(z.label)}</button>)}
      </div>
      <p className="muted" style={{ marginTop: 12 }}>{t("These choices are kept on this device and apply to every company you sign in to here.")}</p>
    </>
  );
}
