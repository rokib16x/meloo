import { listParties } from "@modules/contacts/service";
import { getLoyaltySetting, loyaltyBalances } from "@modules/retail/service";
import { requireSession } from "@/platform/auth/next";
import { Form } from "../../ui/form";
import { orNotFound, userCan } from "../../ui/can";
import { adjustLoyaltyAction, saveLoyaltyAction } from "../actions";

export const dynamic = "force-dynamic";
const right = { textAlign: "right" } as const;

export default async function Loyalty() {
  const s = await requireSession();
  const [set, balances] = await orNotFound(Promise.all([getLoyaltySetting(s), loyaltyBalances(s)]));
  const canEdit = await userCan(s, "retail.loyalty", "write");
  const customers = canEdit ? (await listParties(s, { role: "customer", pageSize: 500 }).catch(() => ({ rows: [] }))).rows : [];
  return (
    <main>
      <h1>Loyalty</h1>
      <p className="lead">Customers earn points on every sale made with their name on it. A refund takes the points back. Spend points by giving a discount at the till, then record it here.</p>
      <div className="scroll"><table className="data">
        <thead><tr><th>Customer</th><th style={right}>Points</th><th style={right}>Worth</th></tr></thead>
        <tbody>
          {balances.map((b) => <tr key={b.party_id}><td>{b.name}</td><td className="num" style={right}>{b.points}</td><td className="num" style={right}>{b.value}</td></tr>)}
          {balances.length === 0 && <tr><td colSpan={3} className="muted">No points yet.</td></tr>}
        </tbody>
      </table></div>
      {canEdit && (
        <div className="grid" style={{ marginTop: 16 }}>
          <div className="card">
            <h3>Rules</h3>
            <Form action={saveLoyaltyAction} submit="Save">
              <label className="checks"><span><input type="checkbox" name="enabled" defaultChecked={set.enabled} /> Give points on sales</span></label>
              <label>Spend this much for one point<input name="spendPerPoint" inputMode="decimal" defaultValue={Number(set.spend_per_point)} /></label>
              <label>One point is worth<input name="pointValue" inputMode="decimal" defaultValue={Number(set.point_value)} /></label>
            </Form>
          </div>
          <div className="card">
            <h3>Spend or correct points</h3>
            <Form action={adjustLoyaltyAction} submit="Record">
              <label>Customer<select name="partyId">{customers.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
              <label>Type<select name="reason"><option value="redeem">Spend points (discount given)</option><option value="adjust">Correction (use a minus to remove)</option></select></label>
              <label>Points<input name="points" inputMode="numeric" required /></label>
              <label>Note<input name="note" /></label>
            </Form>
          </div>
        </div>
      )}
    </main>
  );
}
