import { trialBalance } from "@modules/accounting/service";
import { requireSession } from "@/platform/auth/next";
import { orNotFound } from "../../../ui/can";

export const dynamic = "force-dynamic";

export default async function TrialBalancePage({ searchParams }: { searchParams: Promise<{ from?: string; to?: string }> }) {
  const sp = await searchParams;
  const s = await requireSession();
  const tb = await orNotFound(trialBalance(s, { from: sp.from || undefined, to: sp.to || undefined }));
  return (
    <main>
      <h1>Trial balance</h1>
      <form className="toolbar" action="/accounting/reports/trial-balance">
        <label>From <input type="date" name="from" defaultValue={sp.from ?? ""} /></label>
        <label>To <input type="date" name="to" defaultValue={sp.to ?? ""} /></label>
        <button className="btn ghost" type="submit">Show</button>
      </form>
      <div className="scroll">
        <table className="data">
          <thead><tr><th>Account</th><th style={{ textAlign: "right" }}>Debit</th><th style={{ textAlign: "right" }}>Credit</th><th style={{ textAlign: "right" }}>Balance</th></tr></thead>
          <tbody>
            {tb.rows.map((r) => (
              <tr key={r.account_id}><td><span className="mono">{r.code}</span> {r.name}</td><td className="num" style={{ textAlign: "right" }}>{r.debit}</td><td className="num" style={{ textAlign: "right" }}>{r.credit}</td><td className="num" style={{ textAlign: "right" }}>{r.balance}</td></tr>
            ))}
          </tbody>
          <tfoot><tr><td><strong>Total</strong></td><td className="num" style={{ textAlign: "right" }}><strong>{tb.total_debit}</strong></td><td className="num" style={{ textAlign: "right" }}><strong>{tb.total_credit}</strong></td><td /></tr></tfoot>
        </table>
      </div>
    </main>
  );
}
