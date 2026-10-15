import { listFiscalPositions, listTaxes, listTerms, partyPositions } from "@modules/billing/service";
import { requireSession } from "@/platform/auth/next";
import { Form } from "../../ui/form";
import { orNotFound, userCan } from "../../ui/can";
import { assignPositionAction, createPositionAction, saveTaxAction, saveTermAction, toggleTaxAction, toggleTermAction } from "../actions";

export const dynamic = "force-dynamic";
const right = { textAlign: "right" } as const;

export default async function BillingSettings() {
  const s = await requireSession();
  const [taxes, terms, positions, people] = await orNotFound(Promise.all([listTaxes(s, { includeInactive: true }), listTerms(s, true), listFiscalPositions(s), partyPositions(s)]));
  const canEdit = await userCan(s, "billing.setup", "create");
  const toggle = (action: (f: FormData) => Promise<void>, id: string, on: boolean) => (
    <form action={action}><input type="hidden" name="id" value={id} /><input type="hidden" name="active" value={on ? "no" : "yes"} /><button className="btn ghost" type="submit">{on ? "Turn off" : "Turn on"}</button></form>
  );
  return (
    <main>
      <h1>Taxes and payment terms</h1>
      <p className="lead">Invoices and bills pick from these. Turning one off hides it from new documents; old documents keep what they used.</p>
      <div className="grid">
        <div>
          <h2>Taxes</h2>
          <div className="scroll"><table className="data">
            <thead><tr><th>Name</th><th style={right}>Rate</th><th>Used for</th><th /></tr></thead>
            <tbody>{taxes.map((t) => <tr key={t.id}><td>{t.name} {!t.is_active && <span className="badge">off</span>}</td><td className="num" style={right}>{Number(t.rate)}%</td><td>{t.scope === "both" ? "Sales and purchases" : t.scope === "sales" ? "Sales" : "Purchases"}</td><td>{canEdit && toggle(toggleTaxAction, t.id, t.is_active)}</td></tr>)}</tbody>
          </table></div>
          {canEdit && (
            <div className="card" style={{ marginTop: 12 }}>
              <Form action={saveTaxAction} submit="Add tax">
                <label>Name<input name="name" required placeholder="VAT 15%" /></label>
                <label>Rate (%)<input name="rate" inputMode="decimal" required /></label>
                <label>Used for<select name="scope"><option value="both">Sales and purchases</option><option value="sales">Sales</option><option value="purchase">Purchases</option></select></label>
              </Form>
            </div>
          )}
        </div>
        <div>
          <h2>Payment terms</h2>
          <div className="scroll"><table className="data">
            <thead><tr><th>Name</th><th style={right}>Days</th><th /></tr></thead>
            <tbody>{terms.map((t) => <tr key={t.id}><td>{t.name} {!t.is_active && <span className="badge">off</span>}</td><td className="num" style={right}>{t.days}</td><td>{canEdit && toggle(toggleTermAction, t.id, t.is_active)}</td></tr>)}</tbody>
          </table></div>
          {canEdit && (
            <div className="card" style={{ marginTop: 12 }}>
              <Form action={saveTermAction} submit="Add terms">
                <label>Name<input name="name" required placeholder="Net 45" /></label>
                <label>Days until due<input name="days" type="number" min={0} max={365} required /></label>
              </Form>
            </div>
          )}
        </div>
      </div>

      <h2>Fiscal positions</h2>
      <p className="lead">A customer or supplier under a fiscal position gets one tax rate swapped for another on every invoice, for example 15% becomes 0% for an exporter.</p>
      <div className="scroll"><table className="data">
        <thead><tr><th>Name</th><th>Swaps</th><th style={right}>Contacts</th></tr></thead>
        <tbody>
          {positions.map((p) => <tr key={p.id}><td>{p.name}</td><td>{p.mappings.map((m) => `${Number(m.from_rate)}% → ${Number(m.to_rate)}%`).join(", ")}</td><td className="num" style={right}>{p.customers}</td></tr>)}
          {positions.length === 0 && <tr><td colSpan={3} className="muted">None yet.</td></tr>}
        </tbody>
      </table></div>
      {canEdit && (
        <div className="grid" style={{ marginTop: 12 }}>
          <div className="card">
            <Form action={createPositionAction} submit="Add position">
              <label>Name<input name="name" required placeholder="Export 0%" /></label>
              <label>Rate swaps, one per line<textarea name="mappings" rows={3} required placeholder={"15 = 0\n5 = 0"} /></label>
            </Form>
          </div>
          {positions.length > 0 && (
            <div className="card">
              <h3>Who is under which position</h3>
              {people.slice(0, 100).map((c) => (
                <form key={c.party_id} action={assignPositionAction} style={{ display: "flex", gap: 6, marginBottom: 6 }}>
                  <input type="hidden" name="partyId" value={c.party_id} />
                  <span style={{ flex: 1 }}>{c.party_name}</span>
                  <select name="positionId" defaultValue={c.position_id ?? ""}><option value="">None</option>{positions.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
                  <button className="btn ghost" type="submit">Set</button>
                </form>
              ))}
            </div>
          )}
        </div>
      )}
    </main>
  );
}
