import Link from "next/link";
import { catalogue } from "@modules/index";
import { dailySales, listRegisters, listSessions, openSessionFor } from "@modules/pos/service";
import { requireSession } from "@/platform/auth/next";
import { outletChoices } from "@/platform/org/outlets";
import { Form } from "../ui/form";
import { orNotFound, userCan } from "../ui/can";
import { when } from "../ui/time";
import { addRegisterAction, openShiftAction } from "./actions";

export const dynamic = "force-dynamic";
const right = { textAlign: "right" } as const;

export default async function PosHome() {
  const s = await requireSession();
  const [registers, shifts] = await orNotFound(Promise.all([listRegisters(s), listSessions(s, { limit: 15 })]));
  const open = new Map<string, string | undefined>();
  for (const r of registers) open.set(r.id, (await openSessionFor(s, r.id).catch(() => null))?.id);
  const canAdd = await userCan(s, "pos.register", "create");
  const canReport = await userCan(s, "pos.order", "refund");
  const outlets = canAdd ? await outletChoices(s, catalogue, "pos.register", "create") : [];
  const today = new Date().toISOString().slice(0, 10);
  const monthStart = today.slice(0, 8) + "01";
  const daily = canReport ? await dailySales(s, { from: monthStart, to: today }).catch(() => []) : [];
  return (
    <main>
      <h1>Registers</h1>
      <div className="grid">
        {registers.map((r) => (
          <section className="card" key={r.id}>
            <h3>{r.name}</h3>
            {open.get(r.id) ? (
              <>
                <p><span className="badge ok">Shift open</span></p>
                <div className="actions"><Link className="btn" href={`/pos/register/${r.id}`}>Open the till</Link><Link className="btn ghost" href={`/pos/shifts/${open.get(r.id)}`}>Shift</Link></div>
              </>
            ) : (
              <Form action={openShiftAction} submit="Open shift">
                <input type="hidden" name="registerId" value={r.id} />
                <label>Cash in the drawer<input name="openingCash" inputMode="decimal" defaultValue="0" /></label>
              </Form>
            )}
          </section>
        ))}
        {registers.length === 0 && <p className="note">No registers yet.{canAdd ? " Add the first one below." : " Ask a manager to add one."}</p>}
      </div>

      <h2>Recent shifts</h2>
      <div className="scroll"><table className="data">
        <thead><tr><th>Shift</th><th>Register</th><th>Opened</th><th>Status</th><th style={right}>Sales</th><th style={right}>Counted</th></tr></thead>
        <tbody>
          {shifts.map((x) => (
            <tr key={x.id}>
              <td><Link href={`/pos/shifts/${x.id}`}>{x.number}</Link></td><td>{x.register_name}</td><td>{when(x.opened_at)}</td>
              <td><span className={`badge ${x.status === "open" ? "ok" : ""}`}>{x.status}</span></td>
              <td className="num" style={right}>{x.sales_total}</td><td className="num" style={right}>{x.counted_cash ?? "—"}</td>
            </tr>
          ))}
          {shifts.length === 0 && <tr><td colSpan={6} className="muted">No shifts yet.</td></tr>}
        </tbody>
      </table></div>

      {canReport && daily.length > 0 && (
        <>
          <h2>Sales this month</h2>
          <div className="scroll"><table className="data">
            <thead><tr><th>Day</th><th>Outlet</th><th style={right}>Sales</th><th style={right}>Net</th><th style={right}>VAT</th></tr></thead>
            <tbody>{daily.map((d) => <tr key={d.day + d.outlet_id}><td>{d.day}</td><td>{d.outlet_name}</td><td className="num" style={right}>{d.orders}</td><td className="num" style={right}><strong>{d.net}</strong></td><td className="num" style={right}>{d.tax}</td></tr>)}</tbody>
          </table></div>
        </>
      )}

      {canAdd && (
        <>
          <h2>Add a register</h2>
          <div className="card" style={{ maxWidth: 420 }}>
            <Form action={addRegisterAction} submit="Add register">
              <label>Name<input name="name" required placeholder="Till 1" /></label>
              <label>Outlet<select name="outletId">{outlets.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</select></label>
              <label>Default VAT %<input name="defaultTaxRate" inputMode="decimal" defaultValue="0" /></label>
            </Form>
          </div>
        </>
      )}
    </main>
  );
}
