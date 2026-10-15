import { mySubscriptions, REPORTS } from "@modules/base/reports";
import { requireSession } from "@/platform/auth/next";
import { Form } from "../../ui/form";
import { subscribeAction, unsubscribeAction } from "./actions";

export const dynamic = "force-dynamic";

export default async function ReportEmails() {
  const s = await requireSession();
  const mine = await mySubscriptions(s);
  return (
    <main style={{ maxWidth: 640 }}>
      <h1>Reports by email</h1>
      <p className="lead">Get a report in your inbox every day or every week. It is built from what you are allowed to see.</p>
      <div className="scroll"><table className="data">
        <thead><tr><th>Report</th><th>How often</th><th>Last sent</th><th /></tr></thead>
        <tbody>
          {mine.map((m) => <tr key={m.id}><td>{REPORTS[m.report].label}</td><td>{m.frequency}</td><td>{m.last_sent_at ? m.last_sent_at.slice(0, 16).replace("T", " ") : "Not yet"}</td><td><form action={unsubscribeAction}><input type="hidden" name="report" value={m.report} /><button className="btn ghost" type="submit">Stop</button></form></td></tr>)}
          {mine.length === 0 && <tr><td colSpan={4} className="muted">You do not get any yet.</td></tr>}
        </tbody>
      </table></div>
      <div className="card" style={{ marginTop: 16 }}>
        <Form action={subscribeAction} submit="Send me this">
          <label>Report<select name="report">{Object.entries(REPORTS).map(([k, r]) => <option key={k} value={k}>{r.label}: {r.about}</option>)}</select></label>
          <label>How often<select name="frequency"><option value="daily">Every day</option><option value="weekly">Every week</option></select></label>
        </Form>
      </div>
    </main>
  );
}
