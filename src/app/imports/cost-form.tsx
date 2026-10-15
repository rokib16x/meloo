import type { LandedCostView, Lc } from "@modules/landed_cost/service";
import { Form } from "../ui/form";
import { saveCostAction } from "./actions";

const KINDS = [["duty", "Customs duty"], ["freight", "Freight"], ["clearing", "Clearing and forwarding"], ["port", "Port charges"], ["other", "Other"]] as const;

export function CostForm({ cost, receipts, lcs, outlets }: {
  cost?: LandedCostView;
  receipts: { id: string; label: string }[];
  lcs: Lc[];
  outlets: { id: string; name: string }[];
}) {
  const today = new Date().toISOString().slice(0, 10);
  const rows = [...(cost?.lines.filter((l) => l.kind !== "lc_charges") ?? []), ...Array.from({ length: 3 }, () => null)].slice(0, Math.max(3, (cost?.lines.length ?? 0) + 1));
  const chosen = new Set(cost?.receipt_ids ?? []);
  return (
    <Form action={saveCostAction} submit={cost ? "Save draft" : "Create draft"}>
      <input type="hidden" name="id" value={cost?.id ?? ""} />
      <label>Date<input name="costDate" type="date" defaultValue={cost?.cost_date ?? today} required /></label>
      <label>Outlet<select name="outletId" defaultValue={cost?.outlet_id}>{outlets.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</select></label>
      <label>Description<input name="description" defaultValue={cost?.description ?? ""} placeholder="Shipment of 12 Oct" /></label>
      <fieldset>
        <legend>Costs</legend>
        <div style={{ display: "grid", gap: 8 }}>
          {rows.map((l, i) => (
            <div key={i} style={{ display: "grid", gap: 8, gridTemplateColumns: "1.2fr 1.6fr 1fr" }}>
              <select name="kind" defaultValue={l?.kind ?? "duty"}>{KINDS.map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select>
              <input name="label" defaultValue={l?.label ?? ""} placeholder="What it was for" />
              <input name="amount" defaultValue={l?.amount ?? ""} inputMode="decimal" placeholder="Amount" />
            </div>
          ))}
        </div>
      </fieldset>
      <label>LC<select name="lcId" defaultValue={cost?.lc_id ?? ""}><option value="">None</option>{lcs.map((l) => <option key={l.id} value={l.id}>{l.lc_no}</option>)}</select></label>
      <label style={{ display: "flex", gap: 8, alignItems: "center", fontWeight: 400 }}><input type="checkbox" name="includeLcCharges" value="yes" defaultChecked={cost?.lines.some((l) => l.kind === "lc_charges")} /> Include that LC&apos;s bank charges</label>
      <label>Spread over the goods by<select name="method" defaultValue={cost?.method ?? "value"}><option value="value">Value (dearer goods carry more)</option><option value="qty">Quantity</option></select></label>
      <fieldset>
        <legend>Goods receipts these costs belong to</legend>
        <div className="checks">{receipts.map((r) => <label key={r.id}><input type="checkbox" name="receiptId" value={r.id} defaultChecked={chosen.has(r.id)} /> {r.label}</label>)}</div>
      </fieldset>
    </Form>
  );
}
