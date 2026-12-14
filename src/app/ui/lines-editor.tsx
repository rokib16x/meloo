"use client";

import { Fragment, useState } from "react";
import { useT } from "@/i18n/client";

export interface LineRow {
  /** Empty for a line with only a description (royalty, rent, a fee). */
  productId: string;
  description?: string;
  qty: string;
  price: string;
  discount?: string;
  taxRate: string;
  orderLineId?: string;
  /** Offered to the customer but not counted until chosen. */
  optional?: boolean;
  /** Tags per category: one tag at 100%, or several sharing the line. */
  analytic?: Record<string, { valueId: string; share: string }[]>;
}
export interface AnalyticCategory {
  id: string;
  name: string;
  values: { id: string; name: string }[];
}
export interface ProductChoice {
  id: string;
  name: string;
  sku: string;
  /** Suggested price for a new line (sale price or cost). */
  price: string;
}

/** Order lines as a small table. Submits the rows as JSON in one hidden field (`lines`). */
export function LinesEditor({
  products,
  initial,
  priceLabel,
  withDiscount = false,
  readOnly = false,
  defaultTax = "0",
  allowFree = false,
  taxes,
  withOptional = false,
  autoPrice = false,
  analytic,
}: {
  products: ProductChoice[];
  initial: LineRow[];
  priceLabel: string;
  withDiscount?: boolean;
  readOnly?: boolean;
  defaultTax?: string;
  /** Offer "Description only" lines (invoices can carry fees that are not products). */
  allowFree?: boolean;
  /** Named taxes to pick from instead of typing a percentage. */
  taxes?: { name: string; rate: string }[];
  /** Let a line be marked optional (a quote's extras). */
  withOptional?: boolean;
  /** New lines start with no price, so the price list and promotions decide it when saved. */
  autoPrice?: boolean;
  /** Tag categories: each line can be tagged, or shared across tags, in each of them. */
  analytic?: AnalyticCategory[];
}) {
  const t = useT();
  const blank = (): LineRow => ({ productId: products[0]?.id ?? "", qty: "1", price: autoPrice ? "" : (products[0]?.price ?? "0"), discount: "0", taxRate: defaultTax });
  const [rows, setRows] = useState<LineRow[]>(initial.length ? initial : [blank()]);
  const set = (i: number, patch: Partial<LineRow>) => setRows((rs) => rs.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const priceFor = (id: string) => products.find((p) => p.id === id)?.price ?? "0";
  const [open, setOpen] = useState<number | null>(null);
  const withAnalytic = !!analytic?.length;
  const cols = 4 + (withDiscount ? 1 : 0) + (withOptional ? 1 : 0) + (withAnalytic ? 1 : 0) + (readOnly ? 0 : 1);
  const nameOf = (dim: string, id: string) => analytic?.find((d) => d.id === dim)?.values.find((v) => v.id === id)?.name ?? "?";
  const setParts = (i: number, dim: string, parts: { valueId: string; share: string }[]) =>
    setRows((rs) => rs.map((r, j) => {
      if (j !== i) return r;
      const next = { ...(r.analytic ?? {}) };
      if (parts.length) next[dim] = parts;
      else delete next[dim];
      return { ...r, analytic: next };
    }));

  return (
    <div>
      <input type="hidden" name="lines" value={JSON.stringify(rows)} />
      <div className="scroll">
        <table className="data">
          <thead>
            <tr>
              <th>{t("Product")}</th>
              <th style={{ width: 100 }}>{t("Quantity")}</th>
              <th style={{ width: 120 }}>{priceLabel}</th>
              {withDiscount && <th style={{ width: 90 }}>{t("Discount %")}</th>}
              <th style={{ width: 128 }}>{t("Tax %")}</th>
              {withOptional && <th style={{ width: 70 }}>{t("Optional")}</th>}
              {withAnalytic && <th>{t("Analytic")}</th>}
              {!readOnly && <th style={{ width: 60 }} />}
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <Fragment key={i}>
              <tr>
                <td>
                  <select value={r.productId} disabled={readOnly} aria-label={t("Product")} onChange={(e) => set(i, { productId: e.target.value, price: e.target.value ? (autoPrice ? "" : priceFor(e.target.value)) : r.price })}>
                    {(allowFree || r.productId === "") && <option value="">{t("Description only")}</option>}
                    {products.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name} ({p.sku})
                      </option>
                    ))}
                  </select>
                  {r.productId === "" && <input value={r.description ?? ""} readOnly={readOnly} aria-label={t("Description")} placeholder={t("What is this charge for?")} onChange={(e) => set(i, { description: e.target.value })} style={{ width: "100%", marginTop: 6 }} />}
                </td>
                <td><input value={r.qty} readOnly={readOnly} inputMode="decimal" aria-label={t("Quantity")} onChange={(e) => set(i, { qty: e.target.value })} style={{ width: "100%" }} /></td>
                <td><input value={r.price} readOnly={readOnly} inputMode="decimal" aria-label={priceLabel} placeholder={autoPrice ? t("Price list") : undefined} onChange={(e) => set(i, { price: e.target.value })} style={{ width: "100%" }} /></td>
                {withDiscount && <td><input value={r.discount ?? "0"} readOnly={readOnly} inputMode="decimal" aria-label={t("Discount percent")} onChange={(e) => set(i, { discount: e.target.value })} style={{ width: "100%" }} /></td>}
                <td>
                  {taxes && !readOnly ? (
                    <select value={r.taxRate} aria-label={t("Tax")} onChange={(e) => set(i, { taxRate: e.target.value })} style={{ width: "100%" }}>
                      {!taxes.some((x) => Number(x.rate) === Number(r.taxRate)) && <option value={r.taxRate}>{r.taxRate}%</option>}
                      {taxes.map((x) => <option key={x.name} value={String(Number(x.rate))}>{x.name}</option>)}
                    </select>
                  ) : (
                    <input value={r.taxRate} readOnly={readOnly} inputMode="decimal" aria-label={t("Tax percent")} onChange={(e) => set(i, { taxRate: e.target.value })} style={{ width: "100%" }} />
                  )}
                </td>
                {withOptional && <td><input type="checkbox" checked={!!r.optional} disabled={readOnly} aria-label={t("Optional line")} onChange={(e) => set(i, { optional: e.target.checked })} /></td>}
                {withAnalytic && (
                  <td>
                    <button type="button" className="btn ghost small" style={{ marginLeft: 0, textAlign: "left" }} aria-expanded={open === i} onClick={() => setOpen(open === i ? null : i)}>
                      {Object.entries(r.analytic ?? {}).flatMap(([dim, parts]) => parts.filter((x) => x.valueId).map((x) => (parts.length > 1 ? `${nameOf(dim, x.valueId)} ${Number(x.share)}%` : nameOf(dim, x.valueId)))).join(", ") || t("Add tags")}
                    </button>
                  </td>
                )}
                {!readOnly && (
                  <td>
                    <button type="button" className="btn ghost small" onClick={() => setRows((rs) => (rs.length > 1 ? rs.filter((_, j) => j !== i) : rs))} aria-label={t("Remove line")}>
                      ✕
                    </button>
                  </td>
                )}
              </tr>
              {withAnalytic && open === i && !readOnly && (
                <tr>
                  <td colSpan={cols}>
                    <div className="stack" style={{ gap: 8 }}>
                      {analytic!.map((d) => {
                        const parts = r.analytic?.[d.id] ?? [];
                        const total = parts.reduce((n, x) => n + Math.round(Number(x.share || 0) * 100), 0);
                        return (
                          <div key={d.id} style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center" }}>
                            <strong style={{ minWidth: 120 }}>{d.name}</strong>
                            {parts.map((x, k) => (
                              <span key={k} style={{ display: "inline-flex", gap: 4, alignItems: "center" }}>
                                <select value={x.valueId} aria-label={d.name} onChange={(e) => setParts(i, d.id, parts.map((y, m) => (m === k ? { ...y, valueId: e.target.value } : y)))}>
                                  <option value="">—</option>
                                  {d.values.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
                                </select>
                                <input value={x.share} inputMode="decimal" style={{ width: 64 }} aria-label={t("Share in percent")} onChange={(e) => setParts(i, d.id, parts.map((y, m) => (m === k ? { ...y, share: e.target.value } : y)))} />%
                                <button type="button" className="btn ghost small" aria-label={t("Remove")} onClick={() => setParts(i, d.id, parts.filter((_, m) => m !== k))}>✕</button>
                              </span>
                            ))}
                            <button type="button" className="btn ghost small" onClick={() => setParts(i, d.id, [...parts, { valueId: "", share: parts.length ? "" : "100" }])}>{parts.length ? t("Add a tag") : t("Tag this line")}</button>
                            {parts.length > 1 && <span className={total === 10000 ? "muted" : "badge warn"}>{t("{n}% of 100%", { n: (total / 100).toString() })}</span>}
                          </div>
                        );
                      })}
                    </div>
                  </td>
                </tr>
              )}
              </Fragment>
            ))}
          </tbody>
        </table>
      </div>
      {!readOnly && (
        <p>
          <button type="button" className="btn ghost small" style={{ marginLeft: 0 }} onClick={() => setRows((rs) => [...rs, blank()])}>
            {t("+ Add line")}
          </button>
        </p>
      )}
    </div>
  );
}
