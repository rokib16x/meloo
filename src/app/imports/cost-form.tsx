import type { LandedCostView, Lc } from "@modules/landed_cost/service";
import { getT } from "@/i18n/server";
import { Form } from "../ui/form";
import { saveCostAction } from "./actions";

const KINDS = [["duty", "Customs duty"], ["freight", "Freight"], ["clearing", "Clearing and forwarding"], ["port", "Port charges"], ["other", "Other"]] as const;

export async function CostForm({ cost, receipts, lcs, outlets }: {
  cost?: LandedCostView;
  receipts: { id: string; label: string }[];
  lcs: Lc[];
  outlets: { id: string; name: string }[];
}) {
  const t = await getT();
  const today = new Date().toISOString().slice(0, 10);
  const rows = [...(cost?.lines.filter((l) => l.kind !== "lc_charges") ?? []), ...Array.from({ length: 3 }, () => null)].slice(0, Math.max(3, (cost?.lines.length ?? 0) + 1));
  const chosen = new Set(cost?.receipt_ids ?? []);
  return (
    <Form action={saveCostAction} submit={cost ? t("Save draft") : t("Create draft")}>
      <input type="hidden" name="id" value={cost?.id ?? ""} />
      <label>{t("Date")}<input name="costDate" type="date" defaultValue={cost?.cost_date ?? today} required /></label>
      <label>{t("Outlet")}<select name="outletId" defaultValue={cost?.outlet_id}>{outlets.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</select></label>
      <label>{t("Description")}<input name="description" defaultValue={cost?.description ?? ""} placeholder={t("Shipment of 12 Oct")} /></label>
      <fieldset>
        <legend>{t("Costs")}</legend>
        <div style={{ display: "grid", gap: 8 }}>
          {rows.map((l, i) => (
            <div key={i} style={{ display: "grid", gap: 8, gridTemplateColumns: "1.2fr 1.6fr 1fr" }}>
              <select name="kind" defaultValue={l?.kind ?? "duty"}>{KINDS.map(([k, n]) => <option key={k} value={k}>{t(n)}</option>)}</select>
              <input name="label" defaultValue={l?.label ?? ""} placeholder={t("What it was for")} />
              <input name="amount" defaultValue={l?.amount ?? ""} inputMode="decimal" placeholder={t("Amount")} />
            </div>
          ))}
        </div>
      </fieldset>
      <label>{t("LC")}<select name="lcId" defaultValue={cost?.lc_id ?? ""}><option value="">{t("None")}</option>{lcs.map((l) => <option key={l.id} value={l.id}>{l.lc_no}</option>)}</select></label>
      <label style={{ display: "flex", gap: 8, alignItems: "center", fontWeight: 400 }}><input type="checkbox" name="includeLcCharges" value="yes" defaultChecked={cost?.lines.some((l) => l.kind === "lc_charges")} /> {t("Include that LC's bank charges")}</label>
      <label>{t("Spread over the goods by")}<select name="method" defaultValue={cost?.method ?? "value"}><option value="value">{t("Value (dearer goods carry more)")}</option><option value="qty">{t("Quantity")}</option></select></label>
      <fieldset>
        <legend>{t("Goods receipts these costs belong to")}</legend>
        <div className="checks">{receipts.map((r) => <label key={r.id}><input type="checkbox" name="receiptId" value={r.id} defaultChecked={chosen.has(r.id)} /> {r.label}</label>)}</div>
      </fieldset>
    </Form>
  );
}
