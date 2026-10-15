import { agedBalances } from "@modules/billing/service";
import { requireSession } from "@/platform/auth/next";
import { orNotFound } from "../../../ui/can";

export const dynamic = "force-dynamic";

export default async function AgedPage({ searchParams }: { searchParams: Promise<{ side?: string; on?: string }> }) {
  const sp = await searchParams;
  const s = await requireSession();
  const kind = sp.side === "payable" ? "payable" : "receivable";
  const on = sp.on || new Date().toISOString().slice(0, 10);
  const r = await orNotFound(agedBalances(s, kind, on));
  return (
    <main>
      <h1>{kind === "receivable" ? "Who owes us" : "Whom we owe"}</h1>
      <form className="toolbar" action="/billing/reports/aged">
        <select name="side" defaultValue={kind}><option value="receivable">Customers</option><option value="payable">Suppliers</option></select>
        <label>As of <input type="date" name="on" defaultValue={on} /></label>
        <button className="btn ghost" type="submit">Show</button>
      </form>
      <div className="scroll">
        <table className="data">
          <thead><tr><th>Name</th><th style={{ textAlign: "right" }}>Not due</th><th style={{ textAlign: "right" }}>1–30 days late</th><th style={{ textAlign: "right" }}>31–60</th><th style={{ textAlign: "right" }}>61–90</th><th style={{ textAlign: "right" }}>Over 90</th><th style={{ textAlign: "right" }}>Unapplied payments</th><th style={{ textAlign: "right" }}>Total</th></tr></thead>
          <tbody>
            {r.rows.map((x) => (
              <tr key={x.party_id}><td>{x.party_name}</td>{[x.current, x.d1_30, x.d31_60, x.d61_90, x.d90_plus, x.unapplied, x.total].map((v, i) => <td key={i} className="num" style={{ textAlign: "right" }}>{v}</td>)}</tr>
            ))}
            {r.rows.length === 0 && <tr><td colSpan={8} className="muted">Nothing outstanding.</td></tr>}
          </tbody>
          <tfoot><tr><td colSpan={7}><strong>Total</strong></td><td className="num" style={{ textAlign: "right" }}><strong>{r.total}</strong></td></tr></tfoot>
        </table>
      </div>
    </main>
  );
}
