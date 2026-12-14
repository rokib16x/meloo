import { listProducts } from "@modules/catalog/service";
import { listParties } from "@modules/contacts/service";
import { listVendorPrices } from "@modules/purchase/service";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { Form } from "../../ui/form";
import { orNotFound, userCan } from "../../ui/can";
import { removeVendorPriceAction, setVendorPriceAction } from "../actions";
import { AddDialog, DeleteForm, RowMenu } from "@/app/ui/kit/dialogs";
import { ControlPanel } from "@/app/ui/kit/control-panel";

export const dynamic = "force-dynamic";
const right = { textAlign: "right" } as const;

export default async function VendorPrices() {
  const s = await requireSession();
  const t = await getT();
  const rows = await orNotFound(listVendorPrices(s));
  const canEdit = await userCan(s, "purchase.vendorprice", "create");
  const [suppliers, products] = canEdit ? await Promise.all([listParties(s, { role: "supplier", pageSize: 300 }), listProducts(s, { pageSize: 500 })]) : [{ rows: [] }, { rows: [] }];
  return (
    <main>
      <ControlPanel crumbs={[{ label: t("Supplier prices") }]} />
      <p className="lead">{t("What each supplier charges for a product, from which quantity, and how many days they take. \"What to buy\" uses these to pick the best supplier.")}</p>
      <div className="scroll"><table className="data">
        <thead><tr><th>{t("Product")}</th><th>{t("Supplier")}</th><th style={right}>{t("From qty")}</th><th style={right}>{t("Price")}</th><th style={right}>{t("Days")}</th><th /></tr></thead>
        <tbody>
          {rows.map((v) => <tr key={v.id}><td>{v.product_name}</td><td>{v.supplier_name}</td><td className="num" style={right}>{Number(v.min_qty)}</td><td className="num" style={right}>{Number(v.price)}</td><td className="num" style={right}>{v.lead_days}</td><td>{canEdit && <RowMenu><DeleteForm action={removeVendorPriceAction} label={t("Remove")} confirm={t("Delete this? This can't be undone.")}><input type="hidden" name="id" value={v.id} /></DeleteForm></RowMenu>}</td></tr>)}
          {rows.length === 0 && <tr><td colSpan={6} className="muted">{t("No supplier prices yet.")}</td></tr>}
        </tbody>
      </table></div>
      {canEdit && (
        <AddDialog title={t("Save price")} trigger={t("New")} where="top">
          <Form action={setVendorPriceAction} submit={t("Save price")}>
            <label>{t("Supplier")}<select name="supplierId">{suppliers.rows.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
            <label>{t("Product")}<select name="productId">{products.rows.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
            <label>{t("From quantity")}<input name="minQty" inputMode="decimal" defaultValue="1" /></label>
            <label>{t("Price")}<input name="price" inputMode="decimal" required /></label>
            <label>{t("Days to deliver")}<input name="leadDays" type="number" min={0} defaultValue={0} /></label>
          </Form>
        </AddDialog>
      )}
    </main>
  );
}
