import Link from "next/link";
import { franchiseReport, listGroups } from "@modules/chain/service";
import { requireSession } from "@/platform/auth/next";
import { orNotFound } from "../ui/can";

export const dynamic = "force-dynamic";
const right = { textAlign: "right" } as const;

export default async function FranchiseReport({ searchParams }: { searchParams: Promise<{ from?: string; to?: string; group?: string; ownership?: string }> }) {
  const sp = await searchParams;
  const s = await requireSession();
  const today = new Date().toISOString().slice(0, 10);
  const from = sp.from || today.slice(0, 8) + "01";
  const to = sp.to || today;
  const ownership = sp.ownership === "company" || sp.ownership === "franchise" ? sp.ownership : undefined;
  const r = await orNotFound(franchiseReport(s, { from, to, groupId: sp.group || undefined, ownership }));
  const groups = await listGroups(s).catch(() => []);
  return (
    <main>
      <h1>Franchise report</h1>
      <form className="toolbar" action="/chain">
        <label>From <input type="date" name="from" defaultValue={from} /></label>
        <label>To <input type="date" name="to" defaultValue={to} /></label>
        {groups.length > 0 && <label>Group <select name="group" defaultValue={sp.group ?? ""}><option value="">All outlets</option>{groups.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}</select></label>}
        <label>Run by <select name="ownership" defaultValue={ownership ?? ""}><option value="">Anyone</option><option value="franchise">Franchisees</option><option value="company">Company</option></select></label>
        <button className="btn ghost" type="submit">Show</button>
      </form>
      <div className="grid">
        <section className="card"><h3>Net sales</h3><p className="num big-number">{r.totals.net_sales}</p><p className="muted">{r.totals.orders} sales, refunds taken off, before tax</p></section>
        <section className="card"><h3>Royalty</h3><p className="num big-number">{r.totals.royalty}</p></section>
        <section className="card"><h3>Marketing fee</h3><p className="num big-number">{r.totals.marketing}</p></section>
      </div>
      <h2>By outlet</h2>
      <div className="scroll"><table className="data">
        <thead><tr><th>Outlet</th><th>Run by</th><th style={right}>Sales</th><th style={right}>Net sales</th><th style={right}>Average</th><th style={right}>Royalty</th><th style={right}>Marketing</th><th style={right}>Fees due</th></tr></thead>
        <tbody>
          {r.rows.map((x) => (
            <tr key={x.outlet_id}>
              <td>{x.outlet_name} {x.parent_name && <span className="muted">{x.parent_name}</span>}</td>
              <td>{x.ownership === "franchise" ? x.franchisee_name : <span className="badge">company</span>}</td>
              <td className="num" style={right}>{x.orders}</td><td className="num" style={right}><strong>{x.net_sales}</strong></td><td className="num" style={right}>{x.avg_ticket}</td>
              <td className="num" style={right}>{x.royalty}{Number(x.royalty_pct) > 0 && <span className="muted"> {Number(x.royalty_pct)}%</span>}</td>
              <td className="num" style={right}>{x.marketing}{Number(x.marketing_pct) > 0 && <span className="muted"> {Number(x.marketing_pct)}%</span>}</td>
              <td className="num" style={right}><strong>{x.fees}</strong></td>
            </tr>
          ))}
          {r.rows.length === 0 && <tr><td colSpan={8} className="muted">No outlets to show.</td></tr>}
        </tbody>
      </table></div>
      {r.by_franchisee.length > 0 && (
        <>
          <h2>By franchisee</h2>
          <div className="scroll"><table className="data">
            <thead><tr><th>Franchisee</th><th style={right}>Outlets</th><th style={right}>Net sales</th><th style={right}>Fees due</th></tr></thead>
            <tbody>{r.by_franchisee.map((f) => <tr key={f.franchisee_id}><td>{f.franchisee_name}</td><td className="num" style={right}>{f.outlets}</td><td className="num" style={right}>{f.net_sales}</td><td className="num" style={right}><strong>{f.fees}</strong></td></tr>)}</tbody>
          </table></div>
          <p className="muted">Draft the invoice for a period under <Link href="/chain/royalty">Royalty invoices</Link>.</p>
        </>
      )}
    </main>
  );
}
