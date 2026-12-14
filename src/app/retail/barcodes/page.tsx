import { listProducts } from "@modules/catalog/service";
import { listBarcodes } from "@modules/retail/service";
import { getT } from "@/i18n/server";
import { requireSession } from "@/platform/auth/next";
import { Form } from "../../ui/form";
import { orNotFound, userCan } from "../../ui/can";
import { addBarcodeAction, removeBarcodeAction } from "../actions";
import { RowMenu } from "@/app/ui/kit/dialogs";
import { ControlPanel } from "@/app/ui/kit/control-panel";

export const dynamic = "force-dynamic";
const right = { textAlign: "right" } as const;

export default async function Barcodes() {
  const s = await requireSession();
  const t = await getT();
  const codes = await orNotFound(listBarcodes(s));
  const canEdit = await userCan(s, "retail.barcode", "create");
  const products = canEdit ? (await listProducts(s, { pageSize: 500 })).rows : [];
  return (
    <main>
      <ControlPanel crumbs={[{ label: t("Barcodes") }]} />
      <p className="lead">{t("A product's own barcode is set on the product. Add carton and pack barcodes here: scanning one adds the whole pack.")}</p>
      <div className="scroll"><table className="data">
        <thead><tr><th>{t("Code")}</th><th>{t("Product")}</th><th style={right}>{t("Adds")}</th><th>{t("Label")}</th><th /></tr></thead>
        <tbody>
          {codes.map((b) => <tr key={b.id}><td className="mono">{b.code}</td><td>{b.product_name}</td><td className="num" style={right}>{Number(b.pack_qty)}</td><td>{b.label}</td><td>{canEdit && <RowMenu><Form action={removeBarcodeAction} submit={t("Remove")} className="danger" tone="ghost" confirm={t("Delete this? This can't be undone.")}><input type="hidden" name="id" value={b.id} /></Form></RowMenu>}</td></tr>)}
          {codes.length === 0 && <tr><td colSpan={5} className="muted">{t("No extra barcodes yet.")}</td></tr>}
        </tbody>
      </table></div>
      {canEdit && (
        <div className="card" style={{ maxWidth: 440, marginTop: 16 }}>
          <h3>{t("Add a barcode")}</h3>
          <Form action={addBarcodeAction} submit={t("Add barcode")}>
            <label>{t("Product")}<select name="productId">{products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
            <label>{t("Code")}<input name="code" required /></label>
            <label>{t("Adds this many")}<input name="packQty" inputMode="decimal" defaultValue="1" /></label>
            <label>{t("Label")}<input name="label" placeholder={t("Carton of 12")} /></label>
          </Form>
        </div>
      )}
    </main>
  );
}
