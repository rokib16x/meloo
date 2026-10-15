import { storageIncome } from "@modules/coldstorage/service";
import { requireSession } from "@/platform/auth/next";
import { orNotFound } from "../../ui/can";

export const dynamic = "force-dynamic";

export default async function IncomePage({ searchParams }: { searchParams: Promise<{ from?: string; to?: string }> }) {
  const sp = await searchParams;
  const s = await requireSession();
  const year = new Date().getFullYear();
  const from = sp.from || `${year}-01-01`;
  const to = sp.to || `${year}-12-31`;
  const rows = await orNotFound(storageIncome(s, { from, to }));
  return (
    <main>
      <h1>Cold storage income per client</h1>
      <form className="toolbar" action="/coldstorage/income">
        <label>From <input type="date" name="from" defaultValue={from} /></label>
        <label>To <input type="date" name="to" defaultValue={to} /></label>
        <button className="btn ghost" type="submit">Show</button>
      </form>
      <div className="scroll"><table className="data">
        <thead><tr><th>Month</th><th>Client</th><th style={{ textAlign: "right" }}>Rent</th><th style={{ textAlign: "right" }}>By weight</th><th style={{ textAlign: "right" }}>Extras</th><th style={{ textAlign: "right" }}>Total (before VAT)</th></tr></thead>
        <tbody>{rows.map((r) => <tr key={r.month + r.client_id}><td>{r.month}</td><td>{r.client_name}</td><td className="num" style={{ textAlign: "right" }}>{r.rent}</td><td className="num" style={{ textAlign: "right" }}>{r.weight}</td><td className="num" style={{ textAlign: "right" }}>{r.extras}</td><td className="num" style={{ textAlign: "right" }}>{r.total}</td></tr>)}
          {rows.length === 0 && <tr><td colSpan={6} className="muted">Nothing billed in this period.</td></tr>}</tbody>
      </table></div>
    </main>
  );
}
