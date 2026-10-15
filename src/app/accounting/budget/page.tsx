import { budgetVsActual } from "@modules/accounting/extras";
import { listAccounts } from "@modules/accounting/service";
import { requireSession } from "@/platform/auth/next";
import { Form } from "../../ui/form";
import { orNotFound, userCan } from "../../ui/can";
import { setBudgetAction } from "../actions";

export const dynamic = "force-dynamic";
const right = { textAlign: "right" } as const;

export default async function BudgetPage({ searchParams }: { searchParams: Promise<{ from?: string; to?: string }> }) {
  const sp = await searchParams;
  const s = await requireSession();
  const year = new Date().getFullYear();
  const from = sp.from || `${year}-01-01`;
  const to = sp.to || `${year}-12-31`;
  const rows = await orNotFound(budgetVsActual(s, { from, to }));
  const canEdit = await userCan(s, "accounting.budget", "create");
  const accounts = canEdit ? (await listAccounts(s)).filter((a) => a.type === "income" || a.type === "expense") : [];
  return (
    <main>
      <h1>Budget</h1>
      <p className="lead">What you planned for each income and expense account, against what was really booked. For income, a positive difference is good; for expenses, a positive difference means overspending.</p>
      <form className="toolbar" action="/accounting/budget">
        <label>From <input type="date" name="from" defaultValue={from} /></label>
        <label>To <input type="date" name="to" defaultValue={to} /></label>
        <button className="btn ghost" type="submit">Show</button>
      </form>
      <div className="scroll"><table className="data">
        <thead><tr><th>Account</th><th style={right}>Budget</th><th style={right}>Actual</th><th style={right}>Difference</th></tr></thead>
        <tbody>
          {rows.map((r) => <tr key={r.account_id}><td><span className="mono">{r.code}</span> {r.name}</td><td className="num" style={right}>{r.budget}</td><td className="num" style={right}>{r.actual}</td><td className="num" style={right}>{r.difference}</td></tr>)}
          {rows.length === 0 && <tr><td colSpan={4} className="muted">No budget for this time yet.</td></tr>}
        </tbody>
      </table></div>
      {canEdit && (
        <div className="card" style={{ maxWidth: 440, marginTop: 16 }}>
          <h3>Set a budget</h3>
          <Form action={setBudgetAction} submit="Save budget">
            <label>Account<select name="accountId">{accounts.map((a) => <option key={a.id} value={a.id}>{a.code} {a.name}</option>)}</select></label>
            <label>From month<input type="month" name="fromMonth" required /></label>
            <label>To month<input type="month" name="toMonth" required /></label>
            <label>Amount each month<input name="amount" inputMode="decimal" required /></label>
          </Form>
        </div>
      )}
    </main>
  );
}
