"use client";

import { useState } from "react";
import { useT } from "@/i18n/client";
import type { LineRow, ProductChoice } from "../lines-editor";

export interface LabelRow { kind: "section" | "note"; text: string }
type Row = ({ type: "line" } & LineRow) | ({ type: "label" } & LabelRow);

/** `1,350.00` from cents-free decimals typed on screen. A visual aid only: the database adds the real totals when the quote is saved. */
const money = (n: number) => n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/**
 * Lines of a document as a grid: product lines, section headings and notes in one list, with "Add a line / a section / a note"
 * under it and a running total. Submits two hidden fields: `lines` (product rows) and `labels` (headings and notes, each with how many product lines come before it).
 */
export function LineGrid({
  products,
  lines,
  labels = [],
  priceLabel,
  withDiscount = false,
  withOptional = false,
  readOnly = false,
  autoPrice = false,
  defaultTax = "0",
}: {
  products: ProductChoice[];
  lines: LineRow[];
  /** Position is how many product lines come before the label. */
  labels?: { kind: "section" | "note"; text: string; before: number }[];
  priceLabel: string;
  withDiscount?: boolean;
  withOptional?: boolean;
  readOnly?: boolean;
  autoPrice?: boolean;
  defaultTax?: string;
}) {
  const t = useT();
  const blank = (): LineRow => ({ productId: products[0]?.id ?? "", qty: "1", price: autoPrice ? "" : (products[0]?.price ?? "0"), discount: "0", taxRate: defaultTax });
  const start = (): Row[] => {
    const out: Row[] = [];
    const rest = [...labels].sort((a, b) => a.before - b.before);
    const flush = (n: number) => { while (rest.length && rest[0]!.before <= n) { const l = rest.shift()!; out.push({ type: "label", kind: l.kind, text: l.text }); } };
    flush(0);
    (lines.length ? lines : [blank()]).forEach((l, i) => { out.push({ type: "line", ...l }); flush(i + 1); });
    flush(Infinity);
    return out;
  };
  const [rows, setRows] = useState<Row[]>(start);
  const set = (i: number, patch: Partial<LineRow> | Partial<LabelRow>) => setRows((rs) => rs.map((r, j) => (j === i ? ({ ...r, ...patch } as Row) : r)));
  const del = (i: number) => setRows((rs) => rs.filter((_, j) => j !== i));
  const move = (i: number, d: -1 | 1) => setRows((rs) => { const j = i + d; if (j < 0 || j >= rs.length) return rs; const c = [...rs]; [c[i], c[j]] = [c[j]!, c[i]!]; return c; });
  const priceFor = (id: string) => products.find((p) => p.id === id)?.price ?? "0";

  // The two hidden fields the server action reads.
  const sendLines: LineRow[] = [];
  const sendLabels: { kind: string; text: string; before: number }[] = [];
  for (const r of rows) {
    if (r.type === "line") { const { type: _t, ...l } = r; void _t; sendLines.push(l); } else if (r.text.trim()) sendLabels.push({ kind: r.kind, text: r.text.trim(), before: sendLines.length });
  }
  const sub = sendLines.filter((l) => !l.optional).reduce((a, l) => a + (Number(l.qty) || 0) * (Number(l.price) || 0) * (1 - (Number(l.discount) || 0) / 100), 0);
  const tax = sendLines.filter((l) => !l.optional).reduce((a, l) => a + (Number(l.qty) || 0) * (Number(l.price) || 0) * (1 - (Number(l.discount) || 0) / 100) * ((Number(l.taxRate) || 0) / 100), 0);
  const cols = 5 + (withDiscount ? 1 : 0) + (withOptional ? 1 : 0) + (readOnly ? 0 : 1);

  return (
    <div className="lgrid">
      <input type="hidden" name="lines" value={JSON.stringify(sendLines)} />
      <input type="hidden" name="labels" value={JSON.stringify(sendLabels)} />
      <div className="scroll">
        <table className="data">
          <thead>
            <tr>
              <th>{t("Product")}</th>
              <th style={{ width: 90 }}>{t("Quantity")}</th>
              <th style={{ width: 110 }}>{priceLabel}</th>
              {withDiscount && <th style={{ width: 80 }}>{t("Discount %")}</th>}
              <th style={{ width: 80 }}>{t("Tax %")}</th>
              {withOptional && <th style={{ width: 64 }}>{t("Optional")}</th>}
              <th style={{ width: 110, textAlign: "right" }}>{t("Amount")}</th>
              {!readOnly && <th style={{ width: 88 }} />}
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) =>
              r.type === "label" ? (
                <tr key={i} className={`lrow ${r.kind}`}>
                  <td colSpan={cols - (readOnly ? 0 : 1)}>
                    <input value={r.text} readOnly={readOnly} aria-label={r.kind === "section" ? t("Section title") : t("Note")} placeholder={r.kind === "section" ? t("Section title") : t("Note shown on the quote")} onChange={(e) => set(i, { text: e.target.value })} />
                  </td>
                  {!readOnly && <RowTools i={i} last={rows.length - 1} move={move} del={del} />}
                </tr>
              ) : (
                <tr key={i} className="lrow">
                  <td>
                    <select value={r.productId} disabled={readOnly} aria-label={t("Product")} onChange={(e) => set(i, { productId: e.target.value, price: autoPrice ? "" : priceFor(e.target.value) })}>
                      {products.map((p) => <option key={p.id} value={p.id}>{p.name} ({p.sku})</option>)}
                    </select>
                  </td>
                  <td><input value={r.qty} readOnly={readOnly} inputMode="decimal" aria-label={t("Quantity")} onChange={(e) => set(i, { qty: e.target.value })} /></td>
                  <td><input value={r.price} readOnly={readOnly} inputMode="decimal" aria-label={priceLabel} placeholder={autoPrice ? t("Price list") : undefined} onChange={(e) => set(i, { price: e.target.value })} /></td>
                  {withDiscount && <td><input value={r.discount ?? "0"} readOnly={readOnly} inputMode="decimal" aria-label={t("Discount percent")} onChange={(e) => set(i, { discount: e.target.value })} /></td>}
                  <td><input value={r.taxRate} readOnly={readOnly} inputMode="decimal" aria-label={t("Tax percent")} onChange={(e) => set(i, { taxRate: e.target.value })} /></td>
                  {withOptional && <td><input type="checkbox" checked={!!r.optional} disabled={readOnly} aria-label={t("Optional line")} onChange={(e) => set(i, { optional: e.target.checked })} /></td>}
                  <td className="num" style={{ textAlign: "right" }}>{r.price === "" ? "—" : money((Number(r.qty) || 0) * (Number(r.price) || 0) * (1 - (Number(r.discount) || 0) / 100))}</td>
                  {!readOnly && <RowTools i={i} last={rows.length - 1} move={move} del={del} />}
                </tr>
              ),
            )}
          </tbody>
        </table>
      </div>
      {!readOnly && (
        <p className="lgrid-add">
          <button type="button" onClick={() => setRows((rs) => [...rs, { type: "line", ...blank() }])}>{t("Add a line")}</button>
          <button type="button" onClick={() => setRows((rs) => [...rs, { type: "label", kind: "section", text: "" }])}>{t("Add a section")}</button>
          <button type="button" onClick={() => setRows((rs) => [...rs, { type: "label", kind: "note", text: "" }])}>{t("Add a note")}</button>
        </p>
      )}
      <dl className="lgrid-total" aria-label={t("Totals while you type")}>
        <div><dt>{t("Untaxed amount")}</dt><dd className="num">{autoPrice && sendLines.some((l) => l.price === "") ? "≈ " : ""}{money(sub)}</dd></div>
        <div><dt>{t("Tax")}</dt><dd className="num">{money(tax)}</dd></div>
        <div className="grand"><dt>{t("Total")}</dt><dd className="num">{money(sub + tax)}</dd></div>
      </dl>
    </div>
  );
}

function RowTools({ i, last, move, del }: { i: number; last: number; move: (i: number, d: -1 | 1) => void; del: (i: number) => void }) {
  const t = useT();
  return (
    <td className="rtools">
      <button type="button" disabled={i === 0} onClick={() => move(i, -1)} aria-label={t("Move up")}>↑</button>
      <button type="button" disabled={i === last} onClick={() => move(i, 1)} aria-label={t("Move down")}>↓</button>
      <button type="button" onClick={() => del(i)} aria-label={t("Remove line")}>✕</button>
    </td>
  );
}
