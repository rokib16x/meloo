import { notFound } from "next/navigation";
import { getBom } from "@modules/manufacturing/service";
import { listByProducts, listOperations, listWorkCenters } from "@modules/manufacturing/routing";
import { listProducts } from "@modules/catalog/service";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { Form } from "../../../ui/form";
import { userCan } from "../../../ui/can";
import { ControlPanel } from "../../../ui/kit/control-panel";
import { StatButtons } from "../../../ui/kit/stat-buttons";
import { BomForm } from "../../bom-form";
import { deleteBomAction, saveBomAction, saveByProductsAction, saveOperationsAction, toggleBomAction } from "../../actions";
import { RowMenu } from "@/app/ui/kit/dialogs";

export const dynamic = "force-dynamic";

export default async function BomPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const s = await requireSession();
  const t = await getT();
  const bom = await getBom(s, id).catch(() => notFound());
  const [{ rows }, canEdit, canDelete, ops, centers, byProducts] = await Promise.all([listProducts(s, { pageSize: 500 }), userCan(s, "manufacturing.bom", "write"), userCan(s, "manufacturing.bom", "delete"), listOperations(s, id), listWorkCenters(s), listByProducts(s, id)]);
  const plainGoods = rows.filter((p) => p.kind === "goods" && p.tracking === "none" && p.id !== bom.product_id);
  const goods = rows.filter((p) => p.kind === "goods").map((p) => ({ id: p.id, name: p.name, sku: p.sku }));
  const idField = <input type="hidden" name="id" value={bom.id} />;
  const right = { textAlign: "right" } as const;
  return (
    <main>
      <ControlPanel crumbs={[{ label: t("Manufacturing orders"), href: "/manufacturing" }, { label: t("Bills of materials"), href: "/manufacturing/boms" }, { label: bom.name }]}>
        <div className="rec-head no-print"><div className="toolbar">
          {canEdit && <Form action={toggleBomAction} submit={bom.is_active ? t("Switch off") : t("Switch on")} className="">{idField}<input type="hidden" name="active" value={bom.is_active ? "no" : "yes"} /></Form>}
          {canDelete && <RowMenu><Form action={deleteBomAction} submit={t("Delete")} className="danger" tone="ghost" confirm={t("Delete this? This can't be undone.")}>{idField}</Form></RowMenu>}
        </div></div>
      </ControlPanel>
      <StatButtons always stats={[{ label: t("Parts"), count: bom.lines, href: "#" }, ...(bom.cost !== null ? [{ label: t("Cost each"), count: bom.cost, href: "#" }] : [])]} />
      <p className="lead">{bom.number} · {t("makes {n} of {product}", { n: Number(bom.qty_produced), product: bom.product_name })}</p>
      {canEdit ? <div className="card"><BomForm action={saveBomAction} bom={bom} products={goods} submit={t("Save")} /></div> : (
        <div className="scroll"><table className="data"><thead><tr><th>{t("Part")}</th><th style={right}>{t("Quantity")}</th></tr></thead><tbody>{bom.lines_detail.map((l) => <tr key={l.id}><td>{l.product_name} <span className="muted">{l.sku}</span></td><td className="num" style={right}>{Number(l.qty)}</td></tr>)}</tbody></table></div>
      )}
      <h2>{t("Operations")}</h2>
      {canEdit ? (
        <div className="card"><Form action={saveOperationsAction} submit={t("Save operations")}>
          <input type="hidden" name="id" value={bom.id} />
          <div className="scroll"><table className="data">
            <thead><tr><th>{t("Operation")}</th><th>{t("Work center")}</th><th style={right}>{t("Minutes for one batch")}</th></tr></thead>
            <tbody>
              {[...ops.map((o) => ({ name: o.name, center: o.work_center_id, minutes: Number(o.minutes) })), { name: "", center: "", minutes: 0 }, { name: "", center: "", minutes: 0 }].map((o, i) => (
                <tr key={i}>
                  <td><input name="opName" defaultValue={o.name} aria-label={t("Operation")} /></td>
                  <td><select name="opCenter" defaultValue={o.center} aria-label={t("Work center")}><option value="">—</option>{centers.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></td>
                  <td><input name="opMinutes" defaultValue={o.minutes ? String(o.minutes) : ""} inputMode="decimal" aria-label={t("Minutes for one batch")} style={{ textAlign: "right", width: 100 }} /></td>
                </tr>
              ))}
            </tbody>
          </table></div>
          {centers.length === 0 && <p className="muted">{t("Add work centres first.")}</p>}
        </Form></div>
      ) : (
        <div className="scroll"><table className="data"><thead><tr><th>{t("Operation")}</th><th>{t("Work center")}</th><th style={right}>{t("Minutes for one batch")}</th></tr></thead><tbody>{ops.map((o) => <tr key={o.id}><td>{o.seq}. {o.name}</td><td>{o.work_center_name}</td><td className="num" style={right}>{Number(o.minutes)}</td></tr>)}{ops.length === 0 && <tr><td colSpan={3} className="muted">{t("No operations.")}</td></tr>}</tbody></table></div>
      )}
      <h2>{t("By-products")}</h2>
      <p className="muted">{t("Extra products this bill also yields. Each takes a share of the cost of the parts; the rest goes to the main product.")}</p>
      {canEdit ? (
        <div className="card"><Form action={saveByProductsAction} submit={t("Save by-products")}>
          <input type="hidden" name="id" value={bom.id} />
          <div className="scroll"><table className="data">
            <thead><tr><th>{t("Product")}</th><th style={right}>{t("Quantity per batch")}</th><th style={right}>{t("Share of the cost %")}</th></tr></thead>
            <tbody>
              {[...byProducts.map((b) => ({ product: b.product_id, qty: String(Number(b.qty)), share: String(Number(b.cost_share_pct)) })), { product: "", qty: "", share: "" }, { product: "", qty: "", share: "" }].map((b, i) => (
                <tr key={i}>
                  <td><select name="bpProduct" defaultValue={b.product} aria-label={t("Product")}><option value="">—</option>{plainGoods.map((p) => <option key={p.id} value={p.id}>{p.name} ({p.sku})</option>)}</select></td>
                  <td><input name="bpQty" defaultValue={b.qty} inputMode="decimal" aria-label={t("Quantity per batch")} style={{ textAlign: "right", width: 100 }} /></td>
                  <td><input name="bpShare" defaultValue={b.share} inputMode="decimal" aria-label={t("Share of the cost %")} style={{ textAlign: "right", width: 100 }} /></td>
                </tr>
              ))}
            </tbody>
          </table></div>
        </Form></div>
      ) : (
        <div className="scroll"><table className="data"><thead><tr><th>{t("Product")}</th><th style={right}>{t("Quantity per batch")}</th><th style={right}>{t("Share of the cost %")}</th></tr></thead><tbody>{byProducts.map((b) => <tr key={b.id}><td>{b.product_name}</td><td className="num" style={right}>{Number(b.qty)}</td><td className="num" style={right}>{Number(b.cost_share_pct)}</td></tr>)}{byProducts.length === 0 && <tr><td colSpan={3} className="muted">{t("None.")}</td></tr>}</tbody></table></div>
      )}
    </main>
  );
}
