"use client";

import { useState } from "react";
import { useT } from "@/i18n/client";

export interface ClaimCategory { id: string; name: string; unit_cost: string | null; unit_label: string | null; guideline: string | null; max_per_claim: string | null }
export interface ClaimDefaults { description?: string; categoryId?: string; expenseDate?: string; amount?: string; quantity?: string; payer?: "employee" | "company"; notes?: string | null }

/**
 * The fields of a claim. A kind with a fixed price per unit (mileage) asks for the quantity and shows the total; the server works the amount out
 * again in SQL, so the total here is only a preview.
 */
export function ClaimFields({ cats, defaults = {} }: { cats: ClaimCategory[]; defaults?: ClaimDefaults }) {
  const t = useT();
  const [catId, setCatId] = useState(defaults.categoryId ?? cats[0]?.id ?? "");
  const [qty, setQty] = useState(defaults.quantity ?? "1");
  const cat = cats.find((c) => c.id === catId);
  const fixed = !!cat?.unit_cost;
  const preview = fixed && Number(qty) > 0 ? (Math.round(Number(qty) * Number(cat!.unit_cost) * 100) / 100).toFixed(2) : null;
  return (
    <>
      <label>{t("What was it for?")}<input name="description" required maxLength={300} defaultValue={defaults.description} placeholder={t("e.g. Taxi to the supplier")} /></label>
      <label>{t("Category")}
        <select name="categoryId" value={catId} onChange={(e) => setCatId(e.target.value)}>
          {cats.map((c) => <option key={c.id} value={c.id}>{c.name}{c.max_per_claim ? ` (${t("up to {amount} a claim", { amount: String(Number(c.max_per_claim)) })})` : ""}</option>)}
        </select>
      </label>
      {cat?.guideline && <p className="muted claim-guide">{cat.guideline}</p>}
      {fixed ? (
        <div className="claim-qty">
          <label>{t("Quantity")}<input name="quantity" inputMode="decimal" required value={qty} onChange={(e) => setQty(e.target.value)} /></label>
          <span className="muted">{cat!.unit_label ?? t("units")} × {cat!.unit_cost}</span>
          <strong className="num">{preview ?? "—"}</strong>
        </div>
      ) : (
        <label>{t("Total")}<input name="amount" inputMode="decimal" required defaultValue={defaults.amount} /></label>
      )}
      <label>{t("Date")}<input name="expenseDate" type="date" required defaultValue={defaults.expenseDate ?? new Date().toISOString().slice(0, 10)} /></label>
      <fieldset className="claim-payer">
        <legend>{t("Paid by")}</legend>
        <label className="inline"><input type="radio" name="payer" value="employee" defaultChecked={(defaults.payer ?? "employee") === "employee"} /> {t("Employee (to be paid back)")}</label>
        <label className="inline"><input type="radio" name="payer" value="company" defaultChecked={defaults.payer === "company"} /> {t("Company (card or bank)")}</label>
      </fieldset>
      <label>{t("Notes")}<textarea name="notes" rows={2} maxLength={2000} defaultValue={defaults.notes ?? ""} /></label>
    </>
  );
}
