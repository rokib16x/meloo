import { overdueCustomers } from "@modules/billing/service";
import { requireSession } from "@/platform/auth/next";
import { orNotFound, userCan } from "../../ui/can";
import { sendFollowupAction } from "../actions";

export const dynamic = "force-dynamic";
const right = { textAlign: "right" } as const;

export default async function Followups({ searchParams }: { searchParams: Promise<{ error?: string; sent?: string }> }) {
  const sp = await searchParams;
  const s = await requireSession();
  const rows = await orNotFound(overdueCustomers(s));
  const canSend = await userCan(s, "billing.invoice", "write");
  return (
    <main>
      <h1>Follow-ups</h1>
      <p className="lead">Customers with invoices past their due date. A reminder goes out by email, and gets firmer the later the oldest invoice is. Nobody is reminded twice in a week.</p>
      {sp.error && <p role="alert" className="badge bad msg">{sp.error}</p>}
      {sp.sent && <p role="status" className="badge ok msg">Reminder queued. See Settings → Outbox if no mail server is set up yet.</p>}
      <div className="scroll"><table className="data">
        <thead><tr><th>Customer</th><th style={right}>Invoices</th><th style={right}>Overdue</th><th style={right}>Oldest (days)</th><th>Level</th><th>Last reminder</th><th /></tr></thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.party_id}>
              <td>{r.party_name}{!r.email && <span className="badge warn" style={{ marginLeft: 8 }}>no email</span>}</td>
              <td className="num" style={right}>{r.invoices}</td><td className="num" style={right}>{r.overdue}</td><td className="num" style={right}>{r.oldest_days}</td>
              <td><span className={`badge ${r.level === 3 ? "bad" : r.level === 2 ? "warn" : "info"}`}>{["Friendly", "Firm", "Final"][r.level - 1]}</span></td>
              <td>{r.last_sent ? r.last_sent.slice(0, 10) : <span className="muted">Never</span>}</td>
              <td>{canSend && <form action={sendFollowupAction}><input type="hidden" name="partyId" value={r.party_id} /><button className="btn ghost" type="submit">Send reminder</button></form>}</td>
            </tr>
          ))}
          {rows.length === 0 && <tr><td colSpan={7} className="muted">Nobody is overdue.</td></tr>}
        </tbody>
      </table></div>
    </main>
  );
}
