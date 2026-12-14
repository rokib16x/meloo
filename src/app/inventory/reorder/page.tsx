import { DeleteForm, RowMenu } from "@/app/ui/kit/dialogs";
import { reorderReport } from "@modules/inventory/service";
import { getT } from "@/i18n/server";
import { requireSession } from "@/platform/auth/next";
import { Form } from "../../ui/form";
import { orNotFound, userCan } from "../../ui/can";
import { loadPickers, ProductSelect } from "../pickers";
import { removeReorderAction, setReorderAction } from "../actions";
import { ControlPanel } from "@/app/ui/kit/control-panel";

export const dynamic = "force-dynamic";

export default async function ReorderPage() {
  const s = await requireSession();
  const t = await getT();
  const [rows, canEdit, pick] = await orNotFound(Promise.all([reorderReport(s), userCan(s, "inventory.reorder", "write"), loadPickers(s)]));
  const low = rows.filter((r) => Number(r.short_by) > 0);
  return (
    <main>
      <ControlPanel crumbs={[{ label: t("Reorder") }]} />
      <p className="muted">{low.length ? (low.length === 1 ? t("1 product is below the minimum.") : t("{n} products are below the minimum.", { n: low.length })) : t("Nothing is below its minimum.")}</p>
      <div className="scroll">
        <table className="data">
          <thead><tr><th>{t("Product")}</th><th style={{ textAlign: "right" }}>{t("On hand")}</th><th style={{ textAlign: "right" }}>{t("Minimum")}</th><th style={{ textAlign: "right" }}>{t("Order")}</th><th /></tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.product_id}>
                <td>{r.name} <span className="muted mono">{r.sku}</span></td>
                <td className="num" style={{ textAlign: "right" }}>{Number(r.on_hand)} {r.uom}</td>
                <td className="num" style={{ textAlign: "right" }}>{Number(r.min_qty)}</td>
                <td className="num" style={{ textAlign: "right" }}>{Number(r.reorder_qty) > 0 ? Number(r.reorder_qty) : Number(r.short_by) > 0 ? Number(r.short_by) : ""}</td>
                <td>
                  {Number(r.short_by) > 0 ? <span className="badge bad">{t("Low, short by {n}", { n: Number(r.short_by) })}</span> : <span className="badge ok">{t("OK")}</span>}{" "}
                  {canEdit && (
                    <RowMenu><DeleteForm action={removeReorderAction} label={t("Remove")} confirm={t("Delete this? This can\'t be undone.")}><input type="hidden" name="productId" value={r.product_id} /></DeleteForm></RowMenu>
                  )}
                </td>
              </tr>
            ))}
            {rows.length === 0 && <tr><td colSpan={5} className="muted">{t("No reorder points yet.")}</td></tr>}
          </tbody>
        </table>
      </div>
      {canEdit && (
        <>
          <h2>{t("Set a reorder point")}</h2>
          <div className="card" style={{ maxWidth: 460 }}>
            <Form action={setReorderAction} submit={t("Save")}>
              <ProductSelect products={pick.products} />
              <label>{t("Minimum on hand")}<input name="minQty" inputMode="decimal" required /></label>
              <label>{t("Order quantity (optional)")}<input name="reorderQty" inputMode="decimal" /></label>
            </Form>
          </div>
        </>
      )}
    </main>
  );
}
