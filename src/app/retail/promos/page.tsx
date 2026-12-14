import { listProducts } from "@modules/catalog/service";
import { listPromos } from "@modules/retail/service";
import { getT } from "@/i18n/server";
import { requireSession } from "@/platform/auth/next";
import { Form } from "../../ui/form";
import { orNotFound, userCan } from "../../ui/can";
import { createPromoAction, deletePromoAction, togglePromoAction } from "../actions";
import { DeleteForm, RowMenu } from "@/app/ui/kit/dialogs";
import { ControlPanel } from "@/app/ui/kit/control-panel";

export const dynamic = "force-dynamic";
const right = { textAlign: "right" } as const;

export default async function Promos() {
  const s = await requireSession();
  const t = await getT();
  const promos = await orNotFound(listPromos(s));
  const canEdit = await userCan(s, "retail.promo", "create");
  const products = canEdit ? (await listProducts(s, { pageSize: 500 })).rows : [];
  return (
    <main>
      <ControlPanel crumbs={[{ label: t("Promotions") }]} />
      <p className="lead">{t("A percentage or an amount off one product, for a period, from a minimum quantity. The till applies the best one on top of the price list. A price typed by hand is never changed.")}</p>
      <div className="scroll"><table className="data">
        <thead><tr><th>{t("Name")}</th><th>{t("Product")}</th><th style={right}>{t("Off")}</th><th style={right}>{t("From qty")}</th><th>{t("When")}</th><th /></tr></thead>
        <tbody>
          {promos.map((p) => (
            <tr key={p.id}>
              <td>{p.name} {!p.is_active && <span className="badge">{t("off")}</span>}</td><td>{p.product_name}</td>
              <td className="num" style={right}>{p.kind === "percent" ? `${Number(p.value)}%` : Number(p.value)}</td><td className="num" style={right}>{Number(p.min_qty)}</td>
              <td>{p.starts_on || p.ends_on ? t("{from} to {to}", { from: p.starts_on ?? "…", to: p.ends_on ?? "…" }) : t("always")}</td>
              <td style={{ whiteSpace: "nowrap" }}>{canEdit && <>
                <form action={togglePromoAction} style={{ display: "inline" }}><input type="hidden" name="id" value={p.id} /><input type="hidden" name="active" value={p.is_active ? "no" : "yes"} /><button className="btn ghost" type="submit">{p.is_active ? t("Turn off") : t("Turn on")}</button></form>{" "}
                <RowMenu><DeleteForm action={deletePromoAction} label={t("Delete")} confirm={t("Delete this? This can't be undone.")}><input type="hidden" name="id" value={p.id} /></DeleteForm></RowMenu></>}</td>
            </tr>
          ))}
          {promos.length === 0 && <tr><td colSpan={6} className="muted">{t("No promotions yet.")}</td></tr>}
        </tbody>
      </table></div>
      {canEdit && (
        <div className="card" style={{ maxWidth: 440, marginTop: 16 }}>
          <h3>{t("New promotion")}</h3>
          <Form action={createPromoAction} submit={t("Add promotion")}>
            <label>{t("Name")}<input name="name" required placeholder={t("Eid special")} /></label>
            <label>{t("Product")}<select name="productId">{products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
            <label>{t("Type")}<select name="kind"><option value="percent">{t("Percent off")}</option><option value="amount">{t("Amount off each")}</option></select></label>
            <label>{t("Value")}<input name="value" inputMode="decimal" required /></label>
            <label>{t("From quantity")}<input name="minQty" inputMode="decimal" defaultValue="1" /></label>
            <label>{t("Coupon code (optional)")}<input name="code" placeholder="WELCOME20" /></label>
            <label>{t("Most times it can be used (optional)")}<input name="maxUses" type="number" min={1} /></label>
            <label>{t("Starts on")}<input type="date" name="startsOn" /></label>
            <label>{t("Ends on")}<input type="date" name="endsOn" /></label>
          </Form>
        </div>
      )}
    </main>
  );
}
