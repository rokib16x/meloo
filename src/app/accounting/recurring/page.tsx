import { listRecurring } from "@modules/accounting/extras";
import { listAccounts, listJournals } from "@modules/accounting/service";
import { catalogue } from "@modules/index";
import { requireSession } from "@/platform/auth/next";
import { outletChoices } from "@/platform/org/outlets";
import { Form } from "../../ui/form";
import { orNotFound, userCan } from "../../ui/can";
import { createRecurringAction, toggleRecurringAction } from "../actions";

export const dynamic = "force-dynamic";
const right = { textAlign: "right" } as const;

export default async function Recurring() {
  const s = await requireSession();
  const rows = await orNotFound(listRecurring(s));
  const canEdit = await userCan(s, "accounting.recurring", "create");
  const [accounts, journals, outlets] = canEdit ? await Promise.all([listAccounts(s), listJournals(s), outletChoices(s, catalogue, "accounting.move", "create")]) : [[], [], []];
  return (
    <main>
      <h1>Recurring entries</h1>
      <p className="lead">An entry that repeats (rent, a subscription, a monthly accrual). Meloo creates it on each date, as a draft for you to check or already posted. If a period is locked it waits and tells you why.</p>
      <div className="scroll"><table className="data">
        <thead><tr><th>Name</th><th>Every</th><th style={right}>Amount</th><th>Next</th><th>Kind</th><th /></tr></thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id}>
              <td>{r.name} {!r.is_active && <span className="badge">off</span>}{r.last_error && <div className="badge bad">{r.last_error}</div>}</td>
              <td>{r.frequency}</td><td className="num" style={right}>{r.total}</td><td>{r.next_date}{r.end_date && ` (until ${r.end_date})`}</td><td>{r.auto_post ? "Posted" : "Draft"}</td>
              <td>{canEdit && <form action={toggleRecurringAction}><input type="hidden" name="id" value={r.id} /><input type="hidden" name="active" value={r.is_active ? "no" : "yes"} /><button className="btn ghost" type="submit">{r.is_active ? "Pause" : "Resume"}</button></form>}</td>
            </tr>
          ))}
          {rows.length === 0 && <tr><td colSpan={6} className="muted">Nothing recurring yet.</td></tr>}
        </tbody>
      </table></div>
      {canEdit && (
        <div className="card" style={{ maxWidth: 480, marginTop: 16 }}>
          <h3>New recurring entry</h3>
          <Form action={createRecurringAction} submit="Save">
            <label>Name<input name="name" required placeholder="Office rent" /></label>
            <label>Debit account<select name="debitAccountId">{accounts.map((a) => <option key={a.id} value={a.id}>{a.code} {a.name}</option>)}</select></label>
            <label>Credit account<select name="creditAccountId">{accounts.map((a) => <option key={a.id} value={a.id}>{a.code} {a.name}</option>)}</select></label>
            <label>Amount<input name="amount" inputMode="decimal" required /></label>
            <label>Journal<select name="journalId">{journals.map((j) => <option key={j.id} value={j.id}>{j.name}</option>)}</select></label>
            <label>Outlet<select name="outletId">{outlets.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</select></label>
            <label>Repeats<select name="frequency"><option value="monthly">Monthly</option><option value="weekly">Weekly</option><option value="quarterly">Quarterly</option><option value="yearly">Yearly</option></select></label>
            <label>First date<input type="date" name="firstDate" required /></label>
            <label>Last date (optional)<input type="date" name="endDate" /></label>
            <label className="checks"><span><input type="checkbox" name="autoPost" /> Post it automatically (otherwise it waits as a draft)</span></label>
          </Form>
        </div>
      )}
    </main>
  );
}
