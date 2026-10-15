"use client";

import { useState } from "react";

export interface LineRow {
  productId: string;
  qty: string;
  price: string;
  discount?: string;
  taxRate: string;
  orderLineId?: string;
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
}: {
  products: ProductChoice[];
  initial: LineRow[];
  priceLabel: string;
  withDiscount?: boolean;
  readOnly?: boolean;
  defaultTax?: string;
}) {
  const blank = (): LineRow => ({ productId: products[0]?.id ?? "", qty: "1", price: products[0]?.price ?? "0", discount: "0", taxRate: defaultTax });
  const [rows, setRows] = useState<LineRow[]>(initial.length ? initial : [blank()]);
  const set = (i: number, patch: Partial<LineRow>) => setRows((rs) => rs.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const priceFor = (id: string) => products.find((p) => p.id === id)?.price ?? "0";

  return (
    <div>
      <input type="hidden" name="lines" value={JSON.stringify(rows)} />
      <div className="scroll">
        <table className="data">
          <thead>
            <tr>
              <th>Product</th>
              <th style={{ width: 100 }}>Quantity</th>
              <th style={{ width: 120 }}>{priceLabel}</th>
              {withDiscount && <th style={{ width: 90 }}>Discount %</th>}
              <th style={{ width: 80 }}>Tax %</th>
              {!readOnly && <th style={{ width: 60 }} />}
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={i}>
                <td>
                  <select value={r.productId} disabled={readOnly} aria-label="Product" onChange={(e) => set(i, { productId: e.target.value, price: priceFor(e.target.value) })}>
                    {products.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name} ({p.sku})
                      </option>
                    ))}
                  </select>
                </td>
                <td><input value={r.qty} readOnly={readOnly} inputMode="decimal" aria-label="Quantity" onChange={(e) => set(i, { qty: e.target.value })} style={{ width: "100%" }} /></td>
                <td><input value={r.price} readOnly={readOnly} inputMode="decimal" aria-label={priceLabel} onChange={(e) => set(i, { price: e.target.value })} style={{ width: "100%" }} /></td>
                {withDiscount && <td><input value={r.discount ?? "0"} readOnly={readOnly} inputMode="decimal" aria-label="Discount percent" onChange={(e) => set(i, { discount: e.target.value })} style={{ width: "100%" }} /></td>}
                <td><input value={r.taxRate} readOnly={readOnly} inputMode="decimal" aria-label="Tax percent" onChange={(e) => set(i, { taxRate: e.target.value })} style={{ width: "100%" }} /></td>
                {!readOnly && (
                  <td>
                    <button type="button" className="btn ghost small" onClick={() => setRows((rs) => (rs.length > 1 ? rs.filter((_, j) => j !== i) : rs))} aria-label="Remove line">
                      ✕
                    </button>
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!readOnly && (
        <p>
          <button type="button" className="btn ghost small" style={{ marginLeft: 0 }} onClick={() => setRows((rs) => [...rs, blank()])}>
            + Add line
          </button>
        </p>
      )}
    </div>
  );
}
