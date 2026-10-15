import { coldchainReport } from "@modules/pack_coldchain/reports";
import { requireSession } from "@/platform/auth/next";
import { orNotFound } from "../ui/can";

export const dynamic = "force-dynamic";

const right = { textAlign: "right" } as const;

export default async function ColdchainReports({ searchParams }: { searchParams: Promise<{ from?: string; to?: string }> }) {
  const sp = await searchParams;
  const s = await requireSession();
  const now = new Date();
  const from = sp.from || new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString().slice(0, 10);
  const to = sp.to || new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 0)).toISOString().slice(0, 10);
  const r = await orNotFound(coldchainReport(s, { from, to }));
  return (
    <main>
      <h1>Cold chain reports</h1>
      <form className="toolbar" action="/coldchain">
        <label>From <input type="date" name="from" defaultValue={from} /></label>
        <label>To <input type="date" name="to" defaultValue={to} /></label>
        <button className="btn ghost" type="submit">Show</button>
      </form>

      {r.lines.allowed && (
        <>
          <h2>Profit by business line</h2>
          <div className="scroll"><table className="data">
            <thead><tr><th>Business line</th><th style={right}>Income</th><th style={right}>Costs</th><th style={right}>Profit</th></tr></thead>
            <tbody>
              {r.lines.data.map((x) => <tr key={x.value}><td>{x.value}</td><td className="num" style={right}>{x.income}</td><td className="num" style={right}>{x.expense}</td><td className="num" style={right}><strong>{x.profit}</strong></td></tr>)}
              {r.lines.data.length === 0 && <tr><td colSpan={4} className="muted">Nothing booked in this period.</td></tr>}
            </tbody>
          </table></div>
          <p className="muted">"Untagged" is income and cost that no business line was chosen for.</p>
        </>
      )}

      {r.vans.allowed && (
        <>
          <h2>Profit per van</h2>
          <div className="scroll"><table className="data">
            <thead><tr><th>Van</th><th style={right}>Trips</th><th style={right}>Income</th><th style={right}>Costs</th><th style={right}>Profit</th></tr></thead>
            <tbody>
              {r.vans.data.map((v) => <tr key={v.vehicle_id}><td>{v.reg_no} {v.name && <span className="muted">{v.name}</span>}</td><td className="num" style={right}>{v.trips}</td><td className="num" style={right}>{v.income}</td><td className="num" style={right}>{v.expense}</td><td className="num" style={right}><strong>{v.profit}</strong></td></tr>)}
              {r.vans.data.length === 0 && <tr><td colSpan={5} className="muted">No vans yet.</td></tr>}
            </tbody>
          </table></div>
        </>
      )}

      {r.storage.allowed && (
        <>
          <h2>Cold storage billed per client</h2>
          <div className="scroll"><table className="data">
            <thead><tr><th>Month</th><th>Client</th><th style={right}>Rent</th><th style={right}>By weight</th><th style={right}>Extras</th><th style={right}>Total</th></tr></thead>
            <tbody>
              {r.storage.data.map((x) => <tr key={x.client_id + x.month}><td>{x.month}</td><td>{x.client_name}</td><td className="num" style={right}>{x.rent}</td><td className="num" style={right}>{x.weight}</td><td className="num" style={right}>{x.extras}</td><td className="num" style={right}><strong>{x.total}</strong></td></tr>)}
              {r.storage.data.length === 0 && <tr><td colSpan={6} className="muted">No storage invoices in this period.</td></tr>}
            </tbody>
          </table></div>
        </>
      )}

      {r.assets.allowed && (
        <>
          <h2>Assets</h2>
          <div className="scroll"><table className="data">
            <thead><tr><th>Asset</th><th style={right}>Cost</th><th style={right}>Depreciated</th><th style={right}>Book value</th></tr></thead>
            <tbody>
              {r.assets.data.filter((a) => a.status === "active").map((a) => <tr key={a.id}><td>{a.name}</td><td className="num" style={right}>{a.cost}</td><td className="num" style={right}>{a.accumulated}</td><td className="num" style={right}><strong>{a.book_value}</strong></td></tr>)}
              {r.assets.data.length === 0 && <tr><td colSpan={4} className="muted">No assets yet.</td></tr>}
            </tbody>
          </table></div>
        </>
      )}
    </main>
  );
}
