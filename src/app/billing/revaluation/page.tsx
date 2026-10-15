import { listRevaluations } from "@modules/billing/revaluation";
import { requireSession } from "@/platform/auth/next";
import { Form } from "../../ui/form";
import { orNotFound, userCan } from "../../ui/can";
import { revalueAction } from "../actions";

export const dynamic = "force-dynamic";
const right = { textAlign: "right" } as const;

export default async function Revaluation() {
  const s = await requireSession();
  const rows = await orNotFound(listRevaluations(s));
  const canRun = await userCan(s, "accounting.move", "lock");
  const lastDay = new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), 0)).toISOString().slice(0, 10);
  return (
    <main style={{ maxWidth: 640 }}>
      <h1>Exchange revaluation</h1>
      <p className="lead">At the end of a period, bring what customers owe and suppliers are owed in foreign currencies to the closing rate. The unrealised gain or loss is booked on that day and reversed the next, so the real difference is still booked when the money moves.</p>
      <div className="scroll"><table className="data">
        <thead><tr><th>As of</th><th style={right}>Net effect (gain +)</th><th>Entry</th></tr></thead>
        <tbody>
          {rows.map((r) => <tr key={r.id}><td>{r.as_of}</td><td className="num" style={right}>{r.net_effect}</td><td className="mono">{r.move_number}</td></tr>)}
          {rows.length === 0 && <tr><td colSpan={3} className="muted">Never run.</td></tr>}
        </tbody>
      </table></div>
      {canRun && (
        <div className="card" style={{ marginTop: 16 }}>
          <Form action={revalueAction} submit="Revalue">
            <label>As of (closing date)<input type="date" name="asOf" defaultValue={lastDay} required /></label>
            <p className="muted">Set the closing rate of each currency under Accounting → Currencies first.</p>
          </Form>
        </div>
      )}
    </main>
  );
}
