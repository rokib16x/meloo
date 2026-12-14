"use client";

import { useState } from "react";
import { useT } from "@/i18n/client";

export interface SplitPart {
  valueId: string;
  share: string;
}

/**
 * One tag of a category, or the record shared across several tags with percentages adding up to 100.
 * Posts `tag` = "dimension:value" for one tag, or `split:<dimension>` = JSON rows for a split.
 * With `splitOnly` it is always a split (distribution models) and posts `distribution`.
 */
export function TagSplitField({ dimension, label, value, split, splitOnly }: {
  dimension: { id: string; name: string; values: { id: string; name: string }[] };
  label: string;
  value?: string;
  split?: SplitPart[];
  splitOnly?: boolean;
}) {
  const t = useT();
  const [parts, setParts] = useState<SplitPart[] | null>(split?.length ? split : splitOnly ? [{ valueId: "", share: "100" }] : null);
  const [one, setOne] = useState(value ?? "");
  const options = (
    <>
      <option value="">—</option>
      {dimension.values.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
    </>
  );
  if (!parts) {
    return (
      <label>
        {label}
        <span style={{ display: "flex", gap: 8, alignItems: "center" }}>
          <select name="tag" value={one ? `${dimension.id}:${one}` : ""} onChange={(e) => setOne(e.target.value.split(":")[1] ?? "")} style={{ flex: 1 }}>
            <option value="">—</option>
            {dimension.values.map((v) => <option key={v.id} value={`${dimension.id}:${v.id}`}>{v.name}</option>)}
          </select>
          <button type="button" className="btn ghost small" title={t("Split across several tags")} onClick={() => setParts([{ valueId: one, share: "50" }, { valueId: "", share: "50" }])}>{t("Split")}</button>
        </span>
      </label>
    );
  }
  const total = parts.reduce((n, x) => n + Math.round(Number(x.share || 0) * 100), 0);
  const set = (k: number, patch: Partial<SplitPart>) => setParts(parts.map((x, m) => (m === k ? { ...x, ...patch } : x)));
  return (
    <fieldset className="tag-split">
      <legend>{label}</legend>
      <input type="hidden" name={splitOnly ? "distribution" : `split:${dimension.id}`} value={JSON.stringify(parts)} />
      {parts.map((x, k) => (
        <div key={k} style={{ display: "flex", gap: 8, alignItems: "center", marginBottom: 4 }}>
          <select value={x.valueId} aria-label={dimension.name} onChange={(e) => set(k, { valueId: e.target.value })} style={{ flex: 1 }}>{options}</select>
          <input value={x.share} inputMode="decimal" style={{ width: 72 }} aria-label={t("Share in percent")} onChange={(e) => set(k, { share: e.target.value })} />%
          <button type="button" className="btn ghost small" aria-label={t("Remove")} onClick={() => {
            const rest = parts.filter((_, m) => m !== k);
            if (rest.length) setParts(rest);
            else if (splitOnly) setParts([{ valueId: "", share: "100" }]);
            else { setOne(""); setParts(null); }
          }}>✕</button>
        </div>
      ))}
      <span style={{ display: "flex", gap: 8, alignItems: "center" }}>
        <button type="button" className="btn ghost small" onClick={() => setParts([...parts, { valueId: "", share: "" }])}>{t("Add a tag")}</button>
        <span className={total === 10000 ? "muted" : "badge warn"}>{t("{n}% of 100%", { n: (total / 100).toString() })}</span>
      </span>
    </fieldset>
  );
}
