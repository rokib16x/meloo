"use client";

import { useState } from "react";
import { useT } from "@/i18n/client";

export interface PartRow { productId: string; qty: string }

/** The parts of a bill of materials: a product and a quantity per row. Sends the rows as JSON in one hidden field (`parts`). */
export function PartsEditor({ products, initial }: { products: { id: string; name: string; sku: string }[]; initial: PartRow[] }) {
  const t = useT();
  const [rows, setRows] = useState<PartRow[]>(initial.length ? initial : [{ productId: products[0]?.id ?? "", qty: "1" }]);
  const set = (i: number, patch: Partial<PartRow>) => setRows((rs) => rs.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  return (
    <div>
      <input type="hidden" name="parts" value={JSON.stringify(rows)} />
      <table className="data">
        <thead><tr><th>{t("Part")}</th><th style={{ width: 130 }}>{t("Quantity")}</th><th style={{ width: 60 }} /></tr></thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i}>
              <td><select value={r.productId} aria-label={t("Part")} onChange={(e) => set(i, { productId: e.target.value })} style={{ width: "100%" }}>{products.map((p) => <option key={p.id} value={p.id}>{p.name} ({p.sku})</option>)}</select></td>
              <td><input value={r.qty} inputMode="decimal" aria-label={t("Quantity")} onChange={(e) => set(i, { qty: e.target.value })} style={{ width: "100%" }} /></td>
              <td><button type="button" className="btn ghost small" aria-label={t("Remove line")} onClick={() => setRows((rs) => (rs.length > 1 ? rs.filter((_, j) => j !== i) : rs))}>✕</button></td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="lgrid-add"><button type="button" onClick={() => setRows((rs) => [...rs, { productId: products[0]?.id ?? "", qty: "1" }])}>{t("Add a part")}</button></p>
    </div>
  );
}
