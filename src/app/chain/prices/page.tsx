import Link from "next/link";
import { listProducts } from "@modules/catalog/service";
import { listChainOutlets, listGroups, listPricePushes } from "@modules/chain/service";
import { getT } from "@/i18n/server";
import { requireSession } from "@/platform/auth/next";
import { Form } from "../../ui/form";
import { orNotFound, userCan } from "../../ui/can";
import { pushDraftAction } from "../actions";
import { ControlPanel } from "@/app/ui/kit/control-panel";

export const dynamic = "force-dynamic";
const BADGE = { draft: "info", pushed: "ok", cancelled: "bad" } as const;

export default async function Pushes() {
  const s = await requireSession();
  const t = await getT();
  const pushes = await orNotFound(listPricePushes(s));
  const canCreate = await userCan(s, "chain.push", "create");
  const [products, outlets, groups] = canCreate ? await Promise.all([listProducts(s, { pageSize: 500 }), listChainOutlets(s), listGroups(s)]) : [{ rows: [] }, [], []];
  return (
    <main>
      <ControlPanel crumbs={[{ label: t("Price pushes") }]} />
      <p className="lead">{t("Draft new prices for some outlets, check them, then push. From the start date each outlet's till charges the new price. A price list or a manager's own price still comes first.")}</p>
      <div className="scroll"><table className="data">
        <thead><tr><th>{t("Change")}</th><th>{t("From")}</th><th>{t("Prices")}</th><th>{t("Outlets")}</th><th>{t("Status")}</th></tr></thead>
        <tbody>
          {pushes.map((p) => <tr key={p.id}><td><Link href={`/chain/prices/${p.id}`}>{p.number}</Link> {p.name}</td><td>{p.effective_from}</td><td>{p.lines.length}</td><td>{p.outlets.length}</td><td><span className={`badge ${BADGE[p.status]}`}>{p.status === "draft" ? t("Draft") : p.status === "pushed" ? t("Pushed") : t("Cancelled")}</span></td></tr>)}
          {pushes.length === 0 && <tr><td colSpan={5} className="muted">{t("No price changes yet.")}</td></tr>}
        </tbody>
      </table></div>
      {canCreate && (
        <div className="card" style={{ maxWidth: 620, marginTop: 16 }}>
          <h3>{t("Draft a price change")}</h3>
          <Form action={pushDraftAction} submit={t("Save draft")}>
            <label>{t("Name")}<input name="name" required placeholder={t("Winter menu prices")} /></label>
            <label>{t("Starts on")}<input type="date" name="effectiveFrom" defaultValue={new Date().toISOString().slice(0, 10)} /></label>
            <label className="checks"><span><input type="checkbox" name="allOutlets" /> {t("Every outlet")}</span></label>
            {groups.length > 0 && <fieldset><legend>{t("Groups")}</legend><div className="checks">{groups.map((g) => <label key={g.id}><span><input type="checkbox" name="groupIds" value={g.id} /> {g.name}</span></label>)}</div></fieldset>}
            <fieldset><legend>{t("Outlets")}</legend><div className="checks">{outlets.map((o) => <label key={o.outlet_id}><span><input type="checkbox" name="outletIds" value={o.outlet_id} /> {o.name}</span></label>)}</div></fieldset>
            {[0, 1, 2, 3, 4, 5].map((i) => (
              <div className="refund-row" key={i}>
                <select name={`p${i}`} aria-label={t("Product {n}", { n: i + 1 })}><option value="">{t("Product {n}", { n: i + 1 })}</option>{products.rows.map((p) => <option key={p.id} value={p.id}>{p.name} ({Number(p.sale_price)})</option>)}</select>
                <input name={`price${i}`} inputMode="decimal" placeholder={t("New price")} style={{ width: 110 }} aria-label={t("Price {n}", { n: i + 1 })} />
              </div>
            ))}
          </Form>
        </div>
      )}
    </main>
  );
}
