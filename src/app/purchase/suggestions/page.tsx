import { notFound } from "next/navigation";
import { catalogue } from "@modules/index";
import { suggestOrders } from "@modules/purchase_stock/suggest";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { outletChoices } from "@/platform/org/outlets";
import { Form } from "../../ui/form";
import { userCan } from "../../ui/can";
import { draftSuggestionsAction } from "../actions";
import { ControlPanel } from "@/app/ui/kit/control-panel";

export const dynamic = "force-dynamic";
const right = { textAlign: "right" } as const;

export default async function Suggestions() {
  const s = await requireSession();
  const t = await getT();
  const groups = await suggestOrders(s).catch(() => notFound());
  const canDraft = await userCan(s, "purchase.order", "create");
  const outlets = canDraft ? await outletChoices(s, catalogue, "purchase.order", "create").catch(() => []) : [];
  const withSupplier = groups.filter((g) => g.supplier_id);
  return (
    <main>
      <ControlPanel crumbs={[{ label: t("What to buy") }]} />
      <p className="lead">{t("Products below their reorder point, grouped by the supplier with the best price for the quantity. Tick the suppliers to draft orders for; you still review and confirm each one.")}</p>
      {groups.length === 0 && <p className="muted">{t("Nothing is below its reorder point.")}</p>}
      <Form action={draftSuggestionsAction} submit={t("Draft the orders")}>
        {groups.map((g) => (
          <div className="card" key={g.supplier_id ?? "none"} style={{ marginBottom: 12 }}>
            <h3 style={{ display: "flex", gap: 8, alignItems: "center" }}>
              {g.supplier_id && canDraft && <input type="checkbox" name="supplierIds" value={g.supplier_id} defaultChecked aria-label={t("Order from {name}", { name: g.supplier_name ?? "" })} />}
              {g.supplier_name ?? t("No supplier known")}
            </h3>
            {!g.supplier_id && <p className="muted">{t("Add a price under Supplier prices so these can be ordered.")}</p>}
            <div className="scroll"><table className="data">
              <thead><tr><th>{t("Product")}</th><th style={right}>{t("Short by")}</th><th style={right}>{t("Order")}</th><th style={right}>{t("Price")}</th></tr></thead>
              <tbody>{g.lines.map((l) => <tr key={l.product_id}><td>{l.name} <span className="muted mono">{l.sku}</span></td><td className="num" style={right}>{l.short_by}</td><td className="num" style={right}>{l.qty}</td><td className="num" style={right}>{g.supplier_id ? Number(l.unit_cost) : ""}</td></tr>)}</tbody>
            </table></div>
          </div>
        ))}
        {canDraft && withSupplier.length > 0 && <label>{t("For outlet")}<select name="outletId">{outlets.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</select></label>}
      </Form>
    </main>
  );
}
