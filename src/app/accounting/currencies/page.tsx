import { listCurrencies } from "@modules/accounting/currency";
import { requireSession } from "@/platform/auth/next";
import { Form } from "../../ui/form";
import { orNotFound, userCan } from "../../ui/can";
import { addCurrencyAction, setRateAction, toggleCurrencyAction } from "../actions";

export const dynamic = "force-dynamic";
const right = { textAlign: "right" } as const;

export default async function Currencies() {
  const s = await requireSession();
  const rows = await orNotFound(listCurrencies(s));
  const canEdit = await userCan(s, "accounting.currency", "create");
  const today = new Date().toISOString().slice(0, 10);
  const foreign = rows.filter((r) => !r.is_base && r.is_active);
  return (
    <main>
      <h1>Currencies</h1>
      <p className="lead">Your books are kept in {rows.find((r) => r.is_base)?.code}. An invoice or payment in another currency is converted at that day's rate (or the latest rate before it). When a payment settles an invoice at a different rate, the difference is booked as an exchange gain or loss.</p>
      <div className="scroll"><table className="data">
        <thead><tr><th>Currency</th><th style={right}>Latest rate</th><th>As of</th><th /></tr></thead>
        <tbody>
          {rows.map((c) => (
            <tr key={c.code}>
              <td><span className="mono">{c.code}</span> {c.name} {c.is_base && <span className="badge info">base</span>} {!c.is_active && <span className="badge">off</span>}</td>
              <td className="num" style={right}>{c.is_base ? "1" : c.latest_rate ? Number(c.latest_rate) : <span className="muted">none yet</span>}</td>
              <td>{c.latest_date}</td>
              <td>{canEdit && !c.is_base && <form action={toggleCurrencyAction}><input type="hidden" name="code" value={c.code} /><input type="hidden" name="active" value={c.is_active ? "no" : "yes"} /><button className="btn ghost" type="submit">{c.is_active ? "Turn off" : "Turn on"}</button></form>}</td>
            </tr>
          ))}
        </tbody>
      </table></div>
      {canEdit && (
        <div className="grid" style={{ marginTop: 16 }}>
          <div className="card">
            <h3>Add a currency</h3>
            <Form action={addCurrencyAction} submit="Add">
              <label>Code<input name="code" maxLength={3} required placeholder="USD" /></label>
              <label>Name<input name="name" required placeholder="US dollar" /></label>
              <label>Symbol<input name="symbol" maxLength={5} placeholder="$" /></label>
            </Form>
          </div>
          {foreign.length > 0 && (
            <div className="card">
              <h3>Set a rate</h3>
              <Form action={setRateAction} submit="Save rate">
                <label>Currency<select name="code">{foreign.map((c) => <option key={c.code} value={c.code}>{c.code}</option>)}</select></label>
                <label>Date<input type="date" name="date" defaultValue={today} required /></label>
                <label>One unit is worth (in {rows.find((r) => r.is_base)?.code})<input name="rate" inputMode="decimal" required /></label>
              </Form>
            </div>
          )}
        </div>
      )}
    </main>
  );
}
