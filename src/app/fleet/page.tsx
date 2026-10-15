import { catalogue } from "@modules/index";
import { listVehicles, vanProfit } from "@modules/fleet/service";
import { requireSession } from "@/platform/auth/next";
import { outletChoices } from "@/platform/org/outlets";
import { Form } from "../ui/form";
import { orNotFound, userCan } from "../ui/can";
import { addVehicleAction, toggleVehicleAction } from "./actions";

export const dynamic = "force-dynamic";

export default async function FleetHome({ searchParams }: { searchParams: Promise<{ from?: string; to?: string }> }) {
  const sp = await searchParams;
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
      <h1>Vans and profit</h1>
      <form className="toolbar" action="/fleet">
        <label>From <input type="date" name="from" defaultValue={from} /></label>
        <label>To <input type="date" name="to" defaultValue={to} /></label>
        <button className="btn ghost" type="submit">Show</button>
      </form>
      <div className="scroll"><table className="data">
        <thead><tr><th>Van</th><th style={{ textAlign: "right" }}>Trips</th><th style={{ textAlign: "right" }}>Income</th><th style={{ textAlign: "right" }}>Costs</th><th style={{ textAlign: "right" }}>Profit</th><th /></tr></thead>
        <tbody>
          {profit.map((v) => (
            <tr key={v.vehicle_id}>
              <td>{v.reg_no} {v.name && <span className="muted">{v.name}</span>} {status.get(v.vehicle_id) === "sold" && <span className="badge bad">sold</span>}</td>
              <td className="num" style={{ textAlign: "right" }}>{v.trips}</td><td className="num" style={{ textAlign: "right" }}>{v.income}</td><td className="num" style={{ textAlign: "right" }}>{v.expense}</td>
              <td className="num" style={{ textAlign: "right" }}><strong>{v.profit}</strong></td>
              <td>{canAdd && <Form action={toggleVehicleAction} submit={status.get(v.vehicle_id) === "sold" ? "Back in service" : "Mark sold"} className=""><input type="hidden" name="id" value={v.vehicle_id} />{status.get(v.vehicle_id) !== "sold" && <input type="hidden" name="sold" value="yes" />}</Form>}</td>
            </tr>
          ))}
          {profit.length === 0 && <tr><td colSpan={6} className="muted">No vans yet.</td></tr>}
        </tbody>
      </table></div>
      <p className="muted">Income and costs include invoices, fuel, toll, crew pay and depreciation tagged with the van.</p>
      {canAdd && (
        <>
          <h2>Add a van</h2>
          <div className="card" style={{ maxWidth: 480 }}>
            <Form action={addVehicleAction} submit="Add van">
              <label>Registration<input name="regNo" required /></label>
              <label>Name<input name="name" /></label>
              <label>Capacity (kg)<input name="capacityKg" inputMode="decimal" /></label>
              <label>Purchase cost<input name="purchaseCost" inputMode="decimal" defaultValue="0" /></label>
              <label>Purchased on<input name="purchasedOn" type="date" /></label>
              <label>Outlet<select name="outletId">{outlets.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</select></label>
            </Form>
          </div>
        </>
      )}
    </main>
  );
}
