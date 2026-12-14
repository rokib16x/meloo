import { catalogue } from "@modules/index";
import { listVehicles, vanProfit } from "@modules/fleet/service";
import { getT } from "@/i18n/server";
import { requireSession } from "@/platform/auth/next";
import { outletChoices } from "@/platform/org/outlets";
import { Form } from "../ui/form";
import { orNotFound, userCan } from "../ui/can";
import { addVehicleAction, toggleVehicleAction } from "./actions";
import { AddDialog } from "@/app/ui/kit/dialogs";
import { ControlPanel } from "@/app/ui/kit/control-panel";

export const dynamic = "force-dynamic";

export default async function FleetHome({ searchParams }: { searchParams: Promise<{ from?: string; to?: string }> }) {
  const sp = await searchParams;
  const t = await getT();
  const s = await requireSession();
  const now = new Date();
  const from = sp.from || new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString().slice(0, 10);
  const to = sp.to || new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 0)).toISOString().slice(0, 10);
  const [vans, profit] = await orNotFound(Promise.all([listVehicles(s), vanProfit(s, { from, to })]));
  const canAdd = await userCan(s, "fleet.vehicle", "create");
  const outlets = canAdd ? await outletChoices(s, catalogue, "fleet.vehicle", "create") : [];
  const status = new Map(vans.map((v) => [v.id, v.status]));
  return (
    <main>
      <ControlPanel crumbs={[{ label: t("Vans and profit") }]} />
      <form className="toolbar" action="/fleet">
        <label>{t("From")} <input type="date" name="from" defaultValue={from} /></label>
        <label>{t("To")} <input type="date" name="to" defaultValue={to} /></label>
        <button className="btn ghost" type="submit">{t("Show")}</button>
      </form>
      <div className="scroll"><table className="data">
        <thead><tr><th>{t("Van")}</th><th style={{ textAlign: "right" }}>{t("Trips")}</th><th style={{ textAlign: "right" }}>{t("Income")}</th><th style={{ textAlign: "right" }}>{t("Costs")}</th><th style={{ textAlign: "right" }}>{t("Profit")}</th><th /></tr></thead>
        <tbody>
          {profit.map((v) => (
            <tr key={v.vehicle_id}>
              <td>{v.reg_no} {v.name && <span className="muted">{v.name}</span>} {status.get(v.vehicle_id) === "sold" && <span className="badge bad">{t("sold")}</span>}</td>
              <td className="num" style={{ textAlign: "right" }}>{v.trips}</td><td className="num" style={{ textAlign: "right" }}>{v.income}</td><td className="num" style={{ textAlign: "right" }}>{v.expense}</td>
              <td className="num" style={{ textAlign: "right" }}><strong>{v.profit}</strong></td>
              <td>{canAdd && <Form action={toggleVehicleAction} submit={status.get(v.vehicle_id) === "sold" ? t("Back in service") : t("Mark sold")} className=""><input type="hidden" name="id" value={v.vehicle_id} />{status.get(v.vehicle_id) !== "sold" && <input type="hidden" name="sold" value="yes" />}</Form>}</td>
            </tr>
          ))}
          {profit.length === 0 && <tr><td colSpan={6} className="muted">{t("No vans yet.")}</td></tr>}
        </tbody>
      </table></div>
      <p className="muted">{t("Income and costs include invoices, fuel, toll, crew pay and depreciation tagged with the van.")}</p>
      {canAdd && (
        <>
          <h2>{t("Add a van")}</h2>
          <AddDialog title={t("Add van")} trigger={t("New")} where="top">
            <Form action={addVehicleAction} submit={t("Add van")}>
              <label>{t("Registration")}<input name="regNo" required /></label>
              <label>{t("Name")}<input name="name" /></label>
              <label>{t("Capacity (kg)")}<input name="capacityKg" inputMode="decimal" /></label>
              <label>{t("Purchase cost")}<input name="purchaseCost" inputMode="decimal" defaultValue="0" /></label>
              <label>{t("Purchased on")}<input name="purchasedOn" type="date" /></label>
              <label>{t("Outlet")}<select name="outletId">{outlets.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</select></label>
            </Form>
          </AddDialog>
        </>
      )}
    </main>
  );
}
