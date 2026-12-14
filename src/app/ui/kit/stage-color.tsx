"use client";

import { useState } from "react";
import { useT } from "@/i18n/client";

export const STAGE_COLORS = ["primary", "info", "ok", "warn", "bad", "accent", "neutral"] as const;
const VAR: Record<string, string> = { primary: "--primary", info: "--info", ok: "--ok", warn: "--warn", bad: "--bad", accent: "--accent", neutral: "--n-400" };

/** A row of round swatches (radio-style) for a pipeline stage's board colour. Field name `color`; the first swatch ("Auto") sends an empty value. */
export function StageColor({ defaultValue }: { defaultValue?: string | null }) {
  const t = useT();
  const [value, setValue] = useState(defaultValue ?? "");
  const names: Record<string, string> = { "": t("Auto"), primary: t("Blue"), info: t("Sky"), ok: t("Green"), warn: t("Amber"), bad: t("Red"), accent: t("Purple"), neutral: t("Grey") };
  return (
    <span role="radiogroup" aria-label={t("Colour")} style={{ display: "inline-flex", gap: 6, alignItems: "center" }}>
      <input type="hidden" name="color" value={value} />
      {["", ...STAGE_COLORS].map((c) => (
        <button
          key={c || "auto"}
          type="button"
          role="radio"
          aria-checked={value === c}
          aria-label={names[c]}
          title={names[c]}
          onClick={() => setValue(c)}
          style={{
            width: 20, height: 20, borderRadius: "50%", padding: 0, cursor: "pointer", fontSize: 10, lineHeight: 1,
            background: c ? `var(${VAR[c]})` : "var(--fill)", color: "var(--text-muted)",
            border: value === c ? "2px solid var(--text)" : "1px solid var(--border-strong)",
            boxShadow: value === c ? "0 0 0 2px var(--surface, transparent)" : "none",
          }}
        >{c ? "" : "A"}</button>
      ))}
    </span>
  );
}
